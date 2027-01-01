// Outlines around groups of cells on a rectangular board.
import type { Point } from './physics';

export interface OutlineOptions {
  /** How far corners are rounded, in cells. Defaults to 0.2. */
  round?: number;
  /** Rounding of inside corners. Defaults to `round`. */
  inner?: number;
  /** Pulls the outline in from the edges of the cells. Defaults to 0. */
  inset?: number;
}

// Right, down, left, up, so outlines run clockwise.
const WAYS: Point[] = [
  [1, 0],
  [0, 1],
  [-1, 0],
  [0, -1],
];

/** The corners of each outline. Cells that meet only at a corner stay apart. */
function corners(rows: number, cols: number, on: (cell: number) => boolean): Point[][] {
  const has = (x: number, y: number) =>
    x >= 0 && y >= 0 && x < cols && y < rows && on(y * cols + x);
  const key = (x: number, y: number) => y * (cols + 1) + x;
  const edges = new Map<number, number[]>();
  const add = (x: number, y: number, d: number) => {
    const k = key(x, y);
    const list = edges.get(k);
    if (list) list.push(d);
    else edges.set(k, [d]);
  };
  for (let y = 0; y < rows; y++)
    for (let x = 0; x < cols; x++) {
      if (!has(x, y)) continue;
      if (!has(x, y - 1)) add(x, y, 0);
      if (!has(x + 1, y)) add(x + 1, y, 1);
      if (!has(x, y + 1)) add(x + 1, y + 1, 2);
      if (!has(x - 1, y)) add(x, y + 1, 3);
    }
  const out: Point[][] = [];
  for (const [start, list] of edges)
    while (list.length) {
      let x = start % (cols + 1);
      let y = Math.floor(start / (cols + 1));
      const first = list.pop()!;
      let d = first;
      const loop: Point[] = [];
      for (;;) {
        x += WAYS[d][0];
        y += WAYS[d][1];
        const k = key(x, y);
        const next = edges.get(k) ?? [];
        const open = (o: number) => next.includes(o) || (k === start && o === first);
        const e = [(d + 1) % 4, d, (d + 3) % 4].find(open)!;
        if (e !== d) loop.push([x, y]);
        if (k === start && e === first) break;
        next.splice(next.indexOf(e), 1);
        d = e;
      }
      out.push(loop);
    }
  return out;
}

const way = (a: Point, b: Point): Point => [Math.sign(b[0] - a[0]), Math.sign(b[1] - a[1])];
const pt = (x: number, y: number) =>
  `${Math.round(x * 1000) / 1000} ${Math.round(y * 1000) / 1000}`;

/**
 * An SVG path around every group of touching cells where `on` holds, one unit
 * per cell, for drawing joined walls, roads, or land in the `ground` of a `Grid`.
 * Holes inside a group stay open.
 */
export function cellOutline(
  rows: number,
  cols: number,
  on: (cell: number) => boolean,
  { round = 0.2, inner = round, inset = 0 }: OutlineOptions = {},
): string {
  let s = '';
  for (const loop of corners(rows, cols, on)) {
    const n = loop.length;
    const ways = loop.map((p, i) => way(p, loop[(i + 1) % n]));
    // The inside lies to the right of each edge.
    const at = loop.map((p, i): Point => {
      const a = ways[(i + n - 1) % n];
      const b = ways[i];
      return [p[0] - (a[1] + b[1]) * inset, p[1] + (a[0] + b[0]) * inset];
    });
    const half = (i: number) => {
      const [p, q] = [at[i], at[(i + 1) % n]];
      return (Math.abs(q[0] - p[0]) + Math.abs(q[1] - p[1])) / 2;
    };
    at.forEach(([x, y], i) => {
      const j = (i + n - 1) % n;
      const [a, b] = [ways[j], ways[i]];
      const outer = a[0] * b[1] - a[1] * b[0] > 0;
      const r = Math.max(0, Math.min(outer ? round : inner, half(j), half(i)));
      s += `${i ? 'L' : 'M'}${pt(x - a[0] * r, y - a[1] * r)}`;
      if (r > 0) s += `Q${pt(x, y)} ${pt(x + b[0] * r, y + b[1] * r)}`;
    });
    s += 'Z';
  }
  return s;
}
