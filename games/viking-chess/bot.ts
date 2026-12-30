// Chooses moves for Hnefatafl. Scores favor the defenders when positive.
// Before each search the bot plans a ring of attackers around the defenders.
// Attackers try to fill it and defenders try to break out of it.
import { type Random, type Strength, search, WIN } from 'zolvery';
import {
  ATTACK,
  ATTACKER,
  CELLS,
  type Cells,
  CORNERS,
  DEFEND,
  DEFENDER,
  EMPTY,
  encircled,
  fingerprint,
  hasMove,
  KING,
  N,
  type Step,
  THRONE,
} from './tafl';

/** What each attacker on the ring is worth, as the attackers and as the defenders see it. */
const RINGED = [90, 60];

// The search keeps its own copy of the board inside a wall, so every ray stops by itself.
// Rows are 16 apart to make rows and columns cheap. `make` and `taken` repeat the rules
// of tafl.ts on this board for speed.
const W = 16;
const SIZE = W * 13;
const WALL = 4;
const DIRS = [-W, 1, W, -1];
const pad = (c: number) => (((c / N) | 0) + 1) * W + (c % N) + 1;
const unpad = (s: number) => ((s >> 4) - 1) * N + (s & 15) - 1;
const SEAT = pad(THRONE);
const GOALS = CORNERS.map(pad);
const SQUARES: number[] = [];
for (let c = 0; c < CELLS; c++) SQUARES.push(pad(c));

const table = (v: number) => new Array<number>(SIZE).fill(v);
const B = table(WALL);
const EDGE = table(0);
/** The throne and the corners. */
const HOLY = table(0);
const QUAD = table(0);
const GATE = table(-1);
/** Squares on the top and bottom rows. */
const FLAT = table(0);
const WA = table(0);
const WD = table(0);
const WK = table(0);
const WORTH = [WA, WA, WD, WK];

// How much attackers like a square, by its distances from the nearer edges.
const GUARD = [
  [0, -30, 36, 24, -6, -6],
  [0, -15, 40, 22, 0, 0],
  [0, 0, 36, 16, 12, 0],
  [0, 0, 0, 12, 12, 0],
  [0, 0, 0, 0, 12, 0],
  [0, 0, 0, 0, 0, 0],
];
for (let r = 0; r < N; r++)
  for (let c = 0; c < N; c++) {
    const s = (r + 1) * W + c + 1;
    const a = r < 6 ? r : 10 - r;
    const b = c < 6 ? c : 10 - c;
    const lo = Math.min(a, b);
    const hi = Math.max(a, b);
    EDGE[s] = lo === 0 ? 1 : 0;
    FLAT[s] = a === 0 ? 1 : 0;
    QUAD[s] = (r > 5 ? 2 : 0) + (c > 5 ? 1 : 0);
    WA[s] = -(100 + GUARD[lo][hi]);
    WD[s] = 180 + (lo >= 2 ? 8 : lo === 1 ? 3 : 0);
    WK[s] = 50 - lo * 10;
  }
WK[SEAT] = 0;
HOLY[SEAT] = 1;
for (let i = 0; i < 4; i++) {
  const g = GOALS[i];
  HOLY[g] = 1;
  const dr = (i < 2 ? 1 : -1) * W;
  const dc = i & 1 ? -1 : 1;
  GATE[g + 2 * dc] = i;
  GATE[g + dr + 2 * dc] = i;
  GATE[g + 2 * dr + 2 * dc] = i;
  GATE[g + 2 * dr + dc] = i;
  GATE[g + 2 * dr] = i;
}

let king = 0;
let side = 0;
let worth = 0;
let winner = -1;
let stuck = false;
let guards = 0;
let fresh = false;
const held = [0, 0, 0, 0];
const log: number[] = [];
/** Squares of the guards; the first `guards` are live. */
const GUARDS: number[] = [];
const SLOT = table(0);
/** Squares of the ring planned for this search. */
let ring: number[] = [];
let ringed = 0;
/** Attackers choosing a move weigh open ground around the king; defenders play better without it. */
let wary = false;

