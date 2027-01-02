// How an island looks in the full game and in mini mode.
import { type Point, roundCorners } from 'zolvery';
import type { RegionMap } from './regions';

const ORDERS = [
  [0, 1, 2],
  [0, 2, 1],
  [1, 0, 2],
  [1, 2, 0],
  [2, 0, 1],
  [2, 1, 0],
];
/** The seat color too close to each animal's own. */
const CLASH = [1, 2, 1, 1, -1, -1];

/** A seat color for each animal's land, chosen so the animal stands out on it. */
export function seatsFor(cast: readonly number[]): number[] {
  const clashes = (o: number[]) => o.filter((seat, k) => CLASH[cast[k]] === seat).length;
  return ORDERS.reduce((a, b) => (clashes(b) < clashes(a) ? b : a));
}

export interface Side {
  a: number;
  b: number;
  line: Point[];
}

const key = (p: Point) => `${p[0].toFixed(3)},${p[1].toFixed(3)}`;

/**
 * Joins the stretches of one border and softens them in `steps`. `pad` is
 * the margin around the island.
 */
export function soften(map: RegionMap, steps = 5, pad = 3) {
  const groups = new Map<string, { a: number; b: number; parts: Point[][] }>();
  for (const e of map.borders) {
    const id = `${e.a}:${e.b}`;
    const g = groups.get(id) ?? { a: e.a, b: e.b, parts: [] };
    g.parts.push([e.from, e.to]);
    groups.set(id, g);
  }
  const sides: Side[] = [];
  for (const { a, b, parts } of groups.values()) {
    // Chain the stretches end to end.
    const rest = parts.slice();
    while (rest.length) {
      let chain = rest.pop()!;
      for (let grew = true; grew; ) {
        grew = false;
        for (let k = 0; k < rest.length; k++) {
          const [p, q] = rest[k];
          if (key(p) === key(chain[chain.length - 1])) chain = [...chain, q];
          else if (key(q) === key(chain[0])) chain = [p, ...chain];
          else continue;
          rest.splice(k, 1);
          grew = true;
          break;
        }
      }
      const [p, q] = [chain[0], chain[chain.length - 1]];
      const [dx, dy] = [q[0] - p[0], q[1] - p[1]];
      const len = Math.hypot(dx, dy) || 1;
      if (chain.length === 2) {
        // Bow the coast outward and bend inner borders a little.
        const bow = b < 0 ? 0.16 : (a + b) % 2 ? 0.07 : -0.07;
        const at = (t: number, k: number): Point => [
          p[0] + dx * t + dy * k,
          p[1] + dy * t - dx * k,
        ];
        chain = b < 0 ? [p, at(0.3, bow), at(0.7, bow), q] : [p, at(0.35, bow), at(0.65, -bow), q];
      }
      sides.push({ a, b, line: roundCorners(chain, len, { closed: false, steps }) });
    }
  }
  const shapes = map.regions.map((_, i) => {
    const mine = sides
      .filter((s) => s.a === i || s.b === i)
      .map((s) => (s.a === i ? s.line : s.line.slice().reverse()));
    const out: Point[] = [...mine.shift()!];
    while (mine.length) {
      const end = key(out[out.length - 1]);
      const k = Math.max(
        0,
        mine.findIndex((l) => key(l[0]) === end),
      );
      out.push(...mine.splice(k, 1)[0].slice(1));
    }
    return out;
  });
  const all = sides.flatMap((s) => s.line);
  const xs = all.map((p) => p[0]);
  const ys = all.map((p) => p[1]);
  const [l, t] = [Math.min(...xs) - pad, Math.min(...ys) - pad];
  const [w, h] = [Math.max(...xs) + pad - l, Math.max(...ys) + pad - t];
  const room = Math.min(...map.regions.map((r) => r.room));
  return { sides, shapes, box: [l, t, w, h], room };
}
