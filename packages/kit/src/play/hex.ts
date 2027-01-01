// Geometry of a board of hexagons laid out in rows. Each row down sits half a
// cell to the right, so `[1, 0]` goes down and right and `[1, -1]` down and left.
import type { Dir } from './grid';

/** The six directions on a hex board, clockwise from right. */
export const HEX_DIRS: readonly Dir[] = [
  [0, 1],
  [1, 0],
  [1, -1],
  [0, -1],
  [-1, 0],
  [-1, 1],
];
// Written out so that games without hex boards leave it out.
const HEX_AXES: readonly Dir[] = [
  [0, 1],
  [1, 0],
  [1, -1],
];

const apart = (dr: number, dc: number) => Math.max(Math.abs(dr), Math.abs(dc), Math.abs(dr + dc));

/** Cells are indexes, row by row from the top left. A position off the board is -1. */
export interface HexShape {
  readonly size: number;
  /** Every cell in order. */
  readonly cells: readonly number[];
  /** The cell at `[row, col]`, or -1. */
  at(row: number, col: number): number;
  row(cell: number): number;
  col(cell: number): number;
  /** Checks a value from a player. */
  isCell(value: unknown): value is number;
  /** A new list with one value per cell. */
  fill<T>(value: T | ((cell: number, row: number, col: number) => T)): T[];
  /** The cell `n` steps away, or -1. */
  step(cell: number, dir: Dir, n?: number): number;
  /** Defaults to all six. */
  neighbors(cell: number, dirs?: readonly Dir[]): number[];
  /** Other cells at most `n` steps away. */
  within(cell: number, n: number): number[];
  /** Cells from `cell` (excluded) to the edge. */
  ray(cell: number, dir: Dir): number[];
  /** Cells from `a` to `b`, both included, when a straight line on the board joins them. */
  line(a: number, b: number): number[] | null;
  /** Steps between two cells. */
  distance(a: number, b: number): number;
  /** The longest straight run of equal values through `cell`. */
  run<T>(values: readonly T[], cell: number, axes?: readonly Dir[]): number[];
  /** The first run of `length` equal values that aren't null, 0, false, or ''. */
  findLine<T>(values: readonly T[], length: number, axes?: readonly Dir[]): number[] | null;
  /** A name such as `e4`, with row 1 at the bottom. */
  name(cell: number): string;
  parse(name: string): number;
}

function outline(size: number | readonly Dir[], shape?: number | 'star'): Dir[] {
  if (typeof size !== 'number') {
    const seen = new Set<string>();
    const out: Dir[] = [];
    for (const [r, c] of size) {
      const key = `${r},${c}`;
      if (!seen.has(key)) out.push([r, c]);
      seen.add(key);
    }
    return out.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  }
  const out: Dir[] = [];
  if (typeof shape === 'number') {
    for (let r = 0; r < size; r++) for (let c = 0; c < shape; c++) out.push([r, c]);
    return out;
  }
  const n = size;
  const far = shape === 'star' ? 2 * n : n;
  for (let r = -far; r <= far; r++) {
    for (let c = -far; c <= far; c++) {
      const s = -r - c;
      // A star is two overlapping triangles.
      const inside =
        shape === 'star'
          ? (r <= n && c <= n && s <= n) || (r >= -n && c >= -n && s >= -n)
          : apart(r, c) <= n;
      if (inside) out.push([r, c]);
    }
  }
  return out;
}

/**
 * Geometry for a hex board. `hexGrid(3)` is a hexagon reaching 3 cells from
 * its center at `[0, 0]`. `hexGrid(4, 'star')` adds six points to that.
 * `hexGrid(11, 11)` is a slanted block of rows and columns. A list of
 * `[row, col]` makes any shape. Draw it with `<Grid hex={h}>`.
 */
