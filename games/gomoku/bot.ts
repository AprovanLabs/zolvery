import { ALL_DIRS, type Random, type Strength } from 'zolvery';
import { BLACK, center, OPENINGS, type State, shape, stone, turned, WHITE } from './board';

const FIVE = 1_000_000;
const OPEN_FOUR = 50_000;
const FOUR_THREE = 30_000;
const FOUR = 10_000;
const FORK = 8_000;
const OPEN_THREE = 1_500;
const THREE = 150;
const OPEN_TWO = 100;
const TWO = 12;

const DR = [0, 1, 1, 1];
const DC = [1, 0, 1, -1];
// Cells along one axis: 1 own, 0 empty, 2 blocked. Index 5 is the point weighed.
const L = new Int8Array(11);

function read(b: number[], n: number, i: number, d: number, me: number) {
  const r = (i / n) | 0;
  const c = i % n;
  for (let k = -5; k <= 5; k++) {
    if (!k) {
      L[5] = 1;
      continue;
    }
    const y = r + DR[d] * k;
    const x = c + DC[d] * k;
    if (y < 0 || y >= n || x < 0 || x >= n) L[k + 5] = 2;
    else {
      const v = b[y * n + x];
      L[k + 5] = v === 0 ? 0 : v === me ? 1 : 2;
    }
  }
}

/** How many points along the axis would finish five. */
function finishers() {
  let count = 0;
  for (let k = 1; k <= 9; k++) {
    if (L[k] !== 0) continue;
    let len = 1;
    for (let j = k - 1; j >= 0 && L[j] === 1; j--) len++;
    for (let j = k + 1; j <= 10 && L[j] === 1; j++) len++;
    if (len >= 5 && ++count === 2) return 2;
  }
  return count;
}

/** What a stone in the middle of `L` makes along that axis. */
function along(): number {
  let lo = 5;
  let hi = 5;
  while (lo > 0 && L[lo - 1] === 1) lo--;
  while (hi < 10 && L[hi + 1] === 1) hi++;
  const len = hi - lo + 1;
  if (len >= 5) return FIVE;
  // Room for five at all.
  let a = lo;
  let z = hi;
  while (a > 1 && L[a - 1] !== 2) a--;
  while (z < 9 && L[z + 1] !== 2) z++;
  if (z - a + 1 < 5) return 0;
  let mine = 0;
  for (let k = a; k <= z; k++) if (L[k] === 1) mine++;
  if (mine === 1) return 2;

  if (mine >= 4) {
    const f = finishers();
    if (f >= 2) return OPEN_FOUR;
    if (f === 1) return FOUR;
  }
  if (mine >= 3) {
    for (let k = Math.max(a, 2); k <= Math.min(z, 8); k++) {
      if (L[k] !== 0) continue;
      L[k] = 1;
      const f = finishers();
      L[k] = 0;
      if (f >= 2) return OPEN_THREE;
    }
  }
  // The fullest window of five through the middle.
  let best = 0;
  let open = 0;
  for (let s = Math.max(a, 1); s <= 5 && s + 4 <= z; s++) {
    let m = 0;
    for (let k = s; k < s + 5; k++) m += L[k];
    if (m > best) best = m;
    open++;
  }
  const ends = (L[lo - 1] === 0 ? 1 : 0) + (L[hi + 1] === 0 ? 1 : 0);
  if (best >= 3) return THREE + open * 10;
  if (best === 2) return (ends === 2 && open >= 3 ? OPEN_TWO : TWO) + open * 4;
  return 2;
}

/** What placing `me` at `i` is worth to that side. */
function worth(b: number[], n: number, i: number, me: number): number {
  for (let d = 0; d < 4; d++) {
    read(b, n, i, d, me);
    AX[d] = along();
  }
  return join(AX, 0);
}

const AX = new Float64Array(4);

function join(ax: Float64Array, at: number): number {
  let total = 0;
  let fours = 0;
  let threes = 0;
  for (let d = 0; d < 4; d++) {
    const v = ax[at + d];
    if (v >= FIVE) return FIVE;
    if (v >= OPEN_FOUR) fours += 2;
    else if (v >= FOUR) fours++;
    else if (v >= OPEN_THREE) threes++;
    total += v;
  }
  if (fours >= 2) return OPEN_FOUR + total;
  if (fours && threes) return FOUR_THREE + Math.min(total, 9_000);
  if (threes >= 2) return FORK;
  if (fours) return FOUR + Math.min(total, 9_000);
  return total;
}

