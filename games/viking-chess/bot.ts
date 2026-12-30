// Chooses moves for Hnefatafl. Scores favor the defenders when positive.
import { type Random, type Strength, search, WIN } from 'zolvery';
import {
  ATTACK,
  ATTACKER,
  board,
  CELLS,
  type Cells,
  CORNERS,
  canStop,
  caught,
  DEFEND,
  DEFENDER,
  EMPTY,
  encircled,
  fingerprint,
  hasMove,
  isCorner,
  isEdge,
  KING,
  kingTaken,
  N,
  NEXT,
  type Step,
  THRONE,
} from './tafl';

// What each square is worth to the piece standing on it, from the defenders' side.
const WORTH = [0, 1, 2, 3].map(() => board.fill(0));
const EDGE = new Uint8Array(CELLS);
const STOP = new Uint8Array(CELLS);
const QUAD = new Uint8Array(CELLS);
const ROW = new Uint8Array(CELLS);
const COL = new Uint8Array(CELLS);
for (const c of board.cells) {
  ROW[c] = board.row(c);
  COL[c] = board.col(c);
  const r = Math.min(ROW[c], N - 1 - ROW[c]);
  const k = Math.min(COL[c], N - 1 - COL[c]);
  const lo = Math.min(r, k);
  const hi = Math.max(r, k);
  EDGE[c] = isEdge(c) ? 1 : 0;
  STOP[c] = canStop(ATTACKER, c) ? 1 : 0;
  QUAD[c] = (ROW[c] > 5 ? 2 : 0) + (COL[c] > 5 ? 1 : 0);
  // Attackers like to guard the approaches to each corner.
  let guard = 0;
  if (lo === 1 && hi === 2) guard = 40;
  else if (lo === 2 && hi === 2) guard = 36;
  else if (lo === 0 && hi === 2) guard = 36;
  else if (lo === 0 && hi === 3) guard = 24;
  else if (lo === 1 && hi === 3) guard = 22;
  else if (lo === 2 && hi === 3) guard = 16;
  else if (hi === 1) guard = lo === 0 ? -30 : -15;
  else if (lo === 0) guard = -6;
  else if (lo >= 2 && hi <= 4) guard = 12;
  WORTH[ATTACKER][c] = -(100 + guard);
  WORTH[DEFENDER][c] = 180 + (lo >= 2 ? 8 : lo === 1 ? 3 : 0);
  WORTH[KING][c] = c === THRONE ? 0 : 50 - lo * 10;
}

// Squares that seal each corner, in the order of CORNERS.
const GATES = CORNERS.map((c) => {
  const dr = c < 60 ? 1 : -1;
  const dc = c % N ? -1 : 1;
  return [
    [0, 2],
    [1, 2],
    [2, 2],
    [2, 1],
    [2, 0],
  ].map(([r, k]) => c + r * dr * N + k * dc);
});

const GATE = board.fill(-1);
GATES.forEach((g, i) => {
  for (const c of g) GATE[c] = i;
});

interface Pos {
  held: number[];
  b: Uint8Array;
  king: number;
  side: number;
  worth: number;
  /** The side that won, or -1. */
  winner: number;
  log: number[];
  stuck: boolean;
}

const DIST = new Uint8Array(CELLS);
const QUEUE = new Uint8Array(CELLS);
const HOT = board.fill(0);
const SPOTS = new Uint8Array(CELLS);
let spots = 0;
const GRAB = board.fill(0);
const FAR = 5;
const NEAR = [0, 300, 220, 100, 40, 0, 0];

