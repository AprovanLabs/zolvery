// An open landscape: meadow crossed by one river with bridges, and slow bogs.
import {
  alongPath,
  distanceToPath,
  inPolygon,
  type Point,
  pathLength,
  type Reached,
  type ReachGround,
  reachFrom,
  roundCorners,
  type Wall,
} from 'zolvery';

/** Side of the square map. */
export const SIZE = 400;
export const RIVER = 26;
/** Width of a bridge along the river. */
export const BRIDGE = 26;
/** How many times longer bog takes to cross than meadow. */
export const BOG = 3;
/** Map units walked in one minute on meadow. */
export const PACE = 20;

/** The few numbers a landscape is drawn from. */
export interface Land {
  /** Bends of the river. Its first and last points lie on opposite edges. */
  river: Point[];
  /** Where bridges cross, as a share of the river's length in hundredths. */
  bridges: number[];
  /** Corners of each bog. */
  bogs: Point[][];
}

export interface Crossing {
  at: Point;
  /** Unit direction of the river there. */
  along: Point;
}

export interface Ground {
  /** The middle line of the river, running past both edges. */
  river: Point[];
  bridges: Crossing[];
  bogs: Point[][];
  reach: ReachGround;
}

const unit = (a: Point, b: Point): Point => {
  const l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
  return [(b[0] - a[0]) / l, (b[1] - a[1]) / l];
};
const beyond = (from: Point, to: Point, by: number): Point => {
  const [x, y] = unit(from, to);
  return [to[0] + x * by, to[1] + y * by];
};

export function groundOf(land: Land): Ground {
  const line = roundCorners(land.river, 70, { closed: false, steps: 5 });
  const total = pathLength(line);
  const bridges = land.bridges.map((share): Crossing => {
    const u = share / 100;
    return {
      at: alongPath(line, u),
      along: unit(alongPath(line, u - 12 / total), alongPath(line, u + 12 / total)),
    };
  });

  // The river is a wall along its middle, opened at each bridge.
  const radius = RIVER / 2 + 2;
  const gap = radius + 8;
  const n = line.length;
  const river = [beyond(line[1], line[0], 40), ...line, beyond(line[n - 2], line[n - 1], 40)];
  const cuts = land.bridges.map((s) => (s / 100) * total + 40).sort((a, b) => a - b);
  const whole = pathLength(river);
  const walls: Wall[] = [];
  let from = 0;
  const stops: number[] = [0];
  for (let i = 1; i < river.length; i++)
    stops.push(
      stops[i - 1] + Math.hypot(river[i][0] - river[i - 1][0], river[i][1] - river[i - 1][1]),
    );
  const at = (d: number) => alongPath(river, d / whole);
  for (const cut of [...cuts, whole + gap]) {
    const to = cut - gap;
    const part = [at(from)];
    for (let i = 1; i < river.length; i++)
      if (stops[i] > from && stops[i] < to) part.push(river[i]);
    part.push(at(to));
    for (let i = 1; i < part.length; i++) walls.push({ from: part[i - 1], to: part[i] });
    from = cut + gap;
  }

  const bogs = land.bogs.map((b) => roundCorners(b, 60, { steps: 4 }));
  return {
    river,
    bridges,
    bogs,
    reach: {
      outline: [
        [0, 0],
        [SIZE, 0],
        [SIZE, SIZE],
        [0, SIZE],
      ],
      walls,
      slow: bogs.map((outline) => ({ outline, cost: BOG })),
      radius,
      cell: 8,
    },
  };
}

export const inBog = (g: Ground, p: Point) => g.bogs.some((b) => inPolygon(b, p[0], p[1]));

export const toRiver = (g: Ground, p: Point) => distanceToPath(p, g.river, false);

const turn = (p: Point, q: Point, r: Point) =>
  (q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0]);

/** Where the straight line from `a` to `b` crosses the river. */
function crossings(g: Ground, a: Point, b: Point): Point[] {
  const out: Point[] = [];
  for (let i = 1; i < g.river.length; i++) {
    const p = g.river[i - 1];
    const q = g.river[i];
    const u = turn(p, q, a);
    const v = turn(p, q, b);
    if (u > 0 !== v > 0 && turn(a, b, p) > 0 !== turn(a, b, q) > 0) {
      const k = u / (u - v);
      out.push([a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k]);
    }
  }
  return out;
}

/** Whether two places stand on opposite banks. */
export const across = (g: Ground, a: Point, b: Point) => crossings(g, a, b).length % 2 === 1;

