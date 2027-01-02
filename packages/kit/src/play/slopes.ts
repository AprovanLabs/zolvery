// Slopes that bend rolling bodies: ramps, hills, and bowls laid over an
// `arena`, and the aim that carries a body across them. Uses only arithmetic
// and `Math.sqrt`, as `physics.ts` does.
import { clampTo } from './pad';
import { type Arena, arena, type Point, type Roll, type Shot, toShot, type Zone } from './physics';
import { gapToLine } from './sport';

/**
 * A `ramp` falls one way, a `hill` falls away from its middle, and a `bowl`
 * falls toward it. Stretched out, a hill is a ridge and a bowl a valley.
 */
export type SlopeShape = 'ramp' | 'hill' | 'bowl';

/** A patch of sloping ground: everything within `r` of the line from `from` to `to`. */
export interface Slope {
  shape: SlopeShape;
  from: Point;
  /** The other end of a stretched slope. Leave out for a round one. */
  to?: Point;
  r: number;
  /** The way a ramp falls. Defaults to the way from `from` to `to`. */
  fall?: Point;
  /**
   * How hard it pulls, as a share of friction. Defaults to 0.8. Above 1
   * nothing rests on it, and a body rolled up it comes back down.
   */
  steep?: number;
}

export interface SlopeAimOptions {
  /** How far past the target the shot would carry on flat ground. 0 stops on it. */
  carry?: number;
  /** Most trial rolls. Defaults to 4. */
  tries?: number;
  /** How near counts as on target. Defaults to a quarter of the radius. */
  near?: number;
}

/** A shot found for sloping ground. */
export interface SlopeAim {
  shot: Shot;
  /** How far from the target it passes or stops. */
  miss: number;
  /** Work done, to add to a bot's budget. */
  cost: number;
}

/** The way one body rolls before it touches anything. */
export interface SlopePath {
  /** Points along the way, from the start. */
  points: Point[];
  /** Length of the way. */
  length: number;
  /** The body it runs into, or -1. */
  body: number;
  /** Whether it ran into anything. */
  hit: boolean;
  /** Unit direction from what it hit toward the body. */
  normal: Point;
}

export interface SlopeField {
  readonly slopes: readonly Slope[];
  /** The same ground as `zones` for `arena()`. Later slopes lie over earlier ones. */
  readonly zones: readonly Zone[];
  /** The slope at (x, y), or null. */
  at(x: number, y: number): Slope | null;
  /** The pull at (x, y), in shares of friction. */
  pull(x: number, y: number): Point;
  /** Whether the straight way from a to b, widened by `r`, touches a slope. */
  crosses(a: Point, b: Point, r?: number): boolean;
  /** A copy of `table` with these slopes under its own zones. */
  over(table: Arena): Arena;
  /**
   * The shot that takes a lone body from `from` to `to` across the slopes of
   * `table`, which should come from `over()`. Obstacles are ignored.
   */
  aim(table: Arena, from: Point, to: Point, o?: SlopeAimOptions): SlopeAim;
  /**
   * Looks to either side of the straight line for a shot that bends off a
   * slope, past obstacles on `table`, to reach `to`. Check `miss`, which is
   * Infinity when no slope lies that way.
   */
  bank(table: Arena, from: Point, to: Point, o?: SlopeAimOptions): SlopeAim;
  /** The way a body rolls on `table` until it stops or touches something. */
  path(table: Arena, spots: readonly (Point | null)[], body: number, shot: Shot): SlopePath;
}

const slopeLen = (x: number, y: number) => Math.sqrt(x * x + y * y);
const slopeUnit = (x: number, y: number): Point => {
  const l = slopeLen(x, y);
  return l > 1e-9 ? [x / l, y / l] : [1, 0];
};
const spotOf = (p: Point) => ({ x: p[0], y: p[1] });

/** How far to either side a bank shot is looked for. */
const FAN = [0.3, -0.3, 0.45, -0.45, 0.65, -0.65, 0.9, -0.9];

/** Share of a bowl's radius that is a flat floor. */
const FLOOR = 0.3;

// Half a turn in eighths, as [along, across].
const C22 = 0.9238795325112867;
const S22 = 0.3826834323650898;
const HALF_TURN: Point[] = [
  [0, 1],
  [S22, C22],
  [Math.SQRT1_2, Math.SQRT1_2],
  [C22, S22],
  [1, 0],
  [C22, -S22],
  [Math.SQRT1_2, -Math.SQRT1_2],
  [S22, -C22],
  [0, -1],
];

