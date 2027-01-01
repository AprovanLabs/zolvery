// Shapes for small boards: patches, ridges with gaps, barriers with crossings,
// islands of an exact size, and boards that are the same for both sides.
// Like `generate`, everything here draws only from the `Random` it is given.
import type { Random } from '../api';
import { type FloodBoard, flood, routes } from './flood';
import { generate } from './generate';
import type { Dir } from './grid';
import { amount, boardOf, type Ground, groundOf, joinedIn, linked, sway, unit } from './ground';
import { noiseField, type TerrainBoard } from './terrain';

/** A count, or the fewest and most to choose between. */
export type CellCount = number | readonly [least: number, most: number];

/** Which way a line runs over a board. */
export type LayWay = 'across' | 'down';

// Joined ground

export interface JoinedOptions {
  /** Fewest open neighbors every open cell needs. 2 rules out dead ends. Defaults to 0. */
  room?: number;
  /** Which neighbors join on a `grid`, such as `ALL_DIRS`. */
  dirs?: readonly Dir[];
}

/**
 * Whether every cell that `open` accepts can be reached from every other, and
 * each has `room` open neighbors. False when no cell is open.
 */
export function isJoined(
  board: FloodBoard,
  open: (cell: number) => boolean,
  { room = 0, dirs }: JoinedOptions = {},
): boolean {
  return joinedIn(linked(board, dirs), open, room);
}

/** A cell whose loss splits an area. */
export interface Chokepoint {
  cell: number;
  /** How many cells would be cut off from the largest part left. */
  cut: number;
}

/** For each open cell, how many others its loss cuts off. */
function cutsIn(near: readonly number[][], open: (cell: number) => boolean): number[] {
  const n = near.length;
  const order = new Int32Array(n).fill(-1);
  const low = new Int32Array(n);
  const size = new Int32Array(n);
  const parent = new Int32Array(n).fill(-1);
  const next = new Int32Array(n);
  const off = new Int32Array(n);
  const most = new Int32Array(n);
  const cut: number[] = new Array(n).fill(0);
  let clock = 0;
  for (let root = 0; root < n; root++) {
    if (order[root] >= 0 || !open(root)) continue;
    const seen = [root];
    const stack = [root];
    order[root] = low[root] = clock++;
    size[root] = 1;
    while (stack.length) {
      const i = stack[stack.length - 1];
      if (next[i] < near[i].length) {
        const j = near[i][next[i]++];
        if (!open(j)) continue;
        if (order[j] < 0) {
          parent[j] = i;
          order[j] = low[j] = clock++;
          size[j] = 1;
          stack.push(j);
          seen.push(j);
        } else if (j !== parent[i]) low[i] = Math.min(low[i], order[j]);
        continue;
      }
      stack.pop();
      const p = parent[i];
      if (p < 0) continue;
      size[p] += size[i];
      low[p] = Math.min(low[p], low[i]);
      if (low[i] >= order[p]) {
        off[p] += size[i];
        most[p] = Math.max(most[p], size[i]);
      }
    }
    const total = size[root];
    for (const i of seen) {
      if (!off[i]) continue;
      const rest = total - 1 - off[i];
      cut[i] = total - 1 - Math.max(rest, most[i]);
    }
  }
  return cut;
}

/**
 * The open cells whose loss would split the rest, such as the neck of a
 * peninsula, with how many cells each holds on. `least` skips those that cut
 * off fewer. Defaults to 1.
 */
export function chokepoints(
  board: FloodBoard,
  open: (cell: number) => boolean = () => true,
  { least = 1, dirs }: { least?: number; dirs?: readonly Dir[] } = {},
): Chokepoint[] {
  const cut = cutsIn(linked(board, dirs), open);
  const out: Chokepoint[] = [];
  cut.forEach((c, cell) => {
    if (c >= Math.max(1, least)) out.push({ cell, cut: c });
  });
  return out;
}

// Symmetry

/**
 * How one side of a board repeats the other. `half-turn` spins it about the
 * middle, `up-down` reflects the bottom onto the top, and `left-right`
 * reflects the left onto the right.
 */
export type SymmetryKind = 'half-turn' | 'up-down' | 'left-right';

export interface Symmetry {
  /** The cell that matches `cell` on the other side. A cell on the axis matches itself, and -1 means none. */
  twin(cell: number): number;
  /** One cell of every pair: those in the bottom half, or the left half for `left-right`. */
  readonly half: readonly number[];
  /** Cells that match themselves, such as the middle of a 7 by 7 board. */
  readonly axis: readonly number[];
  /** These cells and their twins, each once. */
  both(cells: readonly number[]): number[];
  /** A copy of per-cell values with `half` repeated on the other side. */
  copy<T>(values: readonly T[]): T[];
}

function symmetryOf(g: Ground, kind: SymmetryKind): Symmetry {
  // Doubled, so that every middle is a whole number.
  const X = g.cells.map((i) => (g.hex ? 2 * g.col[i] + g.row[i] : 2 * g.col[i]));
  let [l, r, t, b] = [Infinity, -Infinity, Infinity, -Infinity];
  for (const i of g.cells) {
    l = Math.min(l, X[i]);
    r = Math.max(r, X[i]);
    t = Math.min(t, g.row[i]);
    b = Math.max(b, g.row[i]);
  }
  const pairs = (mid: number) =>
    g.cells.map((i) => {
      const row = kind === 'left-right' ? g.row[i] : t + b - g.row[i];
      const x = kind === 'up-down' ? X[i] : mid - X[i];
      const col = g.hex ? (x - row) / 2 : x / 2;
      return Number.isInteger(col) ? g.at(row, col) : -1;
    });
  let twin = pairs(l + r);
  if (g.hex && kind !== 'up-down') {
    // Staggered rows may pair best about an axis a quarter cell off the middle.
    const paired = (list: number[]) => list.filter((j) => j >= 0).length;
    let most = paired(twin);
    for (const mid of [l + r - 1, l + r + 1]) {
      if (most === g.size) break;
      const other = pairs(mid);
      const n = paired(other);
      if (n > most) [twin, most] = [other, n];
    }
  }
  const first = (i: number) => {
    const j = twin[i];
    if (j < 0 || j === i) return false;
    if (kind === 'left-right') return X[i] < X[j];
    return g.row[i] !== g.row[j] ? g.row[i] > g.row[j] : X[i] < X[j];
  };
  const half = g.cells.filter(first);
  return {
    twin: (i) => twin[i] ?? -1,
    half,
    axis: g.cells.filter((i) => twin[i] === i),
    both(cells) {
      const seen = new Uint8Array(g.size);
      const out: number[] = [];
      for (const i of cells)
        for (const j of [i, twin[i]])
          if (j >= 0 && !seen[j]) {
            seen[j] = 1;
            out.push(j);
          }
      return out;
    },
    copy(values) {
      const out = values.slice();
      for (const i of half) out[twin[i]] = values[i];
      return out;
    },
  };
}

