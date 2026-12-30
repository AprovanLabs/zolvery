// The computer player. It uses the shared search and plays out captures at
// the end of each line, so an exchange is never judged halfway.
import { type Random, type Strength, search, WIN } from 'zolvery';
import {
  attacked,
  CANNON,
  CHARIOT,
  canMove,
  ELEPHANT,
  GENERAL,
  GUARD,
  generate,
  HORSE,
  make,
  rankOf,
  SOLDIER,
  safe,
  unmake,
} from './board';
import { allowed, fingerprint, QUIET, type State } from './match';

const VALUE = [0, 100, 200, 200, 400, 450, 900, 20000];

export const LEVELS: Record<
  Strength,
  { nodes: number; depth: number; width: number; noise: number }
> = {
  easy: { nodes: 60, depth: 1, width: 6, noise: 120 },
  medium: { nodes: 150, depth: 2, width: 8, noise: 30 },
  hard: { nodes: 450, depth: 6, width: 10, noise: 0 },
};

// Bonus for each kind by [rank, distance from the edge], rank 0 at home.
const PLACE: Record<number, number[][]> = {
  [SOLDIER]: [
    [0, 0, 0, 0, 0],
    [0, 0, 0, 0, 0],
    [0, 0, 0, 0, 0],
    [-6, 0, -4, 0, 14],
    [-4, 0, 10, 0, 20],
    [30, 40, 55, 70, 80],
    [40, 55, 75, 95, 105],
    [50, 75, 100, 125, 130],
    [50, 80, 120, 160, 150],
    [0, 5, 15, 30, 30],
  ],
  [HORSE]: [
    [0, -15, 0, 0, 0],
    [-10, 5, 0, 10, -40],
    [0, 5, 20, 20, 0],
    [5, 15, 25, 25, 20],
    [5, 25, 30, 35, 30],
    [10, 25, 35, 40, 40],
    [10, 30, 45, 45, 45],
    [15, 35, 60, 55, 40],
    [10, 30, 50, 40, 10],
    [0, 5, 10, 10, 0],
  ],
  [CANNON]: [
    [0, 0, 5, 10, 10],
    [0, 5, 5, 10, 10],
    [5, 5, 0, 15, 30],
    [0, 0, 0, 5, 30],
    [0, 5, 10, 10, 30],
    [0, 5, 10, 10, 30],
    [0, 10, 5, 15, 30],
    [5, 5, 0, -10, -10],
    [5, 5, 0, -10, -20],
    [20, 20, 0, -10, -20],
  ],
  [CHARIOT]: [
    [-10, 10, 5, 20, 0],
    [5, 15, 10, 20, 0],
    [-5, 15, 10, 20, 10],
    [5, 20, 15, 25, 25],
    [15, 20, 20, 30, 30],
    [15, 25, 20, 30, 30],
    [10, 25, 20, 30, 30],
    [10, 15, 15, 30, 30],
    [10, 20, 20, 35, 20],
    [10, 15, 10, 25, 20],
  ],
};

let TABLE: number[][] | null = null;
function table() {
  const t: number[][] = [];
  for (let p = 0; p < 16; p++) {
    const row: number[] = [];
    const kind = p & 7;
    const side = p >> 3;
    for (let i = 0; i < 90; i++) {
      const r = rankOf(i, side);
      const c = i % 9;
      const e = c < 4 ? c : 8 - c;
      let v = VALUE[kind];
      if (kind === GENERAL) v = -r * 12 - (e === 4 ? 0 : 6);
      else if (kind === GUARD) v += r === 1 ? 15 : 0;
      else if (kind === ELEPHANT) v += r === 2 && e === 4 ? 15 : r === 4 ? -5 : 0;
      else if (kind) v += PLACE[kind][r][e];
      row.push(side ? -v : v);
    }
    t.push(row);
  }
  TABLE = t;
  return t;
}

/** A position the search changes in place, keeping its score up to date. */
class Line {
  b: number[];
  side: number;
  at: number[][] = [[], []];
  slot: number[] = [];
  kings = [0, 0];
  count = [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0];
  score = 0;
  taken: number[] = [];
  t = TABLE ?? table();

