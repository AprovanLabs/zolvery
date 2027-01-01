// Measures shapes so that parts can be fitted around each other.
import type { S } from './pen';

export type Box = [left: number, top: number, right: number, bottom: number];

/** Left, top, right, and bottom of some shapes. */
export function bounds(shapes: readonly S[]): Box {
  let [l, t, r, b] = [Infinity, Infinity, -Infinity, -Infinity];
  const add = (x0: number, y0: number, x1: number, y1: number, m: number) => {
    l = Math.min(l, x0 - m);
    t = Math.min(t, y0 - m);
    r = Math.max(r, x1 + m);
    b = Math.max(b, y1 + m);
  };
  for (const h of shapes) {
    const m = (h.width ?? 0) / 2;
    if ('circle' in h) {
      const [x, y, c] = h.circle;
      add(x - c, y - c, x + c, y + c, m);
    } else if ('oval' in h) {
      const [x, y, rx, ry] = h.oval;
      add(x - rx, y - ry, x + rx, y + ry, m);
    } else if ('rect' in h) {
      const [x, y, w, ht] = h.rect;
      add(x, y, x + w, y + ht, m);
    } else if ('path' in h)
      for (let i = 0; i < h.path.length; i += 2)
        add(h.path[i], h.path[i + 1], h.path[i], h.path[i + 1], m);
  }
  return [l, t, r, b];
}

const RING = Array.from({ length: 16 }, (_, i) => [
  Math.cos((i * Math.PI) / 8),
  Math.sin((i * Math.PI) / 8),
]);

/** A path with its curves followed. */
function follow(p: readonly number[], closed: boolean): number[] {
  const n = p.length / 2;
  const at = (i: number, k: number) =>
    p[2 * (closed ? (i + n) % n : Math.max(0, Math.min(n - 1, i))) + k];
  const out: number[] = [];
  for (let i = 0; i < (closed ? n : n - 1); i++)
    for (const u of [0, 0.5])
      for (const k of [0, 1]) {
        const [a, b, c, d] = [at(i - 1, k), at(i, k), at(i + 1, k), at(i + 2, k)];
        const c1 = b + (c - a) / 6;
        const c2 = c - (d - b) / 6;
        const v = 1 - u;
        out.push(v * v * v * b + 3 * v * v * u * c1 + 3 * v * u * u * c2 + u * u * u * c);
      }
  if (!closed) out.push(p[p.length - 2], p[p.length - 1]);
  return out;
}

/** The edge of a closed shape as a polygon, or null for a line. */
function polygon(h: S): readonly number[] | null {
  if ('circle' in h || 'oval' in h) {
    const [x, y, rx, ry = rx] = 'circle' in h ? h.circle : h.oval;
    return RING.flatMap(([c, s]) => [x + rx * c, y + ry * s]);
  }
  if ('rect' in h) {
    const [x, y, w, ht, c = 0] = h.rect;
    const d = Math.min(c, w / 2, ht / 2);
    const q = d * 0.3;
    const [r, b] = [x + w, y + ht];
    return [x + d, y, r - d, y, r - q, y + q, r, y + d, r, b - d, r - q, b - q, r - d, b].concat([
      x + d,
      b,
      x + q,
      b - q,
      x,
      b - d,
      x,
      y + d,
      x + q,
      y + q,
    ]);
  }
  if (!('path' in h) || !h.closed) return null;
  return h.smooth ? follow(h.path, true) : h.path;
}

/** Where the line `v` crosses a polygon, along the other axis. */
function crossings(p: readonly number[], v: number, k: 0 | 1): number[] {
  const out: number[] = [];
  for (let i = 0; i < p.length; i += 2) {
    const j = (i + 2) % p.length;
    const a = p[i + k];
    const b = p[j + k];
    if (a <= v !== b <= v)
      out.push(p[i + 1 - k] + ((p[j + 1 - k] - p[i + 1 - k]) * (v - a)) / (b - a));
  }
  return out.sort((m, n) => m - n);
}

/** The solid outline of a body. */
export class Outline {
  private polys: (readonly number[])[];
  readonly box: Box;
  constructor(shapes: readonly S[]) {
    const solid = shapes.filter((h) => h.line === 'ink' && h.fill);
    this.polys = solid.map(polygon).filter((p) => !!p);
    this.box = bounds(solid);
  }
  private span(v: number, k: 0 | 1): [number, number] {
    const w = Math.max(this.box[k] + 6, Math.min(this.box[k + 2] - 6, v));
    let lo = Infinity;
    let hi = -Infinity;
    for (const p of this.polys)
      for (const c of crossings(p, w, k)) {
        lo = Math.min(lo, c);
        hi = Math.max(hi, c);
      }
    return lo <= hi ? [lo, hi] : [0, 0];
  }
  /** Left and right edges at height `y`. */
  across = (y: number) => this.span(y, 1);
  /** Top and bottom edges at `x`. */
  down = (x: number) => this.span(x, 0);
}

const CELL = 10;

/** The patch of picture some shapes cover, in coarse cells. */
export function cover(shapes: readonly S[], into = new Set<number>()): Set<number> {
  const mark = (cx: number, cy: number) => into.add((cx + 500) * 1000 + cy + 500);
  for (const h of shapes) {
    if (h.line !== 'ink') continue;
    const p = polygon(h);
    if (p) {
      const [, t, , b] = bounds([h]);
      for (let cy = Math.floor(t / CELL); cy * CELL <= b; cy++) {
        const xs = crossings(p, (cy + 0.5) * CELL, 1);
        for (let i = 0; i + 1 < xs.length; i += 2)
          for (let cx = Math.round(xs[i] / CELL); (cx + 0.5) * CELL < xs[i + 1]; cx++) mark(cx, cy);
      }
    } else if ('path' in h) {
      const q = h.smooth ? follow(h.path, false) : h.path;
      for (let i = 0; i + 3 < q.length; i += 2) {
        const dx = q[i + 2] - q[i];
        const dy = q[i + 3] - q[i + 1];
        const n = Math.max(1, Math.ceil(Math.max(Math.abs(dx), Math.abs(dy)) / CELL));
        for (let s = 0; s <= n; s++)
          mark(
            Math.floor((q[i] + (dx * s) / n) / CELL),
            Math.floor((q[i + 1] + (dy * s) / n) / CELL),
          );
      }
    }
  }
  return into;
}

/** How many cells of `a` are also in `b`. */
export function shared(a: Set<number>, b: Set<number>): number {
  let n = 0;
  for (const c of a) if (b.has(c)) n++;
  return n;
}