/**
 * Pairs every cell of a `grid` or `hexGrid` with its match on the other side,
 * for boards that treat both players alike. Defaults to `half-turn`.
 */
export function symmetry(board: TerrainBoard, kind: SymmetryKind = 'half-turn'): Symmetry {
  return symmetryOf(groundOf(board), kind);
}

// Patches

export interface PatchOptions {
  /** Whether the patch may grow onto a cell. */
  fits?(cell: number): boolean;
  /** Pulls growth toward cells with higher values. About 1 is a firm pull. */
  toward?(cell: number): number;
  /** How ragged the edge is, from 0 to 1. Defaults to 0.5. */
  rough?: number;
  /** Grows a squared-off plot, as for a field, instead of a rounded patch. */
  square?: boolean;
}

const farIn = (g: Ground, a: number, b: number) => {
  const dx = g.x[a] - g.x[b];
  const dy = g.y[a] - g.y[b];
  return Math.sqrt(dx * dx + dy * dy);
};

function plotIn(
  random: Random,
  g: Ground,
  from: number,
  size: number,
  fits: (i: number) => boolean,
): number[] | null {
  if (g.hex || size < 4) return null;
  const shapes: [number, number][] = [];
  for (let w = 2; w <= size / 2; w++) {
    const h = Math.round(size / w);
    if (h >= 2 && w <= 2 * h && h <= 2 * w && w * h >= size) shapes.push([w, h]);
  }
  shapes.sort((p, q) => p[0] * p[1] - q[0] * q[1]);
  for (const [w, h] of random.shuffle(shapes.slice(0, 4))) {
    const spots: [number, number][] = [];
    for (let a = 0; a < h; a++) for (let c = 0; c < w; c++) spots.push([a, c]);
    for (const [a, c] of random.shuffle(spots).slice(0, 6)) {
      const r0 = g.row[from] - a;
      const c0 = g.col[from] - c;
      const out: number[] = [];
      for (let r = 0; r < h; r++)
        for (let k = 0; k < w; k++) {
          const i = g.at(r0 + r, c0 + k);
          if (i >= 0 && (i === from || fits(i))) out.push(i);
        }
      if (out.length < w * h) continue;
      // Trims corners to reach the size.
      const corners = random.shuffle([out[0], out[w - 1], out[w * h - w], out[w * h - 1]]);
      const drop = corners.filter((i) => i !== from).slice(0, w * h - size);
      if (drop.length < w * h - size) continue;
      return out.filter((i) => !drop.includes(i));
    }
  }
  return null;
}

function patchIn(
  random: Random,
  g: Ground,
  from: readonly number[],
  size: number,
  o: PatchOptions,
): number[] {
  const fits = o.fits ?? (() => true);
  const rough = 0.4 + 2.4 * unit(o.rough, 0.5);
  const out = from.slice();
  const inside = new Uint8Array(g.size);
  const touch = new Uint8Array(g.size);
  const noise = new Float64Array(g.size).fill(-1);
  const edge: number[] = [];
  const add = (i: number) => {
    inside[i] = 1;
    for (const j of g.near[i]) {
      if (inside[j]) continue;
      if (!touch[j]++) {
        if (fits(j)) {
          noise[j] = random.next() * rough + (o.toward ? o.toward(j) : 0);
          edge.push(j);
        }
      }
    }
  };
  for (const i of out) inside[i] = 1;
  for (const i of out) add(i);
  const firm = g.hex ? 0.6 : 0.9;
  while (out.length < size && edge.length) {
    let pick = 0;
    let top = -Infinity;
    for (let k = 0; k < edge.length; k++) {
      const j = edge[k];
      const s = touch[j] * firm - farIn(g, from[0], j) * 0.8 + noise[j];
      if (s > top) [pick, top] = [k, s];
    }
    const j = edge[pick];
    edge[pick] = edge[edge.length - 1];
    edge.pop();
    out.push(j);
    add(j);
  }
  return out;
}

/**
 * Grows a rounded patch of `size` joined cells from one cell or several, for
 * a lake, a wood, or a reef. Returns fewer cells when it runs out of room.
 */
export function growPatch(
  random: Random,
  board: TerrainBoard,
  from: number | readonly number[],
  size: number,
  o: PatchOptions = {},
): number[] {
  const g = groundOf(board);
  const start = typeof from === 'number' ? [from] : from;
  if (!start.length) return [];
  if (o.square && start.length === 1) {
    const plot = plotIn(random, g, start[0], size, o.fits ?? (() => true));
    if (plot) return plot;
  }
  return patchIn(random, g, start, size, o);
}

// Ridges

export interface RidgeOptions {
  /** Cells in the line, gaps included. Defaults to 4. */
  length?: CellCount;
  /** Accepts a shorter line down to this many cells. By default only the full length will do. */
  least?: number;
  /** The cell or cells where it may start. Defaults to any. */
  from?: number | readonly number[];
  /** Which way it runs. By default it sets off any way and may turn. */
  lay?: LayWay;
  /** How much it bends, from 0 for a straight line to 1. Defaults to 0.3. */
  wander?: number;
  /** One-cell openings along it. Defaults to 0. */
  gaps?: number;
  /** Whether the line may cover a cell. */
  fits?(cell: number): boolean;
}