function shift(c: number, to: number) {
  const i = SLOT[c];
  GUARDS[i] = to;
  SLOT[to] = i;
}

function make(m: number) {
  fresh = false;
  if (m < 0) {
    log.push(0);
    side ^= 1;
    return;
  }
  const from = m >> 8;
  const to = m & 255;
  const v = B[from];
  const w = WORTH[v];
  B[from] = EMPTY;
  B[to] = v;
  worth += w[to] - w[from];
  let foe = DEFENDER;
  if (v === ATTACKER) {
    if (GATE[from] >= 0) held[GATE[from]]--;
    if (GATE[to] >= 0) held[GATE[to]]++;
  } else {
    foe = ATTACKER;
    if (v === KING) king = to;
    else shift(from, to);
  }
  let n = 0;
  for (let d = 0; d < 4; d++) {
    const dd = DIRS[d];
    const mid = to + dd;
    if (B[mid] !== foe) continue;
    const f = mid + dd;
    const u = B[f];
    if (u === EMPTY ? HOLY[f] === 1 : u !== WALL && (u === ATTACKER) === (v === ATTACKER)) {
      B[mid] = EMPTY;
      worth -= WORTH[foe][mid];
      if (foe === DEFENDER) {
        const i = SLOT[mid];
        const last = GUARDS[--guards];
        GUARDS[i] = last;
        SLOT[last] = i;
      } else if (GATE[mid] >= 0) held[GATE[mid]]--;
      log.push(mid);
      n++;
    }
  }
  log.push(n);
  if (v === KING) {
    if (HOLY[to] && to !== SEAT) winner = DEFEND;
  } else if (v === ATTACKER && (taken() || (guards === 0 && !kingFree()))) winner = ATTACK;
  side ^= 1;
}

function unmake(m: number) {
  fresh = false;
  side ^= 1;
  winner = -1;
  stuck = false;
  let n = log.pop()!;
  if (m < 0) return;
  const from = m >> 8;
  const to = m & 255;
  const v = B[to];
  const foe = v === ATTACKER ? DEFENDER : ATTACKER;
  for (; n > 0; n--) {
    const mid = log.pop()!;
    B[mid] = foe;
    worth += WORTH[foe][mid];
    if (foe === DEFENDER) {
      SLOT[mid] = guards;
      GUARDS[guards++] = mid;
    } else if (GATE[mid] >= 0) held[GATE[mid]]++;
  }
  const w = WORTH[v];
  B[to] = EMPTY;
  B[from] = v;
  worth += w[from] - w[to];
  if (v === ATTACKER) {
    if (GATE[to] >= 0) held[GATE[to]]--;
    if (GATE[from] >= 0) held[GATE[from]]++;
  } else if (v === KING) king = from;
  else shift(to, from);
}

/** How many sides of the king are closed. */
function closed() {
  let n = 0;
  for (let d = 0; d < 4; d++) {
    const t = king + DIRS[d];
    if (B[t] === ATTACKER || t === SEAT) n++;
  }
  return n;
}
const taken = () => !EDGE[king] && closed() === 4;
const kingFree = () =>
  B[king - W] === EMPTY || B[king + 1] === EMPTY || B[king + W] === EMPTY || B[king - 1] === EMPTY;

function cellsNow() {
  const out: number[] = [];
  for (let c = 0; c < CELLS; c++) out.push(B[SQUARES[c]]);
  return out;
}

// DIST holds the moves the king needs from a square to a corner, up to 3.
// FORK marks squares from which two separate ways lead out.
const DIST = new Uint8Array(SIZE).fill(3);
const FORK = new Uint8Array(SIZE);
const WAYS = new Uint8Array(SIZE);
const SEEN: number[] = [];
let ones = 0;

function spread(c: number, dd: number, bit: number, fork: number) {
  let t = c + dd;
  while (B[t] === EMPTY) {
    const x = DIST[t];
    if (x === 1) {
      if (!fork) return;
    } else if (x === 3) {
      DIST[t] = 2;
      WAYS[t] = bit;
      if (fork) FORK[t] = 2;
    } else if (fork || WAYS[t] !== bit) FORK[t] = 2;
    t += dd;
  }
  if (t === king && DIST[t] > 2) DIST[t] = 2;
}