interface Laid {
  s: Slope;
  ax: number;
  ay: number;
  ux: number;
  uy: number;
  l: number;
  k: number;
  fall: Point;
}

function lay(s: Slope): Laid {
  const to = s.to ?? s.from;
  const dx = to[0] - s.from[0];
  const dy = to[1] - s.from[1];
  const l = slopeLen(dx, dy);
  const [ux, uy] = slopeUnit(dx, dy);
  const fall = s.fall ? slopeUnit(s.fall[0], s.fall[1]) : ([ux, uy] as Point);
  return { s, ax: s.from[0], ay: s.from[1], ux, uy, l, k: Math.max(0, s.steep ?? 0.8), fall };
}

/** A point in the frame of a slope. */
const inFrame = (g: Laid, along: number, across: number): Point => [
  g.ax + g.ux * along - g.uy * across,
  g.ay + g.uy * along + g.ux * across,
];

/** Corners around a slope, `r` from its middle line. */
export function slopeOutline(s: Slope, r = s.r): Point[] {
  const g = lay(s);
  const out: Point[] = [];
  for (const [f, c] of HALF_TURN) out.push(inFrame(g, g.l + f * r, c * r));
  for (const [f, c] of HALF_TURN) out.push(inFrame(g, -f * r, -c * r));
  return out;
}

function zonesOf(g: Laid): Zone[] {
  const { s, l, k } = g;
  if (k === 0) return [];
  if (s.shape === 'ramp')
    return [{ outline: slopeOutline(s), push: [g.fall[0] * k, g.fall[1] * k] }];
  const sign = (s.shape === 'hill' ? 1 : -1) * k;
  const push = (f: number, c: number): Point => [
    (g.ux * f - g.uy * c) * sign,
    (g.uy * f + g.ux * c) * sign,
  ];
  // Wedges reach a little past the rim, which keeps their area near the true one.
  const r = s.r * 1.01;
  const out: Zone[] = [];
  if (l > 0)
    for (const c of [1, -1])
      out.push({
        outline: [inFrame(g, 0, 0), inFrame(g, l, 0), inFrame(g, l, c * r), inFrame(g, 0, c * r)],
        push: push(0, c),
      });
  for (const end of [1, -1]) {
    const o = end > 0 ? l : 0;
    for (let i = 0; i < 8; i += 2) {
      const at = (j: number) =>
        inFrame(g, o + end * HALF_TURN[j][0] * r, end * HALF_TURN[j][1] * r);
      out.push({
        outline: [inFrame(g, o, 0), at(i), at(i + 1), at(i + 2)],
        push: push(end * HALF_TURN[i + 1][0], end * HALF_TURN[i + 1][1]),
      });
    }
  }
  if (s.shape === 'bowl') out.push({ outline: slopeOutline(s, s.r * FLOOR) });
  return out;
}

/** Offset from the nearest point of a slope's middle line. */
function offLine(g: Laid, x: number, y: number): Point {
  const t = clampTo((x - g.ax) * g.ux + (y - g.ay) * g.uy, 0, g.l);
  return [x - g.ax - g.ux * t, y - g.ay - g.uy * t];
}

function lineGap(a: Point, b: Point, c: Point, d: Point) {
  const side = (p: Point, q: Point, o: Point) =>
    (q[0] - p[0]) * (o[1] - p[1]) - (q[1] - p[1]) * (o[0] - p[0]);
  if (side(a, b, c) * side(a, b, d) < 0 && side(c, d, a) * side(c, d, b) < 0) return 0;
  const A = spotOf(a);
  const B = spotOf(b);
  const C = spotOf(c);
  const D = spotOf(d);
  return Math.min(gapToLine(A, C, D), gapToLine(B, C, D), gapToLine(C, A, B), gapToLine(D, A, B));
}