/** Empty points within two of a stone. */
function near(b: number[], n: number): number[] {
  const seen = new Uint8Array(n * n);
  const out: number[] = [];
  for (let i = 0; i < n * n; i++) {
    if (!b[i]) continue;
    const r = (i / n) | 0;
    const c = i % n;
    for (let y = Math.max(0, r - 2); y <= Math.min(n - 1, r + 2); y++)
      for (let x = Math.max(0, c - 2); x <= Math.min(n - 1, c + 2); x++) {
        const j = y * n + x;
        if (!b[j] && !seen[j]) {
          seen[j] = 1;
          out.push(j);
        }
      }
  }
  return out;
}

interface Option {
  i: number;
  att: number;
  def: number;
  v: number;
}

function options(b: number[], n: number, me: number, guard: number, list = near(b, n)) {
  const out: Option[] = [];
  for (const i of list) {
    const att = worth(b, n, i, me);
    const def = worth(b, n, i, 3 - me);
    out.push({ i, att, def, v: att * 1.1 + def * guard });
  }
  out.sort((p, q) => q.v - p.v);
  return out;
}

function opening(s: State, random: Random): number {
  const n = s.size;
  const c = center(n);
  if (!s.moves) return c;
  const fits: number[] = [];
  for (const [r1, c1, r2, c2] of OPENINGS)
    for (let way = 0; way < 8; way++) {
      const w = turned(n, r1, c1, way);
      if (s.moves === 1) fits.push(w);
      else if (s.board[w] === WHITE) fits.push(turned(n, r2, c2, way));
    }
  return random.pick(fits);
}

/** The color to take after the other player's opening. */
export function chooseColor(s: State, strength: Strength, random: Random): number {
  if (strength === 'easy') return random.pick([BLACK, WHITE]);
  const g = shape(s.size);
  const blacks = g.cells.filter((i) => s.board[i] === BLACK);
  const white = s.board.indexOf(WHITE);
  const gap = g.distance(blacks[0], blacks[1]);
  const guard = Math.min(g.distance(white, blacks[0]), g.distance(white, blacks[1]));
  const rim = (i: number) =>
    Math.min(g.row(i), g.col(i), s.size - 1 - g.row(i), s.size - 1 - g.col(i));
  if (guard >= 3 || rim(white) < 2) return rim(blacks[0]) < 2 && rim(blacks[1]) < 2 ? WHITE : BLACK;
  if (gap >= 4) return WHITE;
  if (rim(blacks[0]) < 2 || rim(blacks[1]) < 2) return WHITE;
  // Black's extra stone counts for more on the larger board.
  const lean = s.size > 13 ? 0.6 : gap === 1 ? 0.55 : 0.45;
  return random.next() < lean ? BLACK : WHITE;
}

export function choose(s: State, strength: Strength, random: Random): number {
  const n = s.size;
  const b = s.board.slice();
  const me = stone(s);
  if (s.swap === 'set') return opening(s, random);
  if (!s.moves) return center(n);
  if (s.moves === 1) return random.pick(shape(n).neighbors(s.last, ALL_DIRS));
  const list = near(b, n);

  const guard = strength === 'easy' ? 0.6 : strength === 'medium' ? 0.8 : 0.9;
  const all = options(b, n, me, guard, list);
  if (!all.length) return b.indexOf(0);
  const win = all.find((o) => o.att >= FIVE);
  const stop = all.find((o) => o.def >= FIVE);

  if (strength === 'easy') {
    if (win && random.next() < 0.9) return win.i;
    if (stop && random.next() < 0.75) return stop.i;
    const calm = all.filter((o) => o.att < FIVE && o.def < FIVE);
    const pool = (calm.length ? calm : all).slice(0, 6);
    return random.pick(pool).i;
  }
  if (win) return win.i;
  if (stop) return stop.i;
  const sure = all.find((o) => o.att >= OPEN_FOUR);
  if (sure) return sure.i;

  if (strength === 'medium') {
    const top = all.filter((o) => o.v >= all[0].v * 0.5).slice(0, 4);
    return random.pick(top).i;
  }

  // Look a few moves ahead from the likeliest moves.
  const danger = all.some((o) => o.def >= OPEN_FOUR);
  const top = (danger ? all.filter((o) => o.def >= OPEN_FOUR || o.att >= FOUR) : all).slice(0, 8);
  const t: Tree = {
    b,
    n,
    pool: all.slice(0, 40).map((o) => o.i),
    val: [new Float64Array(n * n), new Float64Array(n * n)],
    ax: [new Float64Array(n * n * 4), new Float64Array(n * n * 4)],
    inPool: new Uint8Array(n * n),
    nodes: 0,
  };
  for (const i of t.pool) {
    t.inPool[i] = 1;
    for (let c = 0; c < 2; c++) {
      for (let d = 0; d < 4; d++) {
        read(b, n, i, d, c + 1);
        t.ax[c][i * 4 + d] = along();
      }
      t.val[c][i] = join(t.ax[c], i * 4);
    }
  }
  let best = top[0].i;
  let high = -Infinity;
  for (const o of top) {
    const undo = put(t, o.i, me);
    const gain = settle(o.att);
    const v = gain - ahead(t, 3 - me, DEPTH, -Infinity, gain - high + 10) + random.next() * 30;
    undo();
    if (v > high) {
      high = v;
      best = o.i;
    }
  }
  return best;
}