function measure() {
  if (fresh) return;
  fresh = true;
  DIST.fill(3);
  FORK.fill(0);
  ones = 0;
  for (let i = 0; i < 4; i++) DIST[GOALS[i]] = 0;
  for (let i = 0; i < 4; i++) {
    const g = GOALS[i];
    for (let e = 0; e < 2; e++) {
      const dd = e === 0 ? (i < 2 ? W : -W) : i & 1 ? -1 : 1;
      let t = g + dd;
      while (B[t] === EMPTY) {
        if (DIST[t] > 1) {
          DIST[t] = 1;
          SEEN[ones++] = t;
        } else FORK[t] = 1;
        t += dd;
      }
      if (t === king) DIST[t] = 1;
    }
  }
  for (let i = 0; i < ones; i++) {
    const c = SEEN[i];
    const f = FORK[c];
    const d = FLAT[c] ? (c < 2 * W ? 2 : 0) : (c & 15) === 1 ? 1 : 3;
    spread(c, DIRS[d], d + 1, f);
  }
}

/** Whether a piece of the given side can move onto `t`. */
function reaches(t: number, attack: boolean) {
  for (let d = 0; d < 4; d++) {
    const dd = DIRS[d];
    let c = t + dd;
    while (B[c] === EMPTY) c += dd;
    const v = B[c];
    if (attack ? v === ATTACKER : v === DEFENDER || v === KING) return true;
  }
  return false;
}

const MARK = table(0);
let stamp = 0;
const HIT = table(0);
let hitStamp = 0;

// Squares beside the throne and the corners, with the step away from them.
const BESIDE: number[] = [];
const AWAY: number[] = [];
for (const h of [SEAT, ...GOALS])
  for (const dd of DIRS)
    if (WA[h + dd]) {
      BESIDE.push(h + dd);
      AWAY.push(dd);
    }

/** One threat can be met; a second usually costs a piece. */
const threat = (n: number, mine: boolean) =>
  n === 0 ? 0 : mine ? 1 + (n - 1) * 0.3 : n > 1 ? 0.6 : 0.1;

/** Weighs the captures each side threatens. */
function threats(toMove: boolean) {
  hitStamp++;
  let onD = 0;
  let onA = 0;
  for (let i = 0; i <= guards; i++) {
    const c = i < guards ? GUARDS[i] : king;
    let hit = i === guards;
    for (let d = 0; d < 4; d++) {
      const dd = DIRS[d];
      const a = c + dd;
      const u = B[a];
      if (u === ATTACKER) {
        const t = a + dd;
        if (B[t] === EMPTY && !HOLY[t] && HIT[a] !== hitStamp && reaches(t, false)) {
          HIT[a] = hitStamp;
          onA++;
        }
      } else if (u !== EMPTY || !HOLY[a]) continue;
      if (!hit) {
        const t = c - dd;
        if (B[t] === EMPTY && !HOLY[t] && reaches(t, true)) {
          hit = true;
          onD++;
        }
      }
    }
  }
  for (let i = 0; i < BESIDE.length; i++) {
    const a = BESIDE[i];
    if (B[a] !== ATTACKER || HIT[a] === hitStamp) continue;
    const dd = AWAY[i];
    if (B[a - dd] !== EMPTY) continue;
    const t = a + dd;
    if (B[t] === EMPTY && reaches(t, false)) {
      HIT[a] = hitStamp;
      onA++;
    }
  }
  return threat(onA, toMove) * 60 - threat(onD, !toMove) * 100;
}

/** Counts ground near the corners along one line from `t`. */
function ground(t: number, e: number) {
  let n = 0;
  for (let u = t + e; B[u] === EMPTY && MARK[u] !== stamp; u += e) {
    MARK[u] = stamp;
    if (DIST[u] < 3) n += DIST[u] === 2 ? 1 : 2;
  }
  return n;
}

