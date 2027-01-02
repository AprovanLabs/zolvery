// Geometry shared by the generators that shape small boards.
import type { Random } from '../api';
import type { FloodBoard } from './flood';
import { ALL_DIRS, type Dir, ORTHO } from './grid';
import { HEX_DIRS } from './hex';
import type { TerrainBoard } from './terrain';

/** A count, or the fewest and most to choose between. */
export type Amount = number | readonly [least: number, most: number];

export const amount = (random: Random, a: Amount) =>
  Math.max(0, Math.round(typeof a === 'number' ? a : random.int(a[0], a[1])));

export const unit = (v: number | undefined, usual: number) =>
  Math.max(0, Math.min(1, v === undefined || Number.isNaN(v) ? usual : v));

export interface Ground extends FloodBoard {
  hex: boolean;
  cells: number[];
  row: number[];
  col: number[];
  /** Where each cell sits, in cells from the top left. */
  x: number[];
  y: number[];
  w: number;
  h: number;
  near: number[][];
  /** Neighbors including those across a corner. */
  around: number[][];
  dirs: readonly Dir[];
  /** Steps from each cell to the edge of the board. */
  depth: number[];
  at(row: number, col: number): number;
  step(cell: number, d: Dir, n?: number): number;
}

export function linked(
  b: FloodBoard & Partial<TerrainBoard>,
  dirs?: readonly Dir[],
): Ground['near'] {
  const near: number[][] = [];
  for (let i = 0; i < b.size; i++)
    near.push(dirs ? (b as TerrainBoard).neighbors(i, dirs) : b.neighbors(i));
  return near;
}

export const boardOf = (near: number[][]): FloodBoard => ({
  size: near.length,
  neighbors: (i) => near[i],
});

export function groundOf(b: TerrainBoard, dirs?: readonly Dir[]): Ground {
  const n = b.size;
  const hex = b.cols === undefined;
  const cells: number[] = [];
  const row: number[] = [];
  const col: number[] = [];
  const x: number[] = [];
  const y: number[] = [];
  let [top, left, bottom, right] = [Infinity, Infinity, -Infinity, -Infinity];
  let [west, east] = [Infinity, -Infinity];
  for (let i = 0; i < n; i++) {
    const r = b.row(i);
    const c = b.col(i);
    cells.push(i);
    row.push(r);
    col.push(c);
    x.push(hex ? c + r / 2 : c);
    y.push(hex ? r * 0.875 : r);
    top = Math.min(top, r);
    bottom = Math.max(bottom, r);
    left = Math.min(left, c);
    right = Math.max(right, c);
    west = Math.min(west, x[i]);
    east = Math.max(east, x[i]);
  }
  const wide = n ? right - left + 1 : 0;
  const tall = n ? bottom - top + 1 : 0;
  const index = new Int32Array(wide * tall).fill(-1);
  for (const i of cells) {
    index[(row[i] - top) * wide + col[i] - left] = i;
    x[i] -= west;
    y[i] -= hex ? top * 0.875 : top;
  }
  const at = (r: number, c: number) =>
    r >= top && r <= bottom && c >= left && c <= right ? index[(r - top) * wide + c - left] : -1;
  const ways = dirs ?? (hex ? HEX_DIRS : ORTHO);
  const near = linked(b, dirs);
  const around = hex || dirs ? near : linked(b, ALL_DIRS);
  const depth: number[] = new Array(n).fill(-1);
  const queue: number[] = [];
  for (const i of cells)
    if (near[i].length < ways.length) {
      depth[i] = 0;
      queue.push(i);
    }
  for (let k = 0; k < queue.length; k++)
    for (const j of near[queue[k]])
      if (depth[j] < 0) {
        depth[j] = depth[queue[k]] + 1;
        queue.push(j);
      }
  return {
    size: n,
    hex,
    cells,
    row,
    col,
    x,
    y,
    w: n ? east - west : 0,
    h: n ? (bottom - top) * (hex ? 0.875 : 1) : 0,
    near,
    around,
    dirs: ways,
    depth,
    at,
    step: (i, d, k = 1) => at(row[i] + d[0] * k, col[i] + d[1] * k),
    neighbors: (i) => near[i],
  };
}

/** Whether the open cells make one area and each has `room` open neighbors. */
export function joinedIn(
  near: readonly number[][],
  open: (cell: number) => boolean,
  room = 0,
): boolean {
  let first = -1;
  let count = 0;
  for (let i = 0; i < near.length; i++) {
    if (!open(i)) continue;
    if (first < 0) first = i;
    count++;
    if (room > 0) {
      let k = 0;
      for (const j of near[i]) if (open(j)) k++;
      if (k < room) return false;
    }
  }
  if (first < 0) return false;
  const seen = new Uint8Array(near.length);
  const queue = [first];
  seen[first] = 1;
  for (let k = 0; k < queue.length; k++)
    for (const j of near[queue[k]])
      if (!seen[j] && open(j)) {
        seen[j] = 1;
        queue.push(j);
      }
  return queue.length === count;
}

/** A wandering offset along a line, between -1 and 1. */
export function sway(random: Random, turns: number) {
  const marks: number[] = [random.next() * 2 - 1];
  for (let k = 1; k <= turns; k++) {
    const was = marks[k - 1];
    marks.push((was > 0 ? -1 : 1) * (0.5 + 0.5 * random.next()));
  }
  return (t: number) => {
    const u = Math.max(0, Math.min(1, t)) * turns;
    const k = Math.min(turns - 1, Math.floor(u));
    return marks[k] + (marks[k + 1] - marks[k]) * (u - k);
  };
}