const DEPTH = 3;
const WIDTH = 4;

interface Tree {
  b: number[];
  n: number;
  pool: number[];
  val: [Float64Array, Float64Array];
  ax: [Float64Array, Float64Array];
  inPool: Uint8Array;
  nodes: number;
}

/** Plays a stone and refreshes the worth of points in line with it. Returns how to undo it. */
function put(t: Tree, i: number, me: number) {
  const { b, n, val, ax } = t;
  b[i] = me;
  t.nodes++;
  const r = (i / n) | 0;
  const c = i % n;
  const kept: number[] = [];
  for (let d = 0; d < 4; d++)
    for (let k = -4; k <= 4; k++) {
      const y = r + DR[d] * k;
      const x = c + DC[d] * k;
      if (!k || y < 0 || y >= n || x < 0 || x >= n) continue;
      const j = y * n + x;
      if (b[j] || !t.inPool[j]) continue;
      kept.push(j * 4 + d, ax[0][j * 4 + d], ax[1][j * 4 + d], val[0][j], val[1][j]);
      for (let s = 0; s < 2; s++) {
        read(b, n, j, d, s + 1);
        ax[s][j * 4 + d] = along();
        val[s][j] = join(ax[s], j * 4);
      }
    }
  return () => {
    b[i] = 0;
    for (let k = 0; k < kept.length; k += 5) {
      const at = kept[k];
      ax[0][at] = kept[k + 1];
      ax[1][at] = kept[k + 2];
      val[0][at >> 2] = kept[k + 3];
      val[1][at >> 2] = kept[k + 4];
    }
  };
}

/** A settled worth for a shape, so that threats compare fairly. */
const settle = (v: number) => (v >= FORK ? 3000 : Math.min(v, 4000) * 0.5);

/** What the position is worth to `me`, who moves now. */
function ahead(t: Tree, me: number, depth: number, alpha: number, beta: number): number {
  const A = t.val[me - 1];
  const D = t.val[2 - me];
  let att = 0;
  let def = 0;
  let block = -1;
  for (const i of t.pool) {
    if (t.b[i]) continue;
    if (A[i] > att) att = A[i];
    if (D[i] > def) {
      def = D[i];
      block = i;
    }
  }
  if (att >= FIVE) return FIVE / 10 + depth;
  if (def < FIVE && att >= OPEN_FOUR) return FIVE / 10 + depth;
  if (def < FIVE && att >= FOUR_THREE) return FIVE / 20;
  if (block < 0) return 0;
  if (depth === 0 || t.nodes > 300) {
    if (def >= FIVE) return -1500;
    return settle(att) * 0.8 - settle(def) * 0.5 + (att >= FORK ? 6000 : 0);
  }
  let pick: number[];
  if (def >= FIVE) pick = [block];
  else {
    pick = t.pool.filter((i) => !t.b[i] && (def < OPEN_FOUR || D[i] >= OPEN_FOUR || A[i] >= FOUR));
    pick.sort((p, q) => A[q] * 1.1 + D[q] * 0.9 - (A[p] * 1.1 + D[p] * 0.9));
    pick = pick.slice(0, WIDTH);
  }
  let best = -Infinity;
  for (const i of pick) {
    const gain = settle(A[i]);
    const undo = put(t, i, me);
    const v = gain - ahead(t, 3 - me, depth - 1, gain - beta, gain - alpha);
    undo();
    if (v > best) best = v;
    if (v > alpha) alpha = v;
    if (alpha >= beta) break;
  }
  return best;
}