  constructor(b: number[], side: number) {
    this.b = b.slice();
    this.side = side;
    for (let i = 0; i < 90; i++) {
      const p = b[i];
      this.slot.push(p ? this.at[p >> 3].push(i) - 1 : -1);
      if (!p) continue;
      this.score += this.t[p][i];
      this.count[p]++;
      if ((p & 7) === GENERAL) this.kings[p >> 3] = i;
    }
  }

  make(m: number) {
    const b = this.b;
    const from = m & 127;
    const to = m >> 7;
    const p = b[from];
    const q = b[to];
    const row = this.t[p];
    this.score += row[to] - row[from];
    if (q) {
      this.score -= this.t[q][to];
      this.count[q]--;
    }
    this.taken.push(q);
    b[to] = p;
    b[from] = 0;
    this.at[p >> 3][this.slot[from]] = to;
    this.slot[to] = this.slot[from];
    if ((p & 7) === GENERAL) this.kings[p >> 3] = to;
    this.side ^= 1;
  }

  undo(m: number) {
    const b = this.b;
    const from = m & 127;
    const to = m >> 7;
    const p = b[to];
    const q = this.taken.pop()!;
    const row = this.t[p];
    this.score += row[from] - row[to];
    b[from] = p;
    b[to] = q;
    this.at[p >> 3][this.slot[to]] = from;
    this.slot[from] = this.slot[to];
    if (q) {
      this.score += this.t[q][to];
      this.count[q]++;
      this.slot[to] = this.at[q >> 3].indexOf(to);
    }
    if ((p & 7) === GENERAL) this.kings[p >> 3] = from;
    this.side ^= 1;
  }

  /** Whether `side`'s general is attacked. */
  checked(side: number) {
    return attacked(this.b, this.kings[side], side ^ 1);
  }

  /** Score for the side to move. */
  value() {
    const n = this.count;
    let s = this.score;
    const red = n[4] * 400 + n[5] * 450 + n[6] * 900;
    const black = n[12] * 400 + n[13] * 450 + n[14] * 900;
    if (red + black < 2600) {
      // Late in the game soldiers matter more and defenders less.
      const guards = n[2] + n[3];
      const walls = n[10] + n[11];
      s += (n[1] - n[9]) * 50 - (guards - walls) * 40;
      // A side with nothing to attack with can't win.
      if (!red && !n[1] && s > 0) s = 0;
      if (!black && !n[9] && s < 0) s = 0;
      // A lone chariot rarely beats a full defense.
      if (red === 900 && !n[1] && walls === 4 && s > 0) s = (s / 4) | 0;
      if (black === 900 && !n[9] && guards === 4 && s < 0) s = (s / 4) | 0;
    }
    return this.side ? -s : s;
  }

  /** Plays out the most promising captures and returns the score for the side to move. */
  calm(alpha: number, beta: number, left: number): number {
    const stand = this.value();
    if (stand >= beta || left <= 0) return stand;
    const b = this.b;
    const me = this.side;
    const list = generate(b, me, true, this.at[me]);
    if (!list.length) return stand;
    if (stand > alpha) alpha = stand;
    for (let n = 0; n < 2 && list.length; n++) {
      let best = 0;
      for (let k = 1; k < list.length; k++) if (gain(b, list[k]) > gain(b, list[best])) best = k;
      const m = list[best];
      list[best] = list[list.length - 1];
      list.pop();
      const won = VALUE[b[m >> 7] & 7];
      if (stand + won + 150 < alpha) break;
      const cost = VALUE[b[m & 127] & 7];
      this.make(m);
      if (this.checked(me) || (cost > won + 100 && attacked(b, m >> 7, me ^ 1))) {
        this.undo(m);
        continue;
      }
      const v = -this.calm(-beta, -alpha, left - 1);
      this.undo(m);
      if (v >= beta) return v;
      if (v > alpha) alpha = v;
    }
    return alpha;
  }

  key(m: number) {
    const b = this.b;
    const row = this.t[b[m & 127]];
    const step = row[m >> 7] - row[m & 127];
    return (this.side ? -step : step) + (b[m >> 7] ? 1000 + gain(b, m) : 0);
  }