/** Where a lone roll passes nearest `to`, or stops when it should stop there. */
function nearest(roll: Roll, to: Point, stop: boolean): Point {
  const end = roll.spots[0];
  const f = roll.track!.frames;
  if (stop && end) return end;
  let best: Point = [f[0][0], f[0][1]];
  let low = Infinity;
  for (let i = 1; i < f.length; i++) {
    const x = f[i - 1][0];
    const y = f[i - 1][1];
    const dx = f[i][0] - x;
    const dy = f[i][1] - y;
    if (Number.isNaN(dx)) break;
    const l2 = dx * dx + dy * dy;
    const t = l2 > 0 ? clampTo(((to[0] - x) * dx + (to[1] - y) * dy) / l2, 0, 1) : 0;
    const px = x + dx * t;
    const py = y + dy * t;
    const d = (px - to[0]) * (px - to[0]) + (py - to[1]) * (py - to[1]);
    if (d < low) {
      low = d;
      best = [px, py];
    }
  }
  return best;
}

/** Turns `u` by the turn that takes `a` onto `b`. */
function turnBy(u: Point, a: Point, b: Point): Point {
  const c = a[0] * b[0] + a[1] * b[1];
  const s = a[0] * b[1] - a[1] * b[0];
  return slopeUnit(u[0] * c - u[1] * s, u[0] * s + u[1] * c);
}