export function hexGrid(size: number | readonly Dir[], shape?: number | 'star'): HexShape {
  const spots = outline(size, shape);
  const count = spots.length;
  const rows: number[] = [];
  const cols: number[] = [];
  const cells: number[] = [];
  let top = Infinity;
  let bottom = -Infinity;
  let left = Infinity;
  let right = -Infinity;
  let west = Infinity;
  for (let i = 0; i < count; i++) {
    const [r, c] = spots[i];
    rows.push(r);
    cols.push(c);
    cells.push(i);
    if (r < top) top = r;
    if (r > bottom) bottom = r;
    if (c < left) left = c;
    if (c > right) right = c;
    if (2 * c + r < west) west = 2 * c + r;
  }
  const wide = count ? right - left + 1 : 0;
  const tall = count ? bottom - top + 1 : 0;
  const index: number[] = new Array(wide * tall).fill(-1);
  for (let i = 0; i < count; i++) index[(rows[i] - top) * wide + cols[i] - left] = i;

  const at = (r: number, c: number) =>
    r >= top && r <= bottom && c >= left && c <= right
      ? (index[(r - top) * wide + c - left] ?? -1)
      : -1;
  const step = (i: number, d: Dir, n = 1) => at(rows[i] + d[0] * n, cols[i] + d[1] * n);
  const letter = (i: number) => Math.floor((2 * cols[i] + rows[i] - west) / 2);

  const through = <T>(values: readonly T[], i: number, d: Dir): number[] => {
    const v = values[i];
    const out = [i];
    for (let j = step(i, d); j >= 0 && values[j] === v; j = step(j, d)) out.push(j);
    for (let j = step(i, d, -1); j >= 0 && values[j] === v; j = step(j, d, -1)) out.unshift(j);
    return out;
  };

  return {
    size: count,
    cells,
    at,
    row: (i) => rows[i],
    col: (i) => cols[i],
    isCell: (v): v is number => Number.isInteger(v) && (v as number) >= 0 && (v as number) < count,
    fill: (v) =>
      cells.map((i) =>
        typeof v === 'function'
          ? (v as (i: number, r: number, c: number) => any)(i, rows[i], cols[i])
          : v,
      ),
    step,
    neighbors(i, dirs = HEX_DIRS) {
      const out: number[] = [];
      for (const d of dirs) {
        const j = step(i, d);
        if (j >= 0) out.push(j);
      }
      return out;
    },
    within(i, n) {
      const out: number[] = [];
      for (let dr = -n; dr <= n; dr++)
        for (let dc = Math.max(-n, -n - dr); dc <= Math.min(n, n - dr); dc++) {
          const j = dr || dc ? at(rows[i] + dr, cols[i] + dc) : -1;
          if (j >= 0) out.push(j);
        }
      return out;
    },
    ray(i, d) {
      const out: number[] = [];
      if (!d[0] && !d[1]) return out;
      for (let j = step(i, d); j >= 0; j = step(j, d)) out.push(j);
      return out;
    },
    line(a, b) {
      const dr = rows[b] - rows[a];
      const dc = cols[b] - cols[a];
      if (dr && dc && dr + dc) return null;
      const d: Dir = [Math.sign(dr), Math.sign(dc)];
      const out = [a];
      for (let i = a; i !== b; ) {
        i = step(i, d);
        if (i < 0) return null;
        out.push(i);
      }
      return out;
    },
    distance: (a, b) => apart(rows[a] - rows[b], cols[a] - cols[b]),
    run(values, i, axes = HEX_AXES) {
      let best: number[] = [i];
      for (const d of axes) {
        const r = through(values, i, d);
        if (r.length > best.length) best = r;
      }
      return best;
    },
    findLine(values, length, axes = HEX_AXES) {
      for (let i = 0; i < count; i++) {
        const v = values[i];
        if (!v) continue;
        for (const d of axes) {
          const out = [i];
          for (let k = 1; k < length; k++) {
            const j = step(i, d, k);
            if (j < 0 || values[j] !== v) break;
            out.push(j);
          }
          if (out.length === length) return out;
        }
      }
      return null;
    },
    name: (i) => `${String.fromCharCode(97 + letter(i))}${bottom - rows[i] + 1}`,
    parse(name) {
      const m = /^([a-z])(\d+)$/.exec(name);
      if (!m) return -1;
      const r = bottom - Number(m[2]) + 1;
      const k = m[1].charCodeAt(0) - 97;
      const twice = west + 2 * k - r;
      return at(r, Math.ceil(twice / 2));
    },
  };
}

/**
 * A hex board drawn in text, one character a cell, such as
 * `hexMap(['.C.', '....', '.#.'], '#')`. Each row is centered under the
 * widest, so neighboring rows should differ in length by an odd number.
 * Characters in `holes`, and spaces, leave gaps. `marks` holds each cell's
 * character and `find` lists the cells with one.
 */
export function hexMap(rows: readonly string[], holes = '') {
  const widest = Math.max(0, ...rows.map((r) => r.length));
  const spots: Dir[] = [];
  const marks: string[] = [];
  rows.forEach((row, r) => {
    let left = widest - row.length;
    if ((left - r) % 2) left += left ? -1 : 1;
    for (let i = 0; i < row.length; i++) {
      const m = row[i];
      if (m === ' ' || holes.includes(m)) continue;
      spots.push([r, (left + 2 * i - r) / 2]);
      marks.push(m);
    }
  });
  const hex = hexGrid(spots);
  return { hex, marks, find: (m: string) => hex.cells.filter((i) => marks[i] === m) };
}