export interface Ridge {
  /** The cells it covers, in order along the line. */
  cells: number[];
  /** The openings left in it. */
  gaps: number[];
}

/** Indexes along a line of `n` cells for `k` openings, spread out and off the ends. */
function openings(random: Random, n: number, k: number, good?: (at: number) => boolean): number[] {
  const count = Math.max(0, Math.min(k, Math.floor((n - 1) / 2)));
  const out: number[] = [];
  const span = (n - 2) / Math.max(1, count);
  for (let s = 0; s < count; s++) {
    const lo = Math.max(1, Math.floor(1 + s * span), out.length ? out[out.length - 1] + 2 : 1);
    const hi = Math.min(
      n - 2 - 2 * (count - 1 - s),
      Math.max(lo, Math.ceil(1 + (s + 1) * span) - 1),
    );
    const all: number[] = [];
    for (let i = lo; i <= hi; i++) all.push(i);
    if (!all.length) break;
    const best = good ? all.filter(good) : all;
    out.push(random.pick(best.length ? best : all));
  }
  return out;
}

/** Whether a line turns sharply at its `k`th cell, where a gap may not lead through. */
function bent(g: Ground, line: readonly number[], k: number) {
  const [a, i, b] = [line[k - 1], line[k], line[k + 1]];
  return (g.x[i] - g.x[a]) * (g.x[b] - g.x[i]) + (g.y[i] - g.y[a]) * (g.y[b] - g.y[i]) <= 0.4;
}

function ridgeOf(random: Random, g: Ground, line: number[], gaps: number): Ridge {
  const open = openings(random, line.length, gaps, (k) => !bent(g, line, k));
  return {
    cells: line.filter((_, k) => !open.includes(k)),
    gaps: open.map((k) => line[k]),
  };
}

/** A line one cell wide from `start` that never folds back on itself. */
function lineIn(
  random: Random,
  g: Ground,
  start: number,
  length: number,
  lay: LayWay | undefined,
  wander: number,
  fits: (i: number) => boolean,
  inward = false,
): number[] {
  let ax = 0;
  let ay = 0;
  const sign = (d: number) =>
    inward && Math.abs(d) > 0.01 ? Math.sign(d) : random.next() < 0.5 ? 1 : -1;
  if (lay === 'across') ax = sign(g.w / 2 - g.x[start]);
  else if (lay === 'down') ay = sign(g.h / 2 - g.y[start]);
  else if (inward) {
    for (const j of g.near[start]) {
      ax += g.x[j] - g.x[start];
      ay += g.y[j] - g.y[start];
    }
    const l = Math.sqrt(ax * ax + ay * ay);
    if (l > 0.01) [ax, ay] = [ax / l, ay / l];
    else [ax, ay] = [0, 0];
  }
  const line = [start];
  const on = new Map<number, number>([[start, 0]]);
  let px = 0;
  let py = 0;
  let side = 0;
  while (line.length < length) {
    const i = line[line.length - 1];
    const k = line.length;
    let best = -1;
    let top = -Infinity;
    for (const j of g.near[i]) {
      if (on.has(j) || !fits(j)) continue;
      let clear = true;
      for (const m of g.around[j]) {
        const at = on.get(m);
        if (at !== undefined && at < k - (g.hex ? 1 : 2)) clear = false;
        if (at !== undefined && at < k - 1 && g.near[j].includes(m)) clear = false;
      }
      if (!clear) continue;
      const l = farIn(g, i, j);
      const dx = (g.x[j] - g.x[i]) / l;
      const dy = (g.y[j] - g.y[i]) / l;
      const ahead = dx * ax + dy * ay;
      const same = dx * px + dy * py;
      if ((ax || ay) && ahead < (lay ? -0.1 : -0.6)) continue;
      let s = random.next() * (0.3 + 2.2 * wander);
      if (ax || ay) s += ahead * (lay ? 1.6 - wander : 0.8);
      if (k > 1) s += same * (1.2 - wander);
      // Ridges cross the board more often than they hug its edge.
      if (g.depth[j] === 0 && g.depth[i] === 0) s -= 3;
      else if (g.depth[j] === 0 && inward) s -= 1.5;
      // On a grid a straight ridge never jogs, and jogs don't pile up.
      if (lay && !g.hex && ahead < 0.5) {
        if (wander === 0 || side || k === 1) continue;
      }
      if (s > top) [best, top] = [j, s];
    }
    if (best < 0) break;
    const l = farIn(g, i, best);
    px = (g.x[best] - g.x[i]) / l;
    py = (g.y[best] - g.y[i]) / l;
    side = px * ax + py * ay < 0.5 ? 1 : 0;
    on.set(best, k);
    line.push(best);
  }
  return line;
}

const listOf = (v: number | readonly number[] | undefined, all: readonly number[]) =>
  v === undefined ? all : typeof v === 'number' ? [v] : v;

/**
 * Lays a line one cell wide, for a ridge, a hedge, or a reef, with `gaps`
 * left open along it. Returns null when none fits.
 */
export function makeRidge(random: Random, board: TerrainBoard, o: RidgeOptions = {}): Ridge | null {
  const g = groundOf(board);
  const fits = o.fits ?? (() => true);
  const length = Math.max(1, amount(random, o.length ?? 4));
  const least = Math.min(length, o.least ?? length);
  const wander = unit(o.wander, 0.3);
  const starts = random.shuffle(
    listOf(o.from, g.cells).filter((i) => i >= 0 && i < g.size && fits(i)),
  );
  let best: number[] = [];
  for (const s of starts.slice(0, 24)) {
    const line = lineIn(random, g, s, length, o.lay, wander, fits);
    if (line.length > best.length) best = line;
    if (line.length < length) continue;
    if (!o.gaps || g.hex || line.some((_, k) => k > 0 && k < length - 1 && !bent(g, line, k))) {
      best = line;
      break;
    }
  }
  return best.length >= Math.max(1, least) ? ridgeOf(random, g, best, o.gaps ?? 0) : null;
}

