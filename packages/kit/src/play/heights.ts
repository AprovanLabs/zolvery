// Whole-number heights for a board: hills, slopes, and land that drains.
import type { Random } from '../api';
import { scatter } from './generate';
import { type Ground, groundOf, unit } from './ground';
import { noiseField, type TerrainBoard } from './terrain';

export interface HeightOptions {
  /** The lowest height. Defaults to 1. */
  low?: number;
  /** The highest height. Defaults to 5. */
  high?: number;
  /** `hills` rise to peaks. `slope` falls one way across the board. Defaults to `hills`. */
  shape?: 'hills' | 'slope';
  /** How many hills. Defaults to 1. */
  peaks?: number;
  /** The way a slope falls. Defaults to `down`. */
  toward?: 'down' | 'up' | 'left' | 'right';
  /** How ragged the slopes are, from 0 to 1. Defaults to 0.3. */
  rough?: number;
  /** Gives every height the same number of cells. On for hills, off for a slope. */
  even?: boolean;
  /** Largest step between neighbors. Higher ground is cut down to keep within it. */
  cliff?: number;
  /** Fills hollows so that water anywhere runs downhill to the low edge. */
  drains?: boolean;
}

/** How far down a slope each cell lies, from 0 to 1. */
function fallOf(g: Ground, toward: string) {
  const flat = toward === 'left' || toward === 'right';
  const span = (flat ? g.w : g.h) || 1;
  return g.cells.map((i) => {
    const t = (flat ? g.x[i] : g.y[i]) / span;
    return toward === 'up' || toward === 'left' ? 1 - t : t;
  });
}

function steepIn(g: Ground, h: ArrayLike<number>) {
  let most = 0;
  for (const i of g.cells)
    for (const j of g.near[i]) if (j > i) most = Math.max(most, Math.abs(h[i] - h[j]));
  return most;
}

/** The largest step in height between two neighbors. */
export function steepest(board: TerrainBoard, heights: ArrayLike<number>): number {
  return steepIn(groundOf(board), heights);
}

/** Trades heights between neighbors wherever that eases the slopes around them. */
function soften(g: Ground, h: number[]) {
  const strain = (i: number) => {
    let s = 0;
    for (const j of g.near[i]) s += (h[i] - h[j]) * (h[i] - h[j]);
    return s;
  };
  for (let pass = 0, moved = true; moved && pass < 20; pass++) {
    moved = false;
    for (const i of g.cells)
      for (const j of g.near[i]) {
        if (j < i || h[i] === h[j]) continue;
        const was = strain(i) + strain(j);
        [h[i], h[j]] = [h[j], h[i]];
        if (strain(i) + strain(j) < was) moved = true;
        else [h[i], h[j]] = [h[j], h[i]];
      }
  }
}

function drainIn(g: Ground, heights: ArrayLike<number>, outlets: readonly number[]): number[] {
  const h = g.cells.map((i) => heights[i]);
  const done = new Uint8Array(g.size);
  // Cells waiting, grouped by height from the lowest.
  const waiting = new Map<number, number[]>();
  const reach = (i: number, at: number) => {
    done[i] = 1;
    h[i] = at;
    const list = waiting.get(at);
    if (list) list.push(i);
    else waiting.set(at, [i]);
  };
  for (const i of outlets) if (!done[i]) reach(i, h[i]);
  const levels = [...new Set(h)].sort((a, b) => a - b);
  for (const at of levels) {
    const list = waiting.get(at);
    if (!list) continue;
    for (let k = 0; k < list.length; k++)
      for (const j of g.near[list[k]]) if (!done[j]) reach(j, Math.max(at, h[j]));
  }
  return h;
}

/**
 * A copy of `heights` with every hollow filled in, so that water on any cell
 * can run to one of `outlets` without climbing. By default water leaves at
 * the bottom edge.
 */
export function drainHeights(
  board: TerrainBoard,
  heights: ArrayLike<number>,
  outlets?: readonly number[],
): number[] {
  const g = groundOf(board);
  return drainIn(g, heights, outlets ?? g.cells.filter((i) => g.y[i] === g.h));
}

/**
 * One whole-number height per cell of a `grid` or `hexGrid`, in smooth hills
 * or a slope. Pass the result as `height` to `makeStream` or `downhill`.
 */