function evaluate(): number {
  measure();
  const toMove = side === DEFEND;
  const far = DIST[king];
  if (far === 1 && toMove) return WIN / 4;
  let score = worth + (far <= 2 ? 220 : 0);
  let room = 0;
  let direct = 0;
  let ways = 0;
  let exits = 0;
  let press = 0;
  let near = 0;
  let three = false;
  for (let d = 0; d < 4; d++) {
    const dd = DIRS[d];
    let t = king + dd;
    const v = B[t];
    if (v === WALL) continue;
    if (v === ATTACKER || t === SEAT) press++;
    let open = 0;
    let len = 0;
    for (; B[t] === EMPTY; t += dd) {
      len++;
      const x = DIST[t];
      if (x === 3) continue;
      if (x === 2) three = true;
      else if (x === 1) {
        exits++;
        open = 1;
      } else direct++;
    }
    room += len;
    ways += open;
    if (len < 4 && B[t] === ATTACKER) near += 4 - len;
  }
  if (direct > 1) return WIN / 8;
  if (far === 3 && three) score += 100;
  score += room * 6 + Math.min(exits, 6) * 15 + ways * 40;
  // Two separate ways out are hard to stop.
  if (ways > 1) score += toMove ? 1500 : 800;
  else if (ways && toMove) score += 200;

  // How much ground near the corners the king can reach in two moves.
  if (wary && far >= 2 && ones) {
    stamp++;
    let n = 0;
    for (let d = 0; d < 4 && n < 30; d++) {
      const dd = DIRS[d];
      const e = d & 1 ? W : 1;
      for (let t = king + dd; B[t] === EMPTY; t += dd) n += ground(t, e) + ground(t, -e);
    }
    score += Math.min(n, 30) * 20;
  }
  // With few guards left, attackers close in on the king.
  score -= near * (guards <= 2 ? 20 : 6) + press * press * (EDGE[king] ? 10 : 30);

  // Each corner wants attackers posted by it, most of all the one nearest the king.
  const q = king === SEAT ? -1 : QUAD[king];
  for (let i = 0; i < 4; i++) {
    const h = Math.min(held[i], 3);
    score -= h * (i === q ? 60 : 30);
  }
  return score + threats(toMove);
}

// ---- The ring ----

// The first and last column inside the ring on each row, with one row beyond each edge.
const LO = new Array<number>(N + 2).fill(0);
const HI = new Array<number>(N + 2).fill(0);
let bestCost = 0;
let bestRing: number[] = [];
let wall: number[] = [];

/**
 * Tries an eight-sided ring whose inside lies strictly between the given
 * bounds on row, column, row + column, and row - column.
 */
function tryRing(
  a0: number,
  a1: number,
  b0: number,
  b1: number,
  s0: number,
  s1: number,
  t0: number,
  t1: number,
  onEdge: boolean,
) {
  let area = 0;
  for (let r = -1; r <= 11; r++) {
    let lo = 99;
    let hi = -99;
    if (r > a0 && r < a1) {
      lo = b0 + 1;
      if (s0 - r + 1 > lo) lo = s0 - r + 1;
      if (r - t1 + 1 > lo) lo = r - t1 + 1;
      hi = b1 - 1;
      if (s1 - r - 1 < hi) hi = s1 - r - 1;
      if (r - t0 - 1 < hi) hi = r - t0 - 1;
      if (lo > hi) {
        lo = 99;
        hi = -99;
      } else if (r >= 0 && r <= 10) {
        const l = Math.max(lo, 0);
        const h = Math.min(hi, 10);
        if (l <= h) {
          if (!onEdge && (r === 0 || r === 10 || l === 0 || h === 10)) return;
          area += h - l + 1;
        }
      }
    }
    LO[r + 1] = lo;
    HI[r + 1] = hi;
  }
  // Each gap costs one, and a tighter ring is better.
  let cost = area * 0.3;
  if (cost >= bestCost) return;
  wall.length = 0;
  for (let r = 0; r <= 10; r++) {
    const lo = LO[r + 1];
    const hi = HI[r + 1];
    const lo1 = LO[r];
    const hi1 = HI[r];
    const lo2 = LO[r + 2];
    const hi2 = HI[r + 2];
    let from = lo - 1;
    if (lo1 < from) from = lo1;
    if (lo2 < from) from = lo2;
    let to = hi + 1;
    if (hi1 > to) to = hi1;
    if (hi2 > to) to = hi2;
    if (from < 0) from = 0;
    if (to > 10) to = 10;
    const base = (r + 1) * W + 1;
    for (let c = from; c <= to; c++) {
      if (c >= lo && c <= hi) {
        c = hi;
        continue;
      }
      if (c === lo - 1 || c === hi + 1 || (c >= lo1 && c <= hi1) || (c >= lo2 && c <= hi2)) {
        const s = base + c;
        if (HOLY[s]) return;
        wall.push(s);
        if (B[s] !== ATTACKER && ++cost >= bestCost) return;
      }
    }
  }
  bestCost = cost;
  const spare = bestRing;
  bestRing = wall;
  wall = spare;
}