function make(p: Pos, m: number) {
  const b = p.b;
  const from = m >> 7;
  const to = m & 127;
  const piece = b[from];
  const w = WORTH[piece];
  b[to] = piece;
  b[from] = EMPTY;
  p.worth += w[to] - w[from];
  if (piece === KING) p.king = to;
  else if (piece === ATTACKER) {
    if (GATE[from] >= 0) p.held[GATE[from]]--;
    if (GATE[to] >= 0) p.held[GATE[to]]++;
  }
  const foe = piece === ATTACKER ? DEFENDER : ATTACKER;
  let n = 0;
  for (let d = 0; d < 4; d++) {
    const mid = NEXT[to * 4 + d];
    if (mid >= 0 && b[mid] === foe) {
      const c = caught(b, to, d);
      if (c >= 0) {
        b[c] = EMPTY;
        p.worth -= WORTH[foe][c];
        if (foe === ATTACKER && GATE[c] >= 0) p.held[GATE[c]]--;
        p.log.push(c);
        n++;
      }
    }
  }
  p.log.push(n);
  if (piece === KING) {
    if (isCorner(to)) p.winner = DEFEND;
  } else if (piece === ATTACKER && kingTaken(b, p.king)) p.winner = ATTACK;
  p.side = 1 - p.side;
}

function unmake(p: Pos, m: number) {
  const b = p.b;
  const from = m >> 7;
  const to = m & 127;
  const piece = b[to];
  const foe = piece === ATTACKER ? DEFENDER : ATTACKER;
  for (let n = p.log.pop()!; n > 0; n--) {
    const c = p.log.pop()!;
    b[c] = foe;
    p.worth += WORTH[foe][c];
    if (foe === ATTACKER && GATE[c] >= 0) p.held[GATE[c]]++;
  }
  if (piece === ATTACKER) {
    if (GATE[from] >= 0) p.held[GATE[from]]++;
    if (GATE[to] >= 0) p.held[GATE[to]]--;
  }
  const w = WORTH[piece];
  p.worth -= w[to] - w[from];
  b[from] = piece;
  b[to] = EMPTY;
  if (piece === KING) p.king = from;
  p.side = 1 - p.side;
  p.winner = -1;
  p.stuck = false;
}

/** Fills DIST with the moves the king needs from each square to a corner. */
function measure(b: Uint8Array, king: number) {
  DIST.fill(FAR);
  let head = 0;
  let tail = 0;
  for (let i = 0; i < 4; i++) {
    DIST[CORNERS[i]] = 0;
    QUEUE[tail++] = CORNERS[i];
  }
  let stop = FAR - 1;
  while (head < tail) {
    const c = QUEUE[head++];
    const next = DIST[c] + 1;
    if (next > stop) break;
    for (let d = 0; d < 4; d++) {
      let t = NEXT[c * 4 + d];
      while (t >= 0) {
        const v = b[t];
        if (v !== EMPTY) {
          if (v === KING && DIST[t] > next) {
            DIST[t] = next;
            stop = next;
          }
          break;
        }
        const old = DIST[t];
        if (old > next) {
          DIST[t] = next;
          QUEUE[tail++] = t;
        } else if (old < next - 1) break;
        t = NEXT[t * 4 + d];
      }
    }
  }
  return DIST[king];
}

function evaluate(p: Pos): number {
  const { b, king } = p;
  const far = measure(b, king);
  const toMove = p.side === DEFEND;
  if (far === 1 && toMove) return WIN / 4;

  let score = p.worth + NEAR[far];
  let room = 0;
  let direct = 0;
  let ways = 0;
  let exits = 0;
  let press = 0;
  let near = 0;
  for (let d = 0; d < 4; d++) {
    let t = NEXT[king * 4 + d];
    if (t < 0) continue;
    if (b[t] === ATTACKER || t === THRONE) press++;
    let open = false;
    let len = 0;
    for (; t >= 0 && b[t] === EMPTY; t = NEXT[t * 4 + d]) {
      len++;
      const v = DIST[t];
      if (v === 0) direct++;
      else if (v === 1) {
        exits++;
        open = true;
      }
    }
    room += len;
    if (open) ways++;
    if (t >= 0 && b[t] === ATTACKER && len < 4) near += 4 - len;
  }
  if (direct > 1) return WIN / 8;
  score += room * 6 + Math.min(exits, 6) * 15 + ways * 40;
  if (ways > 1) score += toMove ? 280 : 200;
  else if (ways && toMove) score += 90;
  score -= near * 6;
  if (!EDGE[king]) score -= press * press * 30;

  // Each corner wants guards, most of all the one nearest the king.
  const h = p.held;
  const q = king === THRONE ? -1 : QUAD[king];
  for (let i = 0; i < 4; i++) {
    const held = Math.min(h[i], 3);
    score -= held * (i === q ? 60 : 30);
  }
  return score;
}