// Barriers

export interface BarrierOptions {
  /** Which way it runs. By default either. */
  lay?: LayWay;
  /** Openings through it. Defaults to 0, a line with no way through. */
  crossings?: number;
  /** How much it bends, from 0 for straight to 1. Defaults to 0.5. */
  wander?: number;
  /** Where it crosses the board, from 0 at the top or left to 1. By default anywhere `margin` allows. */
  at?: number;
  /** Cells kept between it and the edges it runs beside. Defaults to 1. */
  margin?: number;
  /** Whether it may cover a cell. */
  fits?(cell: number): boolean;
}

export interface Barrier {
  /** Every cell from one edge to the opposite one, crossings included. */
  line: number[];
  /** The cells it blocks. */
  cells: number[];
  /** The openings through it, spread along the line. */
  crossings: number[];
  /** The side each cell is on: 0 above or left of the line, 1 below or right, -1 on the line. */
  side: number[];
}

function barrierLine(random: Random, g: Ground, o: BarrierOptions, lay: LayWay): number[] | null {
  const along = lay === 'across' ? g.x : g.y;
  const across = lay === 'across' ? g.y : g.x;
  const len = lay === 'across' ? g.w : g.h;
  const wide = lay === 'across' ? g.h : g.w;
  const wander = unit(o.wander, 0.5);
  const margin = Math.max(0, Math.min(o.margin ?? 1, Math.floor(wide / 2)));
  const lo = margin;
  const hi = wide - margin;
  const fits = (i: number) => !o.fits || o.fits(i);
  const clamp = (v: number) => Math.max(lo, Math.min(hi, v));
  const swing = wander * Math.min(3.5, Math.max(1.5, (hi - lo) / 2));
  // A hexagon narrows toward its corners, so lines there keep nearer the middle.
  const inset = g.hex ? (hi - lo) / 4 : 0;
  const base =
    o.at !== undefined
      ? clamp(unit(o.at, 0.5) * wide)
      : lo + inset + random.next() * (hi - lo - 2 * inset);
  const wave = sway(random, Math.max(1, Math.round(len / 4)));
  const aim = (i: number) => clamp(base + swing * wave(len ? along[i] / len : 0));

  // Ends are the cells with nothing beyond them, near either extreme.
  const ends = (dir: number) => {
    const edge = g.cells.filter(
      (i) => fits(i) && !g.near[i].some((j) => (along[j] - along[i]) * dir > 0.1),
    );
    const reach = (i: number) => (dir < 0 ? along[i] : len - along[i]);
    const outer = edge.filter((i) => reach(i) <= (g.hex ? len * 0.3 : 0));
    const inner = outer.filter((i) => across[i] >= lo - 0.01 && across[i] <= hi + 0.01);
    return inner.length ? inner : outer;
  };
  const starts = ends(-1);
  const goals = new Uint8Array(g.size);
  for (const i of ends(1)) goals[i] = 1;
  if (!starts.length) return null;

  const noise = g.cells.map(() => random.next() * wander * 1.5);
  const price = (i: number) => {
    const off = Math.abs(across[i] - aim(i));
    const rim = g.hex && margin > 0 && g.depth[i] === 0 ? 6 : 0;
    const out = rim + (across[i] < lo - 0.01 || across[i] > hi + 0.01 ? 20 : 0);
    return 1 + noise[i] + off * 1.6 + out;
  };

  // States keep a grid line from folding: 0 free, 1 and 2 moving sideways,
  // 3 one step on from a sideways move.
  const S = 4;
  const far = new Float64Array(g.size * S).fill(Infinity);
  const back = new Int32Array(g.size * S).fill(-1);
  const heap: [number, number][] = [];
  const push = (d: number, s: number) => {
    let k = heap.length;
    heap.push([d, s]);
    while (k > 0) {
      const up = (k - 1) >> 1;
      if (heap[up][0] <= d) break;
      heap[k] = heap[up];
      k = up;
    }
    heap[k] = [d, s];
  };
  const pop = () => {
    const top = heap[0];
    const last = heap.pop()!;
    if (heap.length) {
      let k = 0;
      for (;;) {
        let c = 2 * k + 1;
        if (c >= heap.length) break;
        if (c + 1 < heap.length && heap[c + 1][0] < heap[c][0]) c++;
        if (heap[c][0] >= last[0]) break;
        heap[k] = heap[c];
        k = c;
      }
      heap[k] = last;
    }
    return top;
  };
  for (const i of starts) {
    // Leaves the first edge head on.
    const s = i * S + 3;
    far[s] = price(i) * 2;
    push(far[s], s);
  }
  let end = -1;
  while (heap.length) {
    const [d, s] = pop();
    if (d > far[s]) continue;
    const i = s >> 2;
    const m = s & 3;
    if (goals[i] && along[i] > 0) {
      end = s;
      break;
    }
    for (const j of g.near[i]) {
      if (!fits(j)) continue;
      const da = along[j] - along[i];
      const dc = across[j] - across[i];
      if (da < -0.1) continue;
      let to = 0;
      let c = price(j);
      if (da < 0.1) {
        to = dc > 0 ? 1 : 2;
        if (m === 3 || (m && m !== to) || (wander === 0 && !g.hex)) continue;
        c += 0.2;
      } else if (m === 1 || m === 2) to = 3;
      const t = j * S + to;
      if (d + c < far[t]) {
        far[t] = d + c;
        back[t] = s;
        push(d + c, t);
      }
    }
  }
  if (end < 0) return null;
  const line: number[] = [];
  for (let s = end; s >= 0; s = back[s]) line.push(s >> 2);
  return line.reverse();
}