/**
 * Picks the ring that shuts in the king and every guard with the fewest gaps.
 * Attackers are drawn onto it, and defenders try to break it.
 */
function planRing() {
  let r0 = 10,
    r1 = 0,
    c0 = 10,
    c1 = 0;
  let lo1 = 99,
    hi1 = -99,
    lo2 = 99,
    hi2 = -99;
  let sr = 0,
    sc = 0;
  for (let i = 0; i <= guards; i++) {
    const s = i < guards ? GUARDS[i] : king;
    const r = (s >> 4) - 1;
    const c = (s & 15) - 1;
    if (r < r0) r0 = r;
    if (r > r1) r1 = r;
    if (c < c0) c0 = c;
    if (c > c1) c1 = c;
    if (r + c < lo1) lo1 = r + c;
    if (r + c > hi1) hi1 = r + c;
    if (r - c < lo2) lo2 = r - c;
    if (r - c > hi2) hi2 = r - c;
    sr += r;
    sc += c;
  }
  // With a defender on the edge, the edge itself closes the ring.
  const onEdge = r0 === 0 || c0 === 0 || r1 === 10 || c1 === 10;
  bestCost = Infinity;
  bestRing = [];
  for (let m = 1; m <= 3; m++)
    for (let k = 1; k <= 3; k++) {
      const a0 = r0 - m,
        a1 = r1 + m,
        b0 = c0 - m,
        b1 = c1 + m;
      tryRing(a0, a1, b0, b1, lo1 - k, hi1 + k, lo2 - k, hi2 + k, onEdge);
      tryRing(a0, a1, b0, b1, lo1 - k - 1, hi1 + k, lo2 - k, hi2 + k + 1, onEdge);
      tryRing(a0, a1, b0, b1, lo1 - k, hi1 + k + 1, lo2 - k - 1, hi2 + k, onEdge);
    }
  const cr = Math.round(sr / (guards + 1));
  const cc = Math.round(sc / (guards + 1));
  for (let r = cr - 1; r <= cr + 1; r++)
    for (let c = cc - 1; c <= cc + 1; c++) {
      const R = Math.max(r + c - lo1, hi1 - r - c, r - c - lo2, hi2 - r + c) + 1;
      for (let e = R; e <= R + 1; e++)
        tryRing(-99, 99, -99, 99, r + c - e, r + c + e, r - c - e, r - c + e, onEdge);
    }
  for (const s of ring) {
    WA[s] += ringed;
  }
  ring = bestRing.slice();
  ringed = RINGED[side];
  for (const s of ring) {
    WA[s] -= ringed;
  }
}

// ---- Choosing which moves to look at ----

const HOT = table(0);
const SPOTS: number[] = [];
let spots = 0;
function heat(s: number, w: number) {
  if (HOT[s] === 0) SPOTS[spots++] = s;
  HOT[s] += w;
}