function mark(c: number, w: number) {
  if (!HOT[c]) SPOTS[spots++] = c;
  if (HOT[c] < 3000) HOT[c] += w;
}

function follow(b: Uint8Array, from: number, w: number) {
  let c = from;
  while (DIST[c] > 0) {
    let moved = false;
    for (let d = 0; d < 4 && !moved; d++) {
      for (let t = NEXT[c * 4 + d]; t >= 0 && b[t] === EMPTY; t = NEXT[t * 4 + d]) {
        if (DIST[t] === DIST[c] - 1) {
          for (let u = NEXT[c * 4 + d]; ; u = NEXT[u * 4 + d]) {
            mark(u, w);
            if (u === t) break;
          }
          c = t;
          moved = true;
          break;
        }
      }
    }
    if (!moved) return;
  }
}

/** Marks the squares along the king's shortest ways out. */
function heat(p: Pos) {
  const { b, king } = p;
  for (let i = 0; i < spots; i++) HOT[SPOTS[i]] = 0;
  spots = 0;
  const far = measure(b, king);
  const w = far === 1 ? 1000 : far === 2 ? 200 : far === 3 ? 50 : 0;
  for (let d = 0; d < 4; d++) {
    const first = NEXT[king * 4 + d];
    if (first < 0 || b[first] !== EMPTY) continue;
    if (p.side === ATTACK) mark(first, 60);
    let traced = 0;
    for (let t = first; t >= 0 && b[t] === EMPTY; t = NEXT[t * 4 + d]) {
      if (p.side === ATTACK) mark(t, 10);
      if (w && DIST[t] === far - 1 && traced < 3) {
        traced++;
        for (let u = first; ; u = NEXT[u * 4 + d]) {
          mark(u, w);
          if (u === t) break;
        }
        follow(b, t, w);
      }
    }
  }
}

const key = (k: number, from: number, to: number) =>
  (k < -1000 ? 0 : k > 15000 ? 16000 : (k + 1000) | 0) * 16384 + ((from << 7) | to);

/** The `keep` best moves, best first. */
function top(keyed: number[], keep: number): number[] {
  if (keep > 16) {
    const all = Int32Array.from(keyed).sort();
    const out: number[] = [];
    for (let i = all.length - 1; i >= 0 && out.length < keep; i--) out.push(all[i] & 16383);
    return out;
  }
  const best: number[] = [];
  for (let i = 0; i < keyed.length; i++) {
    const k = keyed[i];
    let j = best.length;
    if (j === keep) {
      if (k <= best[j - 1]) continue;
      j--;
    }
    while (j > 0 && best[j - 1] < k) {
      best[j] = best[j - 1];
      j--;
    }
    best[j] = k;
  }
  return best.map((k) => k & 16383);
}

const kingLean = (t: number) => (DIST[t] === 0 ? 5000 : 60 + NEAR[DIST[t] + 1]);

/** Whether the square `c` stands in the king's line of sight. */
function inSight(b: Uint8Array, king: number, c: number) {
  if (ROW[c] !== ROW[king] && COL[c] !== COL[king]) return false;
  const step = ROW[c] === ROW[king] ? (c > king ? 1 : -1) : c > king ? N : -N;
  for (let t = king + step; t !== c; t += step) if (b[t] !== EMPTY) return false;
  return true;
}