/** Lays slopes over rolling ground. Give the result's `zones` to `arena()` or call `over()`. */
export function slopeField(list: readonly Slope[]): SlopeField {
  const laid = list.map(lay);
  const zones = laid.flatMap(zonesOf);
  const open = new WeakMap<Arena, Arena>();

  const find = (x: number, y: number) => {
    for (let i = laid.length - 1; i >= 0; i--) {
      const g = laid[i];
      const [ox, oy] = offLine(g, x, y);
      if (ox * ox + oy * oy < g.s.r * g.s.r) return g;
    }
    return null;
  };

  const pull = (x: number, y: number): Point => {
    const g = find(x, y);
    if (!g) return [0, 0];
    if (g.s.shape === 'ramp') return [g.fall[0] * g.k, g.fall[1] * g.k];
    const [ox, oy] = offLine(g, x, y);
    const d = slopeLen(ox, oy);
    if (d < 1e-9 || (g.s.shape === 'bowl' && d < g.s.r * FLOOR)) return [0, 0];
    const k = ((g.s.shape === 'hill' ? 1 : -1) * g.k) / d;
    return [ox * k, oy * k];
  };

  const crosses = (a: Point, b: Point, r = 0) =>
    list.some((s) => lineGap(a, b, s.from, s.to ?? s.from) < s.r + r);

  const over = (table: Arena) =>
    arena({ ...table.options, zones: [...zones, ...(table.options.zones ?? [])] });

  /** The same ground with nothing standing on it. */
  const bare = (table: Arena) => {
    let t = open.get(table);
    if (!t) {
      t = arena({ ...table.options, walls: [], posts: [], holes: [] });
      open.set(table, t);
    }
    return t;
  };

  const refine = (
    t: Arena,
    from: Point,
    to: Point,
    start: Point,
    far: number,
    o: SlopeAimOptions,
  ): SlopeAim => {
    const carry = o.carry ?? 0;
    const near = o.near ?? t.radius / 4;
    const d = slopeLen(to[0] - from[0], to[1] - from[1]) || 1;
    const want = slopeUnit(to[0] - from[0], to[1] - from[1]);
    let u = start;
    let reach = far;
    let cost = 0;
    let best: SlopeAim = {
      shot: toShot(u[0], u[1], t.powerFor(reach) / 1000),
      miss: Infinity,
      cost,
    };
    for (let i = 0; i < (o.tries ?? 4); i++) {
      const shot = toShot(u[0], u[1], t.powerFor(Math.max(1, reach)) / 1000);
      const roll = t.roll([from], 0, shot, { record: true });
      cost += roll.cost;
      const p = nearest(roll, to, carry <= 0);
      const miss = slopeLen(p[0] - to[0], p[1] - to[1]);
      if (miss < best.miss) best = { shot, miss, cost };
      if (miss <= near) break;
      const got = slopeLen(p[0] - from[0], p[1] - from[1]);
      if (got < 1) {
        reach += d / 2;
        continue;
      }
      const went = slopeUnit(p[0] - from[0], p[1] - from[1]);
      u = turnBy(u, went, want);
      const along = got * (went[0] * want[0] + went[1] * want[1]);
      if (carry <= 0) reach = clampTo(reach + (d - along), 10, t.reach);
      else if (along < d - near) reach = Math.min(t.reach, reach + (d - along) * 1.5 + 20);
    }
    best.cost = cost;
    return best;
  };

  const aim = (table: Arena, from: Point, to: Point, o: SlopeAimOptions = {}): SlopeAim => {
    const d = slopeLen(to[0] - from[0], to[1] - from[1]);
    const u = slopeUnit(to[0] - from[0], to[1] - from[1]);
    const far = d + (o.carry ?? 0);
    const end: Point = [from[0] + u[0] * far, from[1] + u[1] * far];
    if (d < 1 || !crosses(from, end, table.radius))
      return {
        shot: toShot(u[0], u[1], table.powerFor(Math.max(1, far)) / 1000),
        miss: 0,
        cost: 0,
      };
    return refine(bare(table), from, to, u, far, o);
  };

  const bank = (table: Arena, from: Point, to: Point, o: SlopeAimOptions = {}): SlopeAim => {
    const d = slopeLen(to[0] - from[0], to[1] - from[1]);
    const u = slopeUnit(to[0] - from[0], to[1] - from[1]);
    const carry = Math.max(o.carry ?? 0, table.radius * 3);
    const near = o.near ?? table.radius;
    let cost = 0;
    const far = d * 1.1 + carry;
    let best: SlopeAim = {
      shot: toShot(u[0], u[1], table.powerFor(far) / 1000),
      miss: Infinity,
      cost,
    };
    // Softer shots bend more, so they are tried first.
    for (let i = 0; i < 2 * FAN.length && best.miss > near; i++) {
      const k = FAN[i % FAN.length];
      const v = slopeUnit(u[0] - u[1] * k, u[1] + u[0] * k);
      const end: Point = [from[0] + v[0] * d, from[1] + v[1] * d];
      if (!crosses(from, end)) continue;
      const reach = d * (i < FAN.length ? 1 : 1.35) + carry;
      const shot = toShot(v[0], v[1], table.powerFor(reach) / 1000);
      const roll = table.roll([from], 0, shot, { record: true });
      cost += roll.cost;
      const p = nearest(roll, to, false);
      const miss = slopeLen(p[0] - to[0], p[1] - to[1]);
      let got: SlopeAim = { shot, miss, cost };
      if (miss > near && miss < d * 0.35) {
        got = refine(table, from, to, v, reach, { carry, near, tries: o.tries ?? 3 });
        cost += got.cost;
      }
      if (got.miss < best.miss) best = got;
    }
    return { ...best, cost };
  };

  const path = (
    table: Arena,
    spots: readonly (Point | null)[],
    body: number,
    shot: Shot,
  ): SlopePath => {
    const roll = table.roll(spots, body, shot, { record: true });
    const { frames, rate } = roll.track!;
    const first = roll.hits.find((h) => h.body === body || h.other === body);
    const last = first
      ? Math.min(frames.length - 1, Math.floor(first.t * rate + 1e-6))
      : frames.length - 1;
    const at = (i: number, b = body): Point => [frames[i][b * 2], frames[i][b * 2 + 1]];
    const points: Point[] = [at(0)];
    let length = 0;
    let kept = points[0];
    for (let i = 1; i <= last; i++) {
      const p = at(i);
      if (Number.isNaN(p[0])) break;
      const q = at(i - 1);
      length += slopeLen(p[0] - q[0], p[1] - q[1]);
      if (i === last || slopeLen(p[0] - kept[0], p[1] - kept[1]) >= table.radius / 2) {
        points.push(p);
        kept = p;
      }
    }
    let other = -1;
    let normal: Point = [0, 0];
    if (first) {
      other = first.body === body ? first.other : first.body;
      const p = points[points.length - 1];
      const q = at(Math.max(0, last - 1));
      let [vx, vy] = [p[0] - q[0], p[1] - q[1]];
      if (vx === 0 && vy === 0) [vx, vy] = [shot.x, shot.y];
      const c = table.cast(spots, body, vx, vy, p);
      if (other >= 0) {
        const o = spots[other] ?? at(last, other);
        normal = slopeUnit(c.at[0] - o[0], c.at[1] - o[1]);
      } else normal = c.normal;
      if (c.distance < table.radius * 3) {
        points.push(c.at);
        length += c.distance;
      }
    }
    return { points, length, body: other, hit: !!first, normal };
  };

  return {
    slopes: list,
    zones,
    at: (x, y) => find(x, y)?.s ?? null,
    pull,
    crosses,
    over,
    aim,
    bank,
    path,
  };
}