function sidesOf(g: Ground, line: readonly number[], lay: LayWay): number[] {
  const across = lay === 'across' ? g.y : g.x;
  const along = lay === 'across' ? g.x : g.y;
  const side: number[] = new Array(g.size).fill(-2);
  for (const i of line) side[i] = -1;
  // Each area the line shuts off lies wholly on one side.
  const areas: { cells: number[]; lean: number }[] = [];
  for (const i of line)
    for (const j of g.near[i]) {
      if (side[j] !== -2) continue;
      const cells = [j, ...flood(g, j, (k) => side[k] === -2)];
      for (const k of cells) side[k] = -3;
      let lean = 0;
      for (const k of line)
        for (const m of g.near[k]) if (side[m] === -3) lean += across[m] - across[k];
      for (const k of cells) side[k] = -4;
      areas.push({ cells, lean });
    }
  areas.sort((p, q) => q.cells.length - p.cells.length);
  areas.forEach((a, n) => {
    let s = a.lean > 0 ? 1 : 0;
    // The two largest areas face each other.
    if (n === 1) s = 1 - side[areas[0].cells[0]];
    for (const k of a.cells) side[k] = s;
  });
  for (const i of g.cells) {
    if (side[i] !== -2) continue;
    let near = line[0];
    for (const j of line)
      if (Math.abs(along[j] - along[i]) < Math.abs(along[near] - along[i])) near = j;
    side[i] = across[i] > across[near] ? 1 : 0;
  }
  return side;
}

/**
 * Draws a line from one edge of a board to the opposite one, for a river, a
 * wall, or a mountain range, with `crossings` spread along it. Returns null
 * only when `fits` leaves no way across. For a stream that follows heights
 * use `makeStream`.
 */
export function makeBarrier(
  random: Random,
  board: TerrainBoard,
  o: BarrierOptions = {},
): Barrier | null {
  const g = groundOf(board);
  if (!g.size) return null;
  const lay = o.lay ?? (random.next() < 0.5 ? 'across' : 'down');
  const line = barrierLine(random, g, o, lay);
  if (!line) return null;
  const side = sidesOf(g, line, lay);
  const through = (k: number) => {
    let seen = 0;
    for (const j of g.near[line[k]]) if (side[j] >= 0) seen |= 1 << side[j];
    return seen === 3;
  };
  const open = openings(random, line.length, o.crossings ?? 0, through);
  return {
    line,
    cells: line.filter((_, k) => !open.includes(k)),
    crossings: open.map((k) => line[k]),
    side,
  };
}

// Landforms laid together

/** One kind of feature for `makeLandforms`. */
export interface Landform<K> {
  /** What its cells hold, such as `'rock'`. */
  kind: K;
  /** A rounded `patch`, a `ridge` one cell wide, or a squared `plot`. Defaults to `patch`. */
  shape?: 'patch' | 'ridge' | 'plot';
  /** Cells in each, gaps of a ridge included. Defaults to 3. */
  size?: CellCount;
  /** How many to lay. Defaults to 1. */
  count?: CellCount;
  /** Lays as many as it takes to cover exactly this many cells, in place of `count`. */
  cover?: number;
  /** Openings along each ridge. Defaults to 0. */
  gaps?: number;
  /** Which way ridges run. */
  lay?: LayWay;
  /** How much ridges bend, from 0 to 1. Defaults to 0.3. */
  wander?: number;
  /** Chance that each starts on the edge of the board and reaches in. By default it starts anywhere. */
  edge?: number;
  /** Cells where each may start. A ridge that starts on an edge heads inward. */
  from?: readonly number[];
  /** Whether it may cover a cell. */
  fits?(cell: number): boolean;
  /** Pieces can cross it, as with woods or rough ground. */
  passable?: boolean;
  /** May be left out when there is no room. */
  optional?: boolean;
  /**
   * With `symmetry`, lays one feature astride the middle that holds its own
   * twin. Its `size` counts both halves. On a `grid` with even sides a
   * `half-turn` needs at least 4 cells for this, while a reflection takes 2.
   */
  middle?: boolean;
}

export interface LandformOptions<K> {
  /** What to lay, in order. Put the largest first. */
  forms: readonly Landform<K>[];
  /** What every other cell holds. */
  ground: K;
  /** Lays each form in one half and repeats it in the other. `count` and `cover` are per half. */
  symmetry?: SymmetryKind;
  /** Whether any form may cover a cell. Other cells stay open, as for homes. */
  fits?(cell: number): boolean;
  /** Cells already blocked, such as a barrier's. Forms keep clear of them. */
  taken?: readonly number[];
  /** Open cells kept between two forms. Defaults to 1. */
  gap?: number;
  /** Cells kept between forms and the edge of the board. Defaults to 0. */
  inset?: number;
  /** Keeps all open ground in one piece. Defaults to true. */
  joined?: boolean;
  /** Fewest open neighbors every open cell keeps. 2 rules out dead ends. Defaults to 0. */
  room?: number;
  /** Which neighbors join open ground on a `grid`, such as `ALL_DIRS`. */
  dirs?: readonly Dir[];
}

export interface PlacedLandform<K> {
  kind: K;
  /** Its cells, twins included. */
  cells: number[];
  /** Openings in a ridge. */
  gaps: number[];
}

export interface Landforms<K> {
  /** What every cell holds. */
  tiles: K[];
  /** Each form laid, in order. */
  forms: PlacedLandform<K>[];
}

/**
 * Lays lakes, woods, rocks, and ridges over a `grid` or `hexGrid`, apart from
 * each other and so that all open ground stays joined. Returns null when a
 * form finds no room, so call it from the `make` of `generate`.
 */