/** Every legal move, keyed by promise. */
function everything(p: Pos, jitter: () => number): number[] {
  const { b, side } = p;
  heat(p);
  const attack = side === ATTACK;
  const foe = attack ? DEFENDER : ATTACKER;
  const sign = attack ? -1 : 1;
  const keyed: number[] = [];
  GRAB.fill(0);
  for (let c = 0; c < CELLS; c++) {
    if (b[c] !== foe) continue;
    for (let d = 0; d < 4; d++) {
      const t = NEXT[c * 4 + d];
      if (t < 0 || b[t] !== EMPTY) continue;
      const back = NEXT[c * 4 + (d ^ 2)];
      if (back < 0) continue;
      const v = b[back];
      if (v === EMPTY ? !STOP[back] : (v === ATTACKER) === attack) GRAB[t] += 220;
    }
  }
  for (let c = 0; c < CELLS; c++) {
    const piece = b[c];
    if (piece === EMPTY || (piece === ATTACKER) !== attack) continue;
    const w = WORTH[piece];
    let base = -sign * w[c];
    if (piece !== KING && inSight(b, p.king, c)) base += attack ? -30 : 50;
    for (let d = 0; d < 4; d++) {
      for (let t = NEXT[c * 4 + d]; t >= 0 && b[t] === EMPTY; t = NEXT[t * 4 + d]) {
        if (!STOP[t] && piece !== KING) continue;
        let k = base + sign * w[t] + GRAB[t] + jitter();
        if (piece === KING) k += DIST[t] === 0 ? 5000 : 60 + NEAR[DIST[t] + 1];
        else k += attack ? HOT[t] : -(HOT[t] >> 1);
        keyed.push(((k < -1000 ? 0 : (k + 1000) | 0) << 14) | (c << 7) | t);
      }
    }
  }
  return keyed;
}

/** Adds the moves that bring a piece of `own` onto `t`. */
function onto(b: Uint8Array, own: number, t: number, k: number, keyed: number[], most: number) {
  if (!STOP[t]) return;
  for (let d = 0; d < 4 && most > 0; d++) {
    let c = NEXT[t * 4 + d];
    while (c >= 0 && b[c] === EMPTY) c = NEXT[c * 4 + d];
    if (c >= 0 && (b[c] === own || (own === DEFENDER && b[c] === KING && k >= 200))) {
      const sign = own === ATTACKER ? -1 : 1;
      const w = WORTH[b[c]];
      keyed.push(key(k + sign * (w[t] - w[c]), c, t));
      most--;
    }
  }
}

/** Only the forcing moves: escapes, blocks, captures, and pressure on the king. */
function forcing(p: Pos, keep: number): number[] {
  const { b, side, king } = p;
  heat(p);
  const attack = side === ATTACK;
  const own = attack ? ATTACKER : DEFENDER;
  const foe = attack ? DEFENDER : ATTACKER;
  const keyed: number[] = [];

  if (attack) {
    for (let i = 0; i < spots; i++) {
      const t = SPOTS[i];
      if (HOT[t] >= 50) onto(b, own, t, HOT[t], keyed, 2);
    }
  } else {
    for (let d = 0; d < 4; d++) {
      let t = NEXT[king * 4 + d];
      let i = 0;
      for (; t >= 0 && b[t] === EMPTY; t = NEXT[t * 4 + d], i++) {
        if (DIST[t] < DIST[king] || i === 0 || EDGE[t] || (i & 1) === 0)
          keyed.push(key(kingLean(t) + WORTH[KING][t] - WORTH[KING][king], king, t));
      }
      // Step a guard out of the king's way.
      if (t >= 0 && b[t] === DEFENDER) {
        for (let e = (d + 1) & 1; e < 4; e += 2) {
          const u = NEXT[t * 4 + e];
          if (u >= 0 && b[u] === EMPTY && STOP[u]) keyed.push(key(60, t, u));
        }
      }
    }
  }

  // Captures: an enemy with a hostile square on one side and room on the other.
  for (let c = 0; c < CELLS; c++) {
    if (b[c] !== foe) continue;
    for (let d = 0; d < 4; d++) {
      const t = NEXT[c * 4 + d];
      if (t < 0 || b[t] !== EMPTY || !STOP[t]) continue;
      const back = NEXT[c * 4 + (d ^ 2)];
      if (back < 0) continue;
      const v = b[back];
      const holds = v === EMPTY ? !STOP[back] : (v === ATTACKER) === attack;
      if (holds) onto(b, own, t, 220, keyed, 1);
    }
  }
  return top(keyed, keep);
}