export function heightMap(random: Random, board: TerrainBoard, o: HeightOptions = {}): number[] {
  const g = groundOf(board);
  if (!g.size) return [];
  const low = Math.round(o.low ?? 1);
  const levels = Math.max(1, Math.round(o.high ?? 5) - low + 1);
  const slope = o.shape === 'slope';
  const rough = unit(o.rough, 0.3);
  const span = Math.max(1, g.w, g.h) + 1;
  const noise = noiseField(random, board, { scale: Math.max(2, span / 3), layers: 2 });
  const fall = fallOf(g, o.toward ?? 'down');
  let field: number[];
  if (slope) {
    const flat = o.toward === 'left' || o.toward === 'right';
    const lean = (random.next() - 0.5) * 0.4;
    const wide = (flat ? g.h : g.w) || 1;
    field = g.cells.map((i) => {
      const side = (flat ? g.y[i] : g.x[i]) / wide - 0.5;
      return 1 - fall[i] + lean * side + (noise[i] - 0.5) * rough * 1.6;
    });
  } else {
    const tops = scatter(random, Math.max(1, Math.round(o.peaks ?? 1)), {
      from: g.cells,
      gap: Math.max(1, Math.floor(span / 2)),
      apart: board.distance,
    });
    const hills = tops.map((i, k) => ({
      x: g.x[i] + random.next() - 0.5,
      y: g.y[i] + random.next() - 0.5,
      // Later hills stay a little lower, so one summit leads.
      lift: k ? 0.8 + random.next() * 0.15 : 1,
      stretch: 0.8 + random.next() * 0.5,
    }));
    const tx = random.next() * 2 - 1;
    const ty = random.next() * 2 - 1;
    field = g.cells.map((i) => {
      let top = -Infinity;
      for (const m of hills) {
        const dx = (g.x[i] - m.x) / m.stretch;
        const dy = (g.y[i] - m.y) * m.stretch;
        top = Math.max(top, m.lift - Math.sqrt(dx * dx + dy * dy) / span);
      }
      const tilt = tx * (g.x[i] / (g.w + 1) - 0.5) + ty * (g.y[i] / (g.h + 1) - 0.5);
      return top + 0.25 * tilt + (noise[i] - 0.5) * rough;
    });
  }
  const out: number[] = new Array(g.size).fill(low);
  if (o.even ?? !slope) {
    const order = g.cells.slice().sort((a, b) => field[a] - field[b] || a - b);
    order.forEach((i, k) => {
      out[i] = low + Math.floor((k * levels) / g.size);
    });
    soften(g, out);
  } else {
    let lo = Infinity;
    let hi = -Infinity;
    for (const v of field) {
      lo = Math.min(lo, v);
      hi = Math.max(hi, v);
    }
    for (const i of g.cells)
      out[i] = low + Math.min(levels - 1, Math.floor(((field[i] - lo) / (hi - lo || 1)) * levels));
  }
  if (!(o.even ?? !slope)) fold(g, out, low, low + levels - 1);
  const cliff = o.cliff === undefined ? Infinity : Math.max(1, Math.round(o.cliff));
  ease(g, out, cliff);
  if (!o.drains) return out;
  const outlets = slope
    ? g.cells.filter((i) => fall[i] > 0.999)
    : g.cells.filter((i) => g.depth[i] === 0);
  return drainIn(g, out, outlets);
}

/** Folds lone cells between the lowest and highest ground into the nearest height around them. */
function fold(g: Ground, h: number[], low: number, high: number) {
  for (const i of g.cells) {
    const near = g.near[i];
    if (h[i] === low || h[i] === high || near.length < 2) continue;
    if (near.some((j) => h[j] === h[i])) continue;
    let best = h[near[0]];
    for (const j of near) if (Math.abs(h[j] - h[i]) < Math.abs(best - h[i])) best = h[j];
    h[i] = best;
  }
}

/** Cuts down ground that stands more than `cliff` above a neighbor. */
function ease(g: Ground, h: number[], cliff: number) {
  if (cliff === Infinity) return;
  for (let moved = true; moved; ) {
    moved = false;
    for (const i of g.cells)
      for (const j of g.near[i])
        if (h[i] - h[j] > cliff) {
          h[i] = h[j] + cliff;
          moved = true;
        }
  }
}