/** Heats the squares between `t` and any corner it sees. */
function block(t: number) {
  for (let d = 0; d < 4; d++) {
    const dd = DIRS[d];
    let u = t + dd;
    while (B[u] === EMPTY && DIST[u] === 1) u += dd;
    if (DIST[u] === 0) for (let x = t + dd; x !== u; x += dd) heat(x, 150);
  }
}

function grab(t: number) {
  if (B[t] === EMPTY && !HOLY[t]) heat(t, 220);
}

/** Marks the squares worth moving to: the king's ways out, captures, and gaps in the ring. */
function prepare(all: boolean) {
  for (let i = 0; i < spots; i++) HOT[SPOTS[i]] = 0;
  spots = 0;
  measure();
  const att = side === ATTACK;
  const n = att && !EDGE[king] ? closed() : 0;
  const press = n === 3 ? 2000 : n === 2 ? 250 : 60;
  for (let d = 0; d < 4; d++) {
    const dd = DIRS[d];
    let t = king + dd;
    if (B[t] !== EMPTY) continue;
    if (att) heat(t, press);
    let end = 0;
    let w = 0;
    for (; B[t] === EMPTY; t += dd) {
      const x = DIST[t];
      if (x < 3) {
        if (x === 0) {
          end = t;
          w = 1000;
        } else if (x === 1 && w <= 200) {
          end = t;
          w = 200;
          if (att) block(t);
        } else if (x === 2 && w <= 40) {
          end = t;
          w = 40;
        }
      }
      if (att && all) heat(t, 10);
    }
    if (end && (att || all))
      for (t = king + dd; t !== end + dd; t += dd) if (DIST[t] !== 0) heat(t, att ? w : -w / 2);
  }
  for (let i = 0; i <= guards; i++) {
    const c = i < guards ? GUARDS[i] : king;
    if (att && i === guards) break;
    for (let d = 0; d < 4; d++) {
      const dd = DIRS[d];
      const a = c + dd;
      if (att) {
        if (B[a] === ATTACKER || (B[a] === EMPTY && HOLY[a])) grab(c - dd);
      } else if (B[a] === ATTACKER) grab(a + dd);
    }
  }
  if (att) {
    for (let i = 0; i < ring.length; i++) if (B[ring[i]] === EMPTY) heat(ring[i], ringed);
  } else {
    for (let i = 0; i < BESIDE.length; i++) {
      const a = BESIDE[i];
      if (B[a] === ATTACKER && B[a - AWAY[i]] === EMPTY) grab(a + AWAY[i]);
    }
  }
}

// Moves keyed by promise. No side ever has this many.
const KEYS = new Int32Array(1024);
let nkeys = 0;
let seed = 1;
let noise = 0;
function jitter() {
  seed = (Math.imul(seed, 1103515245) + 12345) & 0x7fffffff;
  return (((seed >> 8) % 1024) * noise) / 1024;
}
function add(k: number, from: number, to: number) {
  const q = k < -2000 ? 0 : k > 14000 ? 16000 : (k + 2000) | 0;
  KEYS[nkeys++] = q * 65536 + ((from << 8) | to);
}