export function makeLandforms<K>(
  random: Random,
  board: TerrainBoard,
  o: LandformOptions<K>,
): Landforms<K> | null {
  const g = groundOf(board);
  const walk = o.dirs ? linked(board, o.dirs) : g.near;
  const sym = o.symmetry ? symmetryOf(g, o.symmetry) : null;
  const gap = Math.max(0, o.gap ?? 1);
  const inset = o.inset ?? 0;
  const tiles: K[] = new Array(g.size).fill(o.ground);
  const used = new Uint8Array(g.size);
  const shut = new Uint8Array(g.size);
  const close = new Uint8Array(g.size);
  const inHalf = new Uint8Array(g.size);
  for (const i of sym ? sym.half : g.cells) inHalf[i] = 1;
  const claim = (cells: readonly number[]) => {
    for (const i of cells) {
      used[i] = 1;
      close[i] = 1;
    }
    if (gap > 0 && cells.length)
      for (const i of routes(boardOf(g.around), cells, { most: gap }).reached) close[i] = 1;
  };
  for (const i of o.taken ?? []) shut[i] = 1;
  claim(o.taken ?? []);
  const open = (i: number) => !shut[i];
  const allowed = g.cells.map((i) => g.depth[i] >= inset && (!o.fits || o.fits(i)));
  const placed: PlacedLandform<K>[] = [];

  for (const f of o.forms) {
    const shape = f.shape ?? 'patch';
    const middle = !!sym && !!f.middle;
    const fits = (i: number) =>
      !close[i] &&
      allowed[i] &&
      (middle ? sym!.twin(i) >= 0 && allowed[sym!.twin(i)] : !!inHalf[i]) &&
      (!f.fits || f.fits(i));
    const count = f.cover !== undefined ? Infinity : amount(random, f.count ?? 1);
    let left = f.cover ?? Infinity;
    for (let n = 0; n < count && left > 0; n++) {
      let size = Math.max(1, amount(random, f.size ?? 3));
      if (f.cover !== undefined) {
        size = Math.min(size, left);
        // Leaves no lone cell behind when larger pieces were asked for.
        const least = typeof f.size === 'number' ? f.size : (f.size?.[0] ?? 3);
        if (left - size > 0 && left - size < least && left <= size + 1) size = left;
      }
      const gaps = shape === 'ridge' ? (f.gaps ?? 0) : 0;
      const length = f.cover !== undefined ? size + gaps : size;
      let starts = (f.from ?? g.cells).filter(fits);
      if (middle) {
        // Starts where a cell and its twin touch, or failing that where they come closest.
        const close = starts.filter((i) => farIn(g, i, sym!.twin(i)) <= 3);
        const far = close.map((i) => routes(g, i, { open: fits, most: 3 }).steps[sym!.twin(i)]);
        const least = Math.max(1, Math.min(...far.filter((d) => d >= 0)));
        starts = close.filter((_, k) => far[k] >= 0 && far[k] <= least);
      } else if (f.edge !== undefined) {
        const rim = random.next() < f.edge;
        const some = starts.filter((i) => (g.depth[i] === 0) === rim);
        if (some.length) starts = some;
      }
      let done = false;
      for (const s of random.shuffle(starts).slice(0, 20)) {
        const rim = (f.edge !== undefined || !!f.from) && g.depth[s] === 0;
        let line: number[];
        let made: Ridge;
        const want = middle ? Math.ceil(length / 2) : length;
        if (shape === 'ridge') {
          line = lineIn(random, g, s, want, f.lay, unit(f.wander, 0.3), fits, rim);
          if (line.length < want) continue;
          made = ridgeOf(random, g, line, middle ? Math.ceil(gaps / 2) : gaps);
          if (!g.hex && made.gaps.some((i) => bent(g, line, line.indexOf(i)))) continue;
        } else if (middle && sym!.twin(s) !== s && !g.near[s].includes(sym!.twin(s))) {
          const way = routes(g, s, { open: fits }).path(sym!.twin(s));
          if (!way || !fits(sym!.twin(s))) continue;
          line = way.slice(0, Math.ceil(way.length / 2));
          while (sym!.both(line).length < length) {
            const more = patchIn(random, g, line, line.length + 1, { fits });
            if (more.length === line.length) break;
            line = more;
          }
          if (sym!.both(line).length < length) continue;
          made = { cells: line, gaps: [] };
        } else {
          const plot = shape === 'plot' && !middle ? plotIn(random, g, s, want, fits) : null;
          line = plot ?? patchIn(random, g, [s], want, { fits });
          if (line.length < want) continue;
          if (middle)
            while (sym!.both(line).length < length) {
              const more = patchIn(random, g, line, line.length + 1, { fits });
              if (more.length === line.length) break;
              line = more;
            }
          made = { cells: line, gaps: [] };
        }
        let cells = made.cells;
        let holes = made.gaps;
        let all = line;
        if (sym) {
          if (!middle && gap > 0) {
            // Keeps clear of its own twin.
            const twins = new Set(line.map((i) => sym.twin(i)));
            const around = routes(boardOf(g.around), line, { most: gap }).reached;
            if (around.some((j) => twins.has(j))) continue;
          }
          all = sym.both(line);
          cells = sym.both(made.cells);
          holes = sym.both(made.gaps).filter((i) => !cells.includes(i));
        }
        if (!f.passable) {
          for (const i of cells) shut[i] = 1;
          if ((o.joined ?? true) && !joinedIn(walk, open, o.room ?? 0)) {
            for (const i of cells) shut[i] = 0;
            continue;
          }
        }
        for (const i of cells) tiles[i] = f.kind;
        claim(all);
        placed.push({ kind: f.kind, cells, gaps: holes });
        left -= made.cells.length;
        done = true;
        break;
      }
      if (!done) {
        if (f.optional) break;
        return null;
      }
    }
  }
  return { tiles, forms: placed };
}

// Islands

/**
 * The outline of an island. `round` is compact, `neck` joins two parts by a
 * narrow pass, `cape` sends out a peninsula, and `bay` curves around an inlet.
 */
export type IslandShape = 'round' | 'neck' | 'cape' | 'bay';

export interface IslandOptions {
  /** Exactly how many cells it covers. */
  size: number;
  /** Its outline, or several to choose among. Defaults to any. */
  shape?: IslandShape | readonly IslandShape[];
  /** Cells it must cover, such as a home shore. */
  keep?: readonly number[];
  /** Fewest neighbors every cell has. Defaults to 1, or 2 on a `hexGrid`. */
  fewest?: number;
  /** How ragged the coast is, from 0 to 1. Defaults to 0.5. */
  rough?: number;
}

const ISLANDS: IslandShape[] = ['round', 'neck', 'cape', 'bay'];