  /** The best `width` legal moves, captures and advances first. */
  promising(width: number) {
    const b = this.b;
    const all = generate(b, this.side, false, this.at[this.side]);
    const keys: number[] = [];
    for (let k = 0; k < all.length; k++) keys.push(this.key(all[k]));
    const king = this.kings[this.side];
    const out: number[] = [];
    while (out.length < width && all.length) {
      let best = 0;
      for (let k = 1; k < all.length; k++) if (keys[k] > keys[best]) best = k;
      const m = all[best];
      all[best] = all[all.length - 1];
      keys[best] = keys[keys.length - 1];
      all.pop();
      keys.pop();
      if (safe(b, m, king)) out.push(m);
    }
    return out;
  }
}

/** Score for Red. */
export const evaluate = (b: number[]) => new Line(b, 0).value();

const gain = (b: number[], m: number) => VALUE[b[m >> 7] & 7] * 16 - (b[m & 127] & 7);

export function think(s: State, strength: Strength, random: Random, level = LEVELS[strength]) {
  const line = new Line(s.board, s.side);
  const b = line.b;
  const me = s.side;
  const root = allowed(s);
  const lead = line.value();
  if (root.length === 1) return { move: root[0], score: lead, nodes: 0 };

  const spread = level.noise || (s.plies < 8 ? 16 : 0);
  const bias = new Map<number, number>();
  const drawn = new Set<number>();
  const old = new Map<number, number>();
  for (const id of s.seen) old.set(id, (old.get(id) ?? 0) + 1);
  const late = s.trail.length + 1 >= QUIET;
  for (const m of root) {
    let v = spread ? random.int(-spread, spread) : 0;
    if (!b[m >> 7] && (late || s.trail.length > 2)) {
      make(b, m);
      const n = old.get(fingerprint(b, me ^ 1)) ?? 0;
      if ((late || n >= 2) && canMove(b, me ^ 1)) drawn.add(m);
      // Shying away from old positions when ahead keeps the bot moving on.
      else if (n) v -= lead > 0 ? 40 : 5;
      unmake(b, m);
    }
    bias.set(m, v);
  }

  let lean = 0;
  let over = false;
  let stuck = false;
  const settle = strength === 'easy' ? 1 : 3;

  const found = search<number, number>(0, {
    moves: () => {
      if (!line.taken.length) return root;
      const list = line.promising(level.width);
      stuck = !list.length;
      return list;
    },
    apply: (_, m) => {
      if (!line.taken.length) {
        lean = bias.get(m)!;
        over = drawn.has(m);
      }
      line.make(m);
      stuck = false;
      return 0;
    },
    undo: (_, m) => {
      line.undo(m);
      stuck = false;
    },
    order: (_, m) => (line.taken.length ? 0 : line.key(m)),
    over: () => over,
    score: () => {
      if (over) return 0;
      const side = line.side;
      if (stuck) return side === me ? -WIN : WIN;
      // A check at the end of a line may be mate.
      let v = 0;
      if (line.checked(side)) {
        if (!canMove(b, side, line.at[side])) return side === me ? -WIN : WIN;
        v = -30;
      }
      v += line.calm(-Infinity, Infinity, settle);
      return (side === me ? v : -v) + lean;
    },
    nodes: level.nodes,
    depth: level.depth,
    random,
  });
  return { move: found.move!, score: found.score - bias.get(found.move!)!, nodes: found.nodes };
}

/** Whether the bot takes a draw offered by the side to move. */
export function accepts(s: State, strength: Strength, random: Random) {
  const score = -think(s, strength, random).score;
  return score < -200 || (s.plies > 80 && score < 30);
}

/** The bot's move, or null to offer a draw. */
export function choose(s: State, strength: Strength, random: Random) {
  const level = LEVELS[strength];
  // Long games get a shorter search, which bounds the work of a whole match.
  const nodes =
    s.plies > 100 ? Math.max(level.nodes >> 1, level.nodes - (s.plies - 100) * 3) : level.nodes;
  const { move, score } = think(s, strength, random, { ...level, nodes });
  // Bots that have gone nowhere for a long while offer to stop.
  const offer = !s.offer && s.trail.length >= 60 && score < 80 && s.plies % 20 < 2;
  return offer ? null : move;
}