/** The `keep` best moves found, best first. */
function top(keep: number): number[] {
  const out: number[] = [];
  if (nkeys > 40 && keep > 12) {
    const sorted = KEYS.subarray(0, nkeys).sort();
    for (let i = nkeys - 1; i >= 0 && out.length < keep; i--) out.push(sorted[i] & 65535);
    return out;
  }
  const best: number[] = [];
  for (let i = 0; i < nkeys; i++) {
    const k = KEYS[i];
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
  for (let i = 0; i < best.length; i++) out.push(best[i] & 65535);
  return out;
}

const KING_LEAN = [5000, 400, 120, 60];
function kingSteps() {
  for (let d = 0; d < 4; d++) {
    const dd = DIRS[d];
    for (let t = king + dd; B[t] === EMPTY; t += dd) {
      add(
        KING_LEAN[DIST[t]] +
          (FORK[t] ? 100 : 0) +
          Math.max(HOT[t], 0) +
          WK[t] -
          WK[king] +
          (noise ? jitter() : 0),
        king,
        t,
      );
    }
  }
}

/** The first piece the king sees in each direction. */
const SIGHT = [0, 0, 0, 0];
function look() {
  for (let d = 0; d < 4; d++) {
    const dd = DIRS[d];
    let t = king + dd;
    while (B[t] === EMPTY) t += dd;
    SIGHT[d] = t;
  }
}

function stepsFrom(c: number, att: boolean) {
  const w = att ? WA : WD;
  const sign = att ? -1 : 1;
  let base = -sign * w[c];
  if (c === SIGHT[0] || c === SIGHT[1] || c === SIGHT[2] || c === SIGHT[3]) base += att ? -30 : 50;
  for (let d = 0; d < 4; d++) {
    const dd = DIRS[d];
    for (let t = c + dd; B[t] === EMPTY; t += dd)
      if (!HOLY[t]) add(base + sign * w[t] + HOT[t] + jitter(), c, t);
  }
}

function everyStep() {
  prepare(true);
  look();
  nkeys = 0;
  if (side === ATTACK) {
    for (let i = 0; i < CELLS; i++) if (B[SQUARES[i]] === ATTACKER) stepsFrom(SQUARES[i], true);
  } else {
    kingSteps();
    for (let i = 0; i < guards; i++) stepsFrom(GUARDS[i], false);
  }
}

/** Below the root, only moves onto marked squares and moves of the king. */
function someSteps() {
  prepare(false);
  nkeys = 0;
  const att = side === ATTACK;
  const own = att ? ATTACKER : DEFENDER;
  const w = WORTH[own];
  const sign = att ? -1 : 1;
  for (let i = 0; i < spots; i++) {
    const t = SPOTS[i];
    const h = HOT[t];
    if (h < 40 || HOLY[t]) continue;
    for (let d = 0; d < 4; d++) {
      const dd = DIRS[d];
      let c = t + dd;
      while (B[c] === EMPTY) c += dd;
      if (B[c] === own) {
        add(h + sign * (w[t] - w[c]), c, t);
        break;
      }
    }
  }
  if (!att) {
    kingSteps();
    look();
    // Step a guard out of the king's way.
    for (let d = 0; d < 4; d++) {
      const t = SIGHT[d];
      if (B[t] !== DEFENDER) continue;
      const e = d & 1 ? W : 1;
      if (B[t + e] === EMPTY && !HOLY[t + e]) add(60, t, t + e);
      if (B[t - e] === EMPTY && !HOLY[t - e]) add(60, t, t - e);
    }
  }
}

const LEVELS: Record<
  Strength,
  { depth: number; nodes: number; scan: number; root: number; inner: number; noise: number }
> = {
  easy: { depth: 1, nodes: 20, scan: 24, root: 8, inner: 6, noise: 120 },
  medium: { depth: 3, nodes: 100, scan: 24, root: 6, inner: 6, noise: 80 },
  hard: { depth: 3, nodes: 260, scan: 44, root: 10, inner: 9, noise: 10 },
};

const FROM = table(0);
const QUEUE = table(0);

/**
 * Marks with `stamp` the empty squares on one way from the king to the edge.
 * A move that closes the ring must fill one of them.
 */
function markWay() {
  stamp++;
  if (EDGE[king]) return;
  const seenHere = ++hitStamp;
  let head = 0;
  let tail = 0;
  QUEUE[tail++] = king;
  HIT[king] = seenHere;
  while (head < tail) {
    const c = QUEUE[head++];
    for (let d = 0; d < 4; d++) {
      const t = c + DIRS[d];
      if (B[t] === ATTACKER || HIT[t] === seenHere) continue;
      HIT[t] = seenHere;
      FROM[t] = c;
      if (EDGE[t]) {
        for (let u = t; u !== king; u = FROM[u]) if (B[u] === EMPTY && !HOLY[u]) MARK[u] = stamp;
        return;
      }
      QUEUE[tail++] = t;
    }
  }
}

/** A move that wins at once, or -1. */
function finisher(now: number[]) {
  if (side === DEFEND) {
    for (let i = 0; i < nkeys; i++) {
      const m = KEYS[i] & 65535;
      const to = m & 255;
      if (m >> 8 === king && HOLY[to] && to !== SEAT) return m;
    }
    return -1;
  }
  markWay();
  const k = unpad(king);
  for (let i = 0; i < nkeys; i++) {
    const m = KEYS[i] & 65535;
    const to = m & 255;
    const off = to - king;
    const beside = off === 1 || off === -1 || off === W || off === -W;
    const seal = MARK[to] === stamp;
    if (!beside && !seal && guards >= 4) continue;
    make(m);
    let won = winner >= 0;
    const trap = !won && guards < 4 && !kingFree();
    if (!won && (seal || trap)) {
      const f = unpad(m >> 8);
      const t = unpad(to);
      const after = log[0] ? cellsNow() : now;
      after[t] = ATTACKER;
      after[f] = EMPTY;
      won = (seal && encircled(after, k)) || (trap && !hasMove(after, DEFEND));
      after[f] = ATTACKER;
      after[t] = EMPTY;
    }
    unmake(m);
    if (won) return m;
  }
  return -1;
}

export function choose(
  cells: Cells,
  who: number,
  seen: readonly string[],
  strength: Strength,
  random: Random,
): Step {
  const lv = LEVELS[strength];
  worth = 0;
  guards = 0;
  winner = -1;
  stuck = false;
  fresh = false;
  log.length = 0;
  side = who;
  held.fill(0);
  for (let c = 0; c < CELLS; c++) {
    const s = SQUARES[c];
    const v = cells[c];
    B[s] = v;
    if (v === KING) king = s;
    else if (v === DEFENDER) {
      SLOT[s] = guards;
      GUARDS[guards++] = s;
    }
  }
  const att = who === ATTACK;
  wary = att;
  planRing();
  for (let c = 0; c < CELLS; c++) {
    const s = SQUARES[c];
    const v = B[s];
    if (v === EMPTY) continue;
    worth += WORTH[v][s];
    if (v === ATTACKER && GATE[s] >= 0) held[GATE[s]]++;
  }
  const sign = att ? -1 : 1;
  const unpack = (m: number): Step => ({ from: unpad(m >> 8), to: unpad(m & 255) });

  seed = random.int(1, 2 ** 30);
  noise = lv.noise;
  everyStep();

  const now = cellsNow();
  const win = finisher(now);
  if (win >= 0) return unpack(win);

  // Score the promising moves one ply deep and keep the best few.
  const scan = top(lv.scan);
  const before = seen.length > 3 ? new Set(seen) : null;
  const lean = new Map<number, number>();
  nkeys = 0;
  for (const m of scan) {
    const from = m >> 8;
    const to = m & 255;
    make(m);
    let l = jitter();
    if (before && log[0] === 0) {
      const f = unpad(from);
      const t = unpad(to);
      now[t] = now[f];
      now[f] = EMPTY;
      // Shying away from old positions keeps the bot from shuffling.
      if (before.has(fingerprint(now, side))) l -= 300;
      now[f] = now[t];
      now[t] = EMPTY;
    }
    lean.set(m, l);
    add((sign * evaluate() + l) / 8 + 6000, from, to);
    unmake(m);
  }
  noise = 0;
  const root = top(lv.root);
  let bias = 0;

  const found = search<number, number>(0, {
    moves: () => {
      if (!log.length) return root;
      someSteps();
      const list = top(lv.inner);
      if (list.length) return list;
      // With nothing pressing, let the other side move again.
      if (hasMove(cellsNow(), side)) return [-1];
      stuck = true;
      return list;
    },
    apply: (_, m) => {
      if (!log.length) bias = lean.get(m)!;
      make(m);
      return 0;
    },
    undo: (_, m) => unmake(m),
    over: () => winner >= 0,
    score: () => {
      const w = stuck ? 1 - side : winner;
      if (w >= 0) return w === who ? WIN : -WIN;
      return sign * evaluate() + bias;
    },
    nodes: lv.nodes,
    depth: lv.depth,
    random,
  });
  return unpack(found.move!);
}