/** Cells of water shut in by land. */
function holesIn(g: Ground, land: Uint8Array): number[] {
  const rim = g.cells.filter((i) => g.depth[i] === 0 && !land[i]);
  const sea = new Uint8Array(g.size);
  for (const i of rim) sea[i] = 1;
  for (const i of flood(g, rim, (j) => !land[j])) sea[i] = 1;
  return g.cells.filter((i) => !land[i] && !sea[i]);
}

function islandIn(
  random: Random,
  board: TerrainBoard,
  g: Ground,
  shape: IslandShape,
  size: number,
  keep: readonly number[],
  fewest: number,
  rough: number,
): number[] | null {
  const R = Math.max(1, Math.sqrt(size / 3));
  // A heading for the long axis of the island.
  const ways: [number, number][] = [
    [1, 0],
    [0, 1],
    [0.8, 0.6],
    [0.8, -0.6],
    [0.6, 0.8],
    [0.6, -0.8],
  ];
  let [ux, uy] = random.pick(ways);
  if (random.next() < 0.5) [ux, uy] = [-ux, -uy];
  let behind: (i: number) => boolean = () => false;
  let cx = g.w / 2;
  let cy = g.h / 2;
  if (keep.length) {
    let kx = 0;
    let ky = 0;
    for (const i of keep) {
      kx += g.x[i] / keep.length;
      ky += g.y[i] / keep.length;
    }
    const l = Math.sqrt((cx - kx) * (cx - kx) + (cy - ky) * (cy - ky));
    if (l > 0.5) {
      // Grows inland from the kept shore.
      const lean = (random.next() - 0.5) * 0.8;
      const [dx, dy] = [(cx - kx) / l, (cy - ky) / l];
      const m = Math.sqrt(1 + lean * lean);
      [ux, uy] = [(dx - dy * lean) / m, (dy + dx * lean) / m];
      const inland = shape === 'neck' ? 1.5 : shape === 'cape' ? 1.2 : 0.8;
      [cx, cy] = [kx + ux * R * inland, ky + uy * R * inland];
      behind = (i) => (g.x[i] - kx) * dx + (g.y[i] - ky) * dy < -0.3;
    }
  }
  const noise = noiseField(random, board, { scale: Math.max(2, R), layers: 1 });
  const flip = random.next() < 0.5 ? 1 : -1;
  const disc = (u: number, v: number, a: number, b: number, r: number) =>
    1 - Math.sqrt((u - a) * (u - a) + (v - b) * (v - b)) / r;
  const height = g.cells.map((i) => {
    const dx = g.x[i] - cx;
    const dy = g.y[i] - cy;
    const u = (dx * ux + dy * uy) / R;
    const v = ((dy * ux - dx * uy) / R) * flip;
    let h: number;
    if (shape === 'neck') {
      const body = Math.max(disc(u, v, -0.85, 0, 0.85), disc(u, v, 0.85, 0.1, 0.8));
      const pass = Math.abs(u) < 0.9 ? 0.5 - Math.abs(v - 0.05) * 3 : -1;
      h = Math.max(body, pass);
    } else if (shape === 'cape') {
      const body = disc(u, v, -0.5, 0, 0.9);
      const t = Math.max(-0.3, Math.min(1.5, u));
      const off = v - 0.3 * t * t;
      const arm = 0.9 - Math.sqrt((u - t) * (u - t) + off * off) * 3 - 0.15 * t;
      h = Math.max(body, arm);
    } else if (shape === 'bay') {
      h = Math.min(disc(u, v * 0.85, 0, 0, 1.25), -disc(u, v, 0.6, 0.1, 0.7));
    } else h = disc(u, v * 1.15, 0, 0, 1.1);
    return h + (noise[i] - 0.5) * rough * 1.2 - (behind(i) ? 10 : 0);
  });

  const land = new Uint8Array(g.size);
  const out: number[] = [];
  const add = (i: number) => {
    land[i] = 1;
    out.push(i);
  };
  const touch = (i: number) => {
    let k = 0;
    for (const j of g.near[i]) k += land[j];
    return k;
  };
  if (keep.length) {
    add(keep[0]);
    // Joins kept cells that lie apart.
    for (const k of keep) {
      if (land[k]) continue;
      const way = routes(g, out).path(k);
      if (!way) return null;
      for (const i of way) if (!land[i]) add(i);
    }
  } else {
    let top = 0;
    for (const i of g.cells) if (height[i] > height[top]) top = i;
    add(top);
  }
  if (out.length > size) return null;
  const firm = g.hex ? 0.12 : 0.2;
  while (out.length < size) {
    let best = -1;
    let top = -Infinity;
    for (const i of out)
      for (const j of g.near[i]) {
        if (land[j]) continue;
        const s = height[j] + firm * touch(j);
        if (s > top) [best, top] = [j, s];
      }
    if (best < 0) return null;
    add(best);
  }

  // Moves stray cells to mend lone tips and fill holes.
  const fixed = new Uint8Array(g.size);
  for (const i of keep) fixed[i] = 1;
  const isLand = (i: number) => !!land[i];
  const drop = (i: number) => {
    land[i] = 0;
    out.splice(out.indexOf(i), 1);
  };
  const spare = (not: number) => {
    const cut = cutsIn(g.near, isLand);
    let pick = -1;
    let low = Infinity;
    for (const i of out) {
      if (fixed[i] || cut[i] || i === not || g.near[i].includes(not)) continue;
      if (g.near[i].some((j) => land[j] && touch(j) <= fewest)) continue;
      const s = height[i] + firm * touch(i);
      if (s < low) [pick, low] = [i, s];
    }
    return pick;
  };
  for (let pass = 0; pass < size; pass++) {
    const hole = holesIn(g, land)[0];
    if (hole !== undefined) {
      const i = spare(hole);
      if (i < 0) return null;
      drop(i);
      add(hole);
      continue;
    }
    const tip = out.find((i) => touch(i) < fewest);
    if (tip === undefined) return out.slice().sort((a, b) => a - b);
    const cut = cutsIn(g.near, isLand);
    if (!fixed[tip] && !cut[tip]) {
      drop(tip);
      let best = -1;
      let top = -Infinity;
      for (const i of g.cells) {
        if (land[i] || i === tip || touch(i) < fewest) continue;
        const s = height[i] + firm * touch(i);
        if (s > top) [best, top] = [i, s];
      }
      if (best < 0) return null;
      add(best);
    } else {
      const beside = g.near[tip].filter((j) => !land[j]).sort((a, b) => touch(b) - touch(a))[0];
      if (beside === undefined) return null;
      const i = spare(beside);
      if (i < 0 || g.near[i].includes(tip)) return null;
      drop(i);
      add(beside);
    }
  }
  return null;
}

