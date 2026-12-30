import {
  budget,
  inPolygon,
  type Point,
  type Random,
  type Shot,
  type Strength,
  toShot,
  wobble,
} from 'zolvery';
import { COURSES, ground, H, W } from './course';
import { dist } from './round';

const CELL = 20;
const COLS = W / CELL;
const ROWS = H / CELL;
const center = (i: number): Point => [
  (i % COLS) * CELL + CELL / 2,
  Math.floor(i / COLS) * CELL + CELL / 2,
];
const cellOf = (p: Point) =>
  Math.max(0, Math.min(ROWS - 1, Math.floor(p[1] / CELL))) * COLS +
  Math.max(0, Math.min(COLS - 1, Math.floor(p[0] / CELL)));

const fields: number[][] = [];

/** How far each cell is from the cup along the course. -1 off the course. */
function field(hole: number): number[] {
  if (fields[hole]) return fields[hole];
  const c = COURSES[hole];
  const a = ground(hole);
  const cost: number[] = [];
  for (let i = 0; i < COLS * ROWS; i++) {
    const p = center(i);
    const on =
      inPolygon(c.outline, p[0], p[1]) &&
      !(c.blocks ?? []).some((b) => inPolygon(b, p[0], p[1])) &&
      a.free([], p);
    const sand =
      on && c.patches?.some((q) => q.kind === 'sand' && inPolygon(q.outline, p[0], p[1]));
    cost.push(on ? (sand ? 2 : 1) : 0);
  }
  const f = cost.map(() => -1);
  const goal = cellOf(c.cup);
  f[goal] = 0;
  // Bucketed shortest paths.
  const buckets: number[][] = [[goal]];
  for (let d = 0; d < buckets.length; d++) {
    const list = buckets[d];
    if (!list) continue;
    for (const i of list) {
      if (f[i] !== d) continue;
      const x = i % COLS;
      const y = (i - x) / COLS;
      for (let dy = -1; dy <= 1; dy++)
        for (let dx = -1; dx <= 1; dx++) {
          if ((!dx && !dy) || x + dx < 0 || y + dy < 0 || x + dx >= COLS || y + dy >= ROWS)
            continue;
          const j = i + dx + dy * COLS;
          if (!cost[j]) continue;
          if (dx && dy && (!cost[i + dx] || !cost[i + dy * COLS])) continue;
          const nd = d + (dx && dy ? 7 : 5) * cost[j];
          if (f[j] >= 0 && f[j] <= nd) continue;
          f[j] = nd;
          if (!buckets[nd]) buckets[nd] = [];
          buckets[nd].push(j);
        }
    }
  }
  fields[hole] = f.map((v) => (v < 0 ? -1 : v * (CELL / 5)));
  return fields[hole];
}

/** Distance to the cup along the course. */
export function away(hole: number, p: Point) {
  const f = field(hole);
  const i = cellOf(p);
  if (f[i] >= 0) return f[i];
  let best = Infinity;
  for (let dy = -2; dy <= 2; dy++)
    for (let dx = -2; dx <= 2; dx++) {
      const j = i + dx + dy * COLS;
      if (f[j] >= 0) best = Math.min(best, f[j] + CELL * 1.5);
    }
  return best === Infinity ? 2000 : best;
}

/** The farthest point along the way to the cup that is in plain view. */
export function wayAhead(hole: number, p: Point): Point {
  const a = ground(hole);
  const cup = COURSES[hole].cup;
  const wet = (COURSES[hole].patches ?? []).filter((q) => q.kind === 'water');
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
  const f = field(hole);
  let i = cellOf(p);
  let seen: Point | null = null;
  for (let step = 0; step < 80; step++) {
    let to = -1;
    let low = f[i] >= 0 ? f[i] : Infinity;
    for (let dy = -1; dy <= 1; dy++)
      for (let dx = -1; dx <= 1; dx++) {
        const j = i + dx + dy * COLS;
        if (f[j] >= 0 && f[j] < low) {
          low = f[j];
          to = j;
        }
      }
    if (to < 0) break;
    i = to;
    if (step % 2) continue;
    const q = center(i);
    if (dry(q)) seen = q;
    else if (seen) break;
  }
  return seen ?? cup;
}

const LEVEL = {
  easy: { aim: 0.1, power: 0.26, fan: 16, work: 50000 },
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

export function choose(hole: number, from: Point, strength: Strength, random: Random): Shot {
  const L = LEVEL[strength] ?? LEVEL.medium;
  const a = ground(hole);
  const cup = COURSES[hole].cup;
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
  if (low > 0) aimAt(cup, [100, 220], [0.06, -0.06, 0.12, -0.12]);
  if (low > 0 && ahead !== cup) aimAt(ahead, [0, 80, 200], [0, 0.08, -0.08]);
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
