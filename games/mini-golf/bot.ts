import {
  budget,
  inPolygon,
  type Point,
  type Random,
  reachFrom,
  type Shot,
  type Strength,
  toShot,
  wobble,
} from 'zolvery';
import { type Course, ground, perCourse, R, reachOf } from './course';
import { dist } from './round';

/** The way to the cup from everywhere on a course. A little clearance keeps it off the walls. */
const field = perCourse((c) => reachFrom(reachOf(c, R + 5, false), c.cup));

/** Distance to the cup along the course. */
export function away(c: Course, p: Point) {
  const d = field(c).distance(p, 50);
  return d === Infinity ? 2000 : d;
}

/** The farthest point along the way to the cup that is in plain view. */
export function wayAhead(c: Course, p: Point): Point {
  const a = ground(c);
  const cup = c.cup;
  const wet = (c.patches ?? []).filter((q) => q.kind === 'water');
  const dry = (q: Point) => {
    if (!a.clear([], p, q)) return false;
    if (!wet.length) return true;
    const n = Math.ceil(dist(p, q) / 15);
    for (let k = 1; k < n; k++) {
      const x = p[0] + ((q[0] - p[0]) * k) / n;
      const y = p[1] + ((q[1] - p[1]) * k) / n;
      if (wet.some((w) => inPolygon(w.outline, x, y))) return false;
    }
    return true;
  };
  if (dry(cup)) return cup;
  const way = field(c).route(p, 50).reverse();
  let seen: Point | null = null;
  for (let i = 1; i < way.length; i++) {
    const [u, v] = [way[i - 1], way[i]];
    const n = Math.max(1, Math.ceil(dist(u, v) / 40));
    for (let k = 1; k <= n; k++) {
      const q: Point = [u[0] + ((v[0] - u[0]) * k) / n, u[1] + ((v[1] - u[1]) * k) / n];
      if (dry(q)) seen = q;
      else if (seen) return seen;
    }
  }
  return seen ?? cup;
}

const LEVEL = {
  easy: { aim: 0.13, power: 0.3, fan: 16, work: 50000 },
  medium: { aim: 0.065, power: 0.18, fan: 16, work: 70000 },
  hard: { aim: 0.025, power: 0.08, fan: 32, work: 140000 },
};

/** Unit directions around a circle, without trigonometry. */
function around(n: number): Point[] {
  const out: Point[] = [];
  for (let k = 0; k < n; k++) {
    const t = (k / n) * 8;
    const side = Math.floor(t / 2);
    const u = t - side * 2 - 1;
    const [x, y] = [
      [1, u],
      [-u, 1],
      [-1, -u],
      [u, -1],
    ][side];
    const l = Math.sqrt(x * x + y * y);
    out.push([x / l, y / l]);
  }
  return out;
}

export function choose(hole: Course, from: Point, strength: Strength, random: Random): Shot {
  const L = LEVEL[strength] ?? LEVEL.medium;
  const a = ground(hole);
  const cup = hole.cup;
  const work = budget(L.work);
  let best: Shot = toShot(cup[0] - from[0], cup[1] - from[1], 0.5);
  let low = Infinity;
  const trial = (dx: number, dy: number, d: number) => {
    const shot = toShot(dx, dy, a.powerFor(d) / 1000);
    const r = a.roll([from], 0, shot);
    work.spend(r.cost);
    const drop = r.drops[0];
    const v = drop ? (drop.hole >= 0 ? -1000 + d * 0.1 : 3000) : away(hole, r.spots[0]!);
    if (v < low) {
      low = v;
      best = shot;
    }
    return v;
  };

  const aimAt = (q: Point, more: number[], turns: number[]) => {
    const d = dist(from, q);
    const ux = (q[0] - from[0]) / (d || 1);
    const uy = (q[1] - from[1]) / (d || 1);
    for (const t of turns)
      for (const m of more) {
        if (work.done) return;
        trial(ux - uy * t, uy + ux * t, d + m);
      }
  };

  const ahead = wayAhead(hole, from);
  aimAt(cup, [60, 140, 30, 260], [0]);
  if (low > 0 && ahead !== cup) aimAt(ahead, [0, 80, 200], [0, 0.08, -0.08]);
  if (low > 0) aimAt(cup, [100, 220], [0.06, -0.06, 0.12, -0.12]);
  if (low > 0) {
    const dirs = around(L.fan);
    for (const d of [450, 800, 250, 1200])
      for (const [x, y] of dirs) if (!work.done) trial(x, y, d);
  }
  if (low > 0 && strength === 'hard') {
    // Polish the best find.
    const base = best;
    const l = Math.sqrt(base.x * base.x + base.y * base.y);
    const d = a.distanceFor(base.power);
    const ux = base.x / l;
    const uy = base.y / l;
    for (const t of [-0.08, -0.04, 0, 0.04, 0.08])
      for (const k of [0.85, 1, 1.2]) trial(ux - uy * t, uy + ux * t, d * k);
  }
  return wobble(best, random, L.aim, L.power);
}