/**
 * Makes one island of exactly `size` joined cells inside a larger `grid` or
 * `hexGrid`, with no lakes. Returns its cells in order, or null when none
 * fits. Give it a board about twice the island's size. `hexGrid(cells.map((i) => [h.row(i), h.col(i)]))`
 * turns the cells into a board of their own.
 */
export function makeIsland(random: Random, board: TerrainBoard, o: IslandOptions): number[] | null {
  const g = groundOf(board);
  const size = Math.round(o.size);
  if (size < 1 || size > g.size) return null;
  const offered = (typeof o.shape === 'string' ? [o.shape] : (o.shape ?? [])).filter((s) =>
    ISLANDS.includes(s),
  );
  const shape = random.pick(offered.length ? offered : ISLANDS);
  const fewest = Math.min(o.fewest ?? (g.hex ? 2 : 1), size - 1);
  const keep = (o.keep ?? []).filter((i) => i >= 0 && i < g.size);
  const rough = unit(o.rough, 0.5);
  const want = shape === 'neck' ? Math.max(2, Math.floor(size / 5)) : shape === 'cape' ? 2 : 0;
  return generate<number[] | null>(random, {
    tries: want ? 8 : 6,
    make: (r) => islandIn(r, board, g, shape, size, keep, fewest, rough),
    score: want
      ? (cells) => {
          const land = new Uint8Array(g.size);
          for (const i of cells!) land[i] = 1;
          let most = 0;
          for (const c of cutsIn(g.near, (i) => !!land[i])) most = Math.max(most, c);
          return Math.min(most, want);
        }
      : undefined,
    enough: want,
    fallback: null,
  });
}

// Kinds and links

export interface SpreadOptions {
  /** How much each kind gathers into patches, from 0 to 1. Defaults to 0.5. */
  clump?: number;
  /** The cells to deal over. Defaults to all. */
  cells?: readonly number[];
}

/**
 * Deals kinds over a board in exact numbers: `counts[k]` cells get kind `k`.
 * Returns the kind of every cell, or -1 where none was dealt. Works on any
 * board `flood` takes, including a graph of regions.
 */
export function spreadKinds(
  random: Random,
  board: FloodBoard,
  counts: readonly number[],
  { clump = 0.5, cells }: SpreadOptions = {},
): number[] {
  const list = cells ?? Array.from({ length: board.size }, (_, i) => i);
  const kinds = random.shuffle(counts.flatMap((c, k) => Array<number>(c).fill(k)));
  const out: number[] = new Array(board.size).fill(-1);
  const slot = new Int32Array(board.size).fill(-1);
  const n = Math.min(kinds.length, list.length);
  for (let k = 0; k < n; k++) slot[list[k]] = k;
  const near = list.slice(0, n).map((i) =>
    board
      .neighbors(i)
      .map((j) => slot[j])
      .filter((j) => j >= 0),
  );
  const alike = (i: number, k: number) => {
    let c = 0;
    for (const j of near[i]) if (kinds[j] === k) c++;
    return c;
  };
  for (let t = 0; t < n * 12; t++) {
    if (random.next() >= clump) continue;
    const a = random.int(0, n - 1);
    const b = random.int(0, n - 1);
    if (kinds[a] === kinds[b]) continue;
    const gain = alike(a, kinds[b]) + alike(b, kinds[a]) - alike(a, kinds[a]) - alike(b, kinds[b]);
    if (gain > 0) [kinds[a], kinds[b]] = [kinds[b], kinds[a]];
  }
  for (let k = 0; k < n; k++) out[list[k]] = kinds[k];
  return out;
}

export interface LinkOptions {
  /** Extra links beyond those needed to join every cell, each making a loop. Defaults to 1. */
  loops?: number;
  /** Most links at one cell. Defaults to no limit. */
  most?: number;
}

/**
 * Joins neighboring cells with links, as paths between the places of a park
 * or roads between towns. Every cell can be reached. Returns null when the
 * cells don't join up within the limits.
 */
export function linkCells(
  random: Random,
  board: FloodBoard,
  cells: readonly number[],
  { loops = 1, most = Infinity }: LinkOptions = {},
): [number, number][] | null {
  if (!cells.length) return [];
  const inside = new Uint8Array(board.size);
  for (const i of cells) inside[i] = 1;
  const all: [number, number][] = [];
  for (const i of cells)
    for (const j of board.neighbors(i))
      if (inside[j] && (j > i || !board.neighbors(j).includes(i))) all.push([i, j]);
  for (let t = 0; t < 8; t++) {
    const root = new Int32Array(board.size).map((_, i) => i);
    const find = (i: number) => {
      while (root[i] !== i) i = root[i] = root[root[i]];
      return i;
    };
    const deg = new Int32Array(board.size);
    const out: [number, number][] = [];
    const rest: [number, number][] = [];
    const take = (l: [number, number]) => {
      deg[l[0]]++;
      deg[l[1]]++;
      out.push(l);
    };
    const roomy = (l: [number, number]) => deg[l[0]] < most && deg[l[1]] < most;
    for (const l of random.shuffle(all)) {
      const [a, b] = [find(l[0]), find(l[1])];
      if (a === b) rest.push(l);
      else if (roomy(l)) {
        root[a] = b;
        take(l);
      }
    }
    if (out.length < cells.length - 1) continue;
    let extra = loops;
    for (const l of rest) {
      if (extra <= 0) break;
      if (roomy(l)) {
        take(l);
        extra--;
      }
    }
    return out;
  }
  return null;
}
