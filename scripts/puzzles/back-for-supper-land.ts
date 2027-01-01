// Makes open landscapes for Back for Supper: one winding river from the left
// edge to the right with bridges, and a few patches of slow ground on either bank.
import {
  alongPath,
  distanceToPath,
  inPolygon,
  type Point,
  type Random,
  randomPoint,
} from 'zolvery';

export interface Landscape {
  /** Bends of the river, from one edge to the opposite one. */
  river: Point[];
  /** Bridge places in hundredths of the river's length. */
  bridges: number[];
  bogs: Point[][];
}

export interface LandscapeOptions {
  /** Side of the square map. */
  size: number;
  /** Places snap to this step. */
  step: number;
  bridges: number;
  bogs: number;
  /** Size of a bog patch. */
  bog: number;
  /** How far the river swings from side to side. */
  swing: number;
}

const snapTo = (step: number) => (v: number) => Math.round(v / step) * step;

/** Corners of a lumpy oval. */
function patch(
  r: Random,
  c: Point,
  a: number,
  b: number,
  turn: number,
  snap: (v: number) => number,
) {
  const n = 8;
  const out: Point[] = [];
  for (let i = 0; i < n; i++) {
    const t = (i / n) * Math.PI * 2;
    const k = (i % 2 ? 0.8 : 1.1) + r.next() * 0.2;
    const x = Math.cos(t) * a * k;
    const y = Math.sin(t) * b * k;
    out.push([
      snap(c[0] + x * Math.cos(turn) - y * Math.sin(turn)),
      snap(c[1] + x * Math.sin(turn) + y * Math.cos(turn)),
    ]);
  }
  return out;
}

export function makeLandscape(r: Random, o: LandscapeOptions): Landscape | null {
  const snap = snapTo(o.step);
  const len = o.size;
  const wide = o.size;
  const put = (u: number, v: number): Point => [snap(u), snap(v)];

  const base = wide * (0.4 + r.next() * 0.2);
  const tilt = (r.next() - 0.5) * wide * 0.3;
  let side = r.next() < 0.5 ? 1 : -1;
  const bends = r.int(2, 3);
  const river: Point[] = [put(0, base - tilt / 2)];
  for (let i = 1; i <= bends; i++) {
    const u = (i + (r.next() - 0.5) * 0.4) / (bends + 1);
    const v = base + tilt * (u - 0.5) + side * o.swing * (0.5 + r.next() * 0.6);
    river.push(put(u * len, Math.max(wide * 0.25, Math.min(wide * 0.75, v))));
    side = -side;
  }
  river.push(put(len, base + tilt / 2));

  const bridges = o.bridges === 1 ? [r.int(18, 82)] : [r.int(14, 38), r.int(62, 86)];

  const bogs: Point[][] = [];
  const centers: Point[] = [];
  for (let tries = 0; tries < 60 && bogs.length < o.bogs; tries++) {
    const a = o.bog * (1.1 + r.next() * 0.6);
    const b = o.bog * (0.6 + r.next() * 0.3);
    const c = randomPoint(r, [a, a, o.size - a, o.size - a]);
    if (centers.some((q) => Math.hypot(q[0] - c[0], q[1] - c[1]) < o.bog * 3.2)) continue;
    const shape = patch(r, c, a, b, r.next() * Math.PI, snap);
    if (shape.some(([x, y]) => x < 10 || y < 10 || x > o.size - 10 || y > o.size - 10)) continue;
    if (shape.some((p) => distanceToPath(p, river, false) < 34)) continue;
    if (river.some((p) => inPolygon(shape, p[0], p[1]))) continue;
    if (bridges.some((s) => distanceToPath(alongPath(river, s / 100), shape) < 50)) continue;
    bogs.push(shape);
    centers.push(c);
  }
  return bogs.length < o.bogs ? null : { river, bridges, bogs };
}