const LEVELS: Record<
  Strength,
  { depth: number; nodes: number; scan: number; root: number; inner: number; noise: number }
> = {
  easy: { depth: 1, nodes: 300, scan: 30, root: 12, inner: 6, noise: 90 },
  medium: { depth: 2, nodes: 300, scan: 30, root: 8, inner: 8, noise: 30 },
  hard: { depth: 4, nodes: 160, scan: 32, root: 9, inner: 8, noise: 10 },
};

/** Whether the king has few ways through to the edge. */
function cramped(b: Uint8Array, king: number): boolean {
  if (EDGE[king]) return false;
  let open = 0;
  for (let d = 0; d < 4; d++) {
    let t = NEXT[king * 4 + d];
    while (t >= 0 && b[t] !== ATTACKER) t = NEXT[t * 4 + d];
    if (t < 0) open++;
  }
  return open <= 1;
}

export function choose(
  cells: Cells,
  side: number,
  seen: readonly string[],
  strength: Strength,
  random: Random,
): Step {
  const lv = LEVELS[strength];
  const b = Uint8Array.from(cells);
  let worth = 0;
  for (let c = 0; c < CELLS; c++) worth += WORTH[b[c]][c];
  const held = GATES.map((g) => g.filter((c) => b[c] === ATTACKER).length);
  const pos: Pos = {
    held,
    b,
    king: b.indexOf(KING),
    side,
    worth,
    winner: -1,
    log: [],
    stuck: false,
  };
  const sign = side === DEFEND ? 1 : -1;
  const unpack = (m: number): Step => ({ from: m >> 7, to: m & 127 });

  let seed = random.int(1, 2 ** 30);
  const jitter = () => {
    seed = (Math.imul(seed, 1103515245) + 12345) & 0x7fffffff;
    return (seed / 0x7fffffff) * lv.noise;
  };

  // Score the promising moves one ply deep. Encirclement is costly, so only
  // this pass tests it, and only once the king is nearly walled in.
  const before = new Set(seen);
  const lean = new Map<number, number>();
  const ranked: number[] = [];
  const all = everything(pos, jitter);
  const tight = side === ATTACK && cramped(b, pos.king);
  for (let i = 0; i < all.length; i++) {
    const m = all[i] & 16383;
    const to = m & 127;
    if (side === DEFEND) {
      if (m >> 7 === pos.king && isCorner(to)) return unpack(m);
      continue;
    }
    if (!tight && Math.abs(ROW[to] - ROW[pos.king]) + Math.abs(COL[to] - COL[pos.king]) !== 1)
      continue;
    make(pos, m);
    if (pos.winner >= 0 || (tight && encircled(b, pos.king))) return unpack(m);
    unmake(pos, m);
  }
  for (const m of top(all, lv.scan)) {
    make(pos, m);
    const again = before.size > 2 && before.has(fingerprint(b, pos.side));
    const l = jitter() - (again ? 250 : 0);
    lean.set(m, l);
    ranked.push(key((sign * evaluate(pos) + l) / 4 + 3000, m >> 7, m & 127));
    unmake(pos, m);
  }
  const root = top(ranked, lv.root);
  let bias = 0;

  const found = search<Pos, number>(pos, {
    moves: (p) => {
      if (!p.log.length) return root;
      const list = forcing(p, lv.inner);
      if (!list.length && !hasMove(p.b, p.side)) p.stuck = true;
      return list;
    },
    apply: (p, m) => {
      if (!p.log.length) bias = lean.get(m) ?? 0;
      make(p, m);
      return p;
    },
    undo: unmake,
    over: (p) => p.winner >= 0,
    score: (p) => {
      const winner = p.stuck ? 1 - p.side : p.winner;
      if (winner >= 0) return winner === side ? WIN : -WIN;
      return sign * evaluate(p) + bias;
    },
    nodes: lv.nodes,
    depth: lv.depth,
    strength,
    random,
  });
  return unpack(found.move!);
}