/** Minutes of daylight a walk takes. */
export const minutes = (got: Reached, p: Point) => Math.max(1, Math.round(got.distance(p) / PACE));

/** Finds the way between any two stops, measuring from each stop once. */
export function ways(g: Ground, stops: readonly Point[]) {
  const from: (Reached | undefined)[] = [];
  const known = new Map<number, Point[]>();
  return (a: number, b: number): Point[] => {
    const [i, j] = a < b ? [a, b] : [b, a];
    const key = i * 16 + j;
    let way = known.get(key);
    if (!way) {
      from[i] ??= reachFrom(g.reach, stops[i]);
      const raw = from[i]!.route(stops[j]);
      way = raw.length
        ? skirt(
            g,
            overBridges(g, raw),
            stops.filter((_, k) => k !== i && k !== j),
          )
        : [stops[i], stops[j]];
      known.set(key, way);
    }
    return a < b ? way : way.slice().reverse();
  };
}

const apart = (a: Point, b: Point) => Math.hypot(a[0] - b[0], a[1] - b[1]);

/** Bends a drawn way around the stops it passes, so it never seems to visit them. */
function skirt(g: Ground, way: readonly Point[], others: readonly Point[]): Point[] {
  const R = 30;
  const SPAN = 64;
  let out = way.slice();
  for (const [x, y] of others) {
    // The middle of what is drawn for a stop.
    const o: Point = [x, y - 4];
    if (distanceToPath(o, out, false) >= R) continue;
    const total = pathLength(out);
    const n = Math.max(2, Math.ceil(total / 8));
    const gap = total / n;
    const pts = Array.from({ length: n + 1 }, (_, i) =>
      i === 0 ? out[0] : i === n ? out[out.length - 1] : alongPath(out, i / n),
    );
    let near = 0;
    for (let i = 1; i <= n; i++) if (apart(pts[i], o) < apart(pts[near], o)) near = i;
    const [ux, uy] = unit(pts[Math.max(0, near - 2)], pts[Math.min(n, near + 2)]);
    const c = pts[near];
    const off = (c[0] - o[0]) * -uy + (c[1] - o[1]) * ux;
    const fits = (s: number) => {
      const p: Point = [o[0] - uy * s * R, o[1] + ux * s * R];
      return (
        p[0] > 8 &&
        p[1] > 8 &&
        p[0] < SIZE - 8 &&
        p[1] < SIZE - 8 &&
        toRiver(g, p) > RIVER / 2 + 6 &&
        !across(g, c, p)
      );
    };
    const s = [off < 0 ? -1 : 1, off < 0 ? 1 : -1].find(fits);
    if (!s) continue;
    // Ease off before either end and before the river.
    const room = (dir: number) => {
      for (let i = near; i >= 0 && i <= n; i += dir) {
        const d = Math.abs(i - near) * gap;
        if (d >= SPAN) return SPAN;
        if (toRiver(g, pts[i]) < RIVER / 2 + 14) return d;
      }
      return (dir < 0 ? near : n - near) * gap;
    };
    const before = room(-1);
    const after = room(1);
    if (before < 12 || after < 12) continue;
    const push = (R - off * s) * s;
    out = pts.map((p, i): Point => {
      const d = Math.abs(i - near) * gap;
      const span = i < near ? before : after;
      if (d >= span) return p;
      const k = (0.5 + 0.5 * Math.cos((Math.PI * d) / span)) * push;
      return [p[0] - uy * k, p[1] + ux * k];
    });
  }
  return out;
}

/** Leads a drawn way straight across the middle of each bridge it takes. */
function overBridges(g: Ground, way: readonly Point[]): Point[] {
  let out = way.slice();
  const reach = RIVER / 2 + 14;
  for (const { at, along } of g.bridges) {
    const [nx, ny] = [-along[1], along[0]];
    const side = (p: Point) => (p[0] - at[0]) * nx + (p[1] - at[1]) * ny;
    const i = out.findIndex(
      (b, k) => k > 0 && crossings(g, out[k - 1], b).some((c) => apart(c, at) < 40),
    );
    if (i < 0) continue;
    let lo = i - 1;
    while (lo > 0 && apart(out[lo], at) < reach + 16) lo--;
    let hi = i;
    while (hi < out.length - 1 && apart(out[hi], at) < reach + 16) hi++;
    const dir = side(out[lo]) < side(out[hi]) ? -1 : 1;
    const end = (d: number): Point => [at[0] + nx * d * reach, at[1] + ny * d * reach];
    out = [...out.slice(0, lo + 1), end(dir), at, end(-dir), ...out.slice(hi)];
  }
  return out;
}
