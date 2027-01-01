// An island cut into regions of about the same size. Regions sit one spacing
// apart, in staggered rows, and each is the ground nearest its center.
import { type FloodBoard, flood, generate, type Point, type Random, roundCorners } from 'zolvery';

/** Distance between neighboring centers. */
export const SPACING = 100;
/** How far ground reaches from a center. */
const REACH = 74;
/** Shortest shared border that joins two regions. */
const BORDER = 34;
const RISE = 88;

export interface Island {
  width: number;
  height: number;
  /** The middle of each region. */
  at: Point[];
  /** The regions each one borders. */
  near: number[][];
}

export interface IslandOptions {
  /**
   * Regions in each row, top to bottom. One layout is picked. Neighboring rows
   * should differ in length by an odd number.
   */
  rows: readonly (readonly number[])[];
  /** How far centers stray, as a share of the spacing. Defaults to 0.14. */
  jitter?: number;
  /** Fewest neighbors any region may have. Defaults to 2. */
  fewest?: number;
}

// A regular 16-sided outline, so every device draws the same coast.
const D = Math.SQRT1_2;
const RING: Point[] = [
  [1, 0],
  [0.924, 0.383],
  [D, D],
  [0.383, 0.924],
  [0, 1],
  [-0.383, 0.924],
  [-D, D],
  [-0.924, 0.383],
  [-1, 0],
  [-0.924, -0.383],
  [-D, -D],
  [-0.383, -0.924],
  [0, -1],
  [0.383, -0.924],
  [D, -D],
  [0.924, -0.383],
];

/** A corner and the region across the edge that starts there, or -1 for the coast. */
interface Corner {
  x: number;
  y: number;
  by: number;
}

function cut(poly: Corner[], a: Point, b: Point, by: number): Corner[] {
  const mx = (a[0] + b[0]) / 2;
  const my = (a[1] + b[1]) / 2;
  const nx = b[0] - a[0];
  const ny = b[1] - a[1];
  const side = (p: Corner) => (p.x - mx) * nx + (p.y - my) * ny;
  const out: Corner[] = [];
  for (let i = 0; i < poly.length; i++) {
    const p = poly[i];
    const q = poly[(i + 1) % poly.length];
    const sp = side(p);
    const sq = side(q);
    if (sp <= 0) out.push(p);
    if (sp <= 0 !== sq <= 0) {
      const k = sp / (sp - sq);
      out.push({ x: p.x + (q.x - p.x) * k, y: p.y + (q.y - p.y) * k, by: sp <= 0 ? by : p.by });
    }
  }
  return out;
}

function cell(at: readonly Point[], i: number): Corner[] {
  const [x, y] = at[i];
  let poly = RING.map(([dx, dy]) => ({ x: x + dx * REACH, y: y + dy * REACH, by: -1 }));
  for (let j = 0; j < at.length; j++) {
    if (j === i) continue;
    const dx = at[j][0] - x;
    const dy = at[j][1] - y;
    if (dx * dx + dy * dy < 4 * REACH * REACH) poly = cut(poly, at[i], at[j], j);
  }
  return poly;
}

/** The outline of every region, with the coast rounded off. */
export function outlines(at: readonly Point[]): Point[][] {
  return at.map((_, i) => {
    const poly = cell(at, i);
    const n = poly.length;
    const cuts = poly.map((p, k) => (p.by < 0 && poly[(k + n - 1) % n].by < 0 ? 16 : 0));
    return roundCorners(
      poly.map((p): Point => [p.x, p.y]),
      cuts,
      { steps: 3 },
    );
  });
}

/** The regions each one shares a real border with. */
export function borders(at: readonly Point[]): number[][] {
  return at.map((_, i) => {
    const poly = cell(at, i);
    const out: number[] = [];
    poly.forEach((p, k) => {
      if (p.by < 0) return;
      const q = poly[(k + 1) % poly.length];
      const dx = q.x - p.x;
      const dy = q.y - p.y;
      if (dx * dx + dy * dy >= BORDER * BORDER) out.push(p.by);
    });
    return out.sort((a, b) => a - b);
  });
}

/** The island as a board for `flood` and `routes`. */
export const ground = (near: readonly number[][]): FloodBoard => ({
  size: near.length,
  neighbors: (i) => near[i],
});

/** Every island made with the same options fills the same frame. */
function frame(o: IslandOptions): [number, number] {
  const pad = 2 * (REACH + 6 + Math.round(SPACING * (o.jitter ?? 0.14)));
  const wide = Math.max(...o.rows.map((r) => Math.max(...r)));
  const tall = Math.max(...o.rows.map((r) => r.length));
  return [pad + (wide - 1) * SPACING, pad + (tall - 1) * RISE];
}

function lay(rows: readonly number[], o: IslandOptions, random: Random | null): Island {
  const widest = Math.max(...rows);
  const stray = Math.round(SPACING * (o.jitter ?? 0.14));
  const odd = rows.indexOf(widest) % 2;
  const [width, height] = frame(o);
  const left = (width - (widest - 1) * SPACING) / 2;
  const top = (height - (rows.length - 1) * RISE) / 2;
  const at: Point[] = [];
  rows.forEach((n, r) => {
    // Every other row sits half a spacing over, so each region meets two in the next row.
    const spots: number[] = [];
    for (let s = ((r + odd) % 2) * (SPACING / 2); s <= (widest - n) * SPACING; s += SPACING)
      spots.push(s);
    const shift = !spots.length ? 0 : random ? random.pick(spots) : spots[0];
    for (let c = 0; c < n; c++) {
      const jx = random ? random.int(-stray, stray) : 0;
      const jy = random ? random.int(-stray, stray) : 0;
      at.push([Math.round(left + shift + c * SPACING + jx), Math.round(top + r * RISE + jy)]);
    }
  });
  return { width, height, at, near: borders(at) };
}

/** Makes an island in one piece where every region has a few neighbors. */
export function makeIsland(random: Random, o: IslandOptions): Island {
  const fewest = o.fewest ?? 2;
  return generate(random, {
    make: (r) => lay(r.pick(o.rows), o, r),
    playable: (m) =>
      m.near.every((n, i) => n.length >= fewest && n.every((j) => m.near[j].includes(i))) &&
      flood(ground(m.near), 0, () => true).length === m.at.length - 1,
    tries: 12,
    fallback: () => lay(o.rows[0], o, null),
  });
}
