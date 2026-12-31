// The shape of the table. The lower half never changes; the seed picks one of
// several upper halves, each with its own bumpers and targets.
import { type Arena, arena, outlineWalls, type Point, type Wall } from 'zolvery';
import { type Flipper, flipper, upper } from './flipper';

export const W = 400;
export const H = 600;
export const R = 11;
export const MID = W / 2;

const round = (p: readonly number[]): Point => [
  Math.round(p[0] * 10) / 10,
  Math.round(p[1] * 10) / 10,
];
const mirror = (p: Point): Point => round([W - p[0], p[1]]);

const PIVOT: Point = [112, 520];
const SHAPE = { length: 64, base: 10, tip: 6, rest: 30, raised: 26 };

export const FLIPPERS: Flipper[] = [
  flipper({ ...SHAPE, pivot: PIVOT, side: 1 }),
  flipper({ ...SHAPE, pivot: mirror(PIVOT), side: -1 }),
];

// The guide meets the top of the resting flipper, so the ball rolls straight on.
const [gx, gy] = FLIPPERS[0].dirs[0];
const [ux, uy] = upper(FLIPPERS[0], 0);
const LIP = round([PIVOT[0] + ux * SHAPE.base, PIVOT[1] + uy * SHAPE.base]);
const guideY = (x: number) => LIP[1] + ((x - LIP[0]) * gy) / gx;

/** The left guide, from the side wall to the flipper and down out of play. */
const GUIDE: Point[] = [round([0, guideY(0)]), LIP, PIVOT, [PIVOT[0] + 18, H + 20]];

/** The left slingshot. Its first edge, from the top to the inner corner, kicks. */
const LANE = 46;
const SLING: Point[] = [
  [38, 380],
  round([100, guideY(100) - LANE]),
  round([38, guideY(38) - LANE]),
];
export const SLINGS = [SLING, SLING.map(mirror)];

/** Where a new ball waits, in the channel beside a slingshot. */
export const SERVES: Point[] = [
  [19, 410],
  [W - 19, 410],
];

export const BUMPER = 23;
export const TARGETS = 5;

export interface Target {
  from: Point;
  to: Point;
  /** Unit direction the face looks. */
  face: Point;
}

export interface Table {
  arena: Arena;
  /** The frame, from below the left flipper over the top to below the right. */
  frame: Point[];
  bumpers: Point[];
  targets: Target[];
  /** What each wall of the arena is: a target, 100 + a sling, or -1. */
  roles: number[];
}

interface Plan {
  /** Where the left shoulder starts and ends. */
  from: Point;
  to: Point;
  /** Half the width of the flat top. */
  top: number;
  /** Targets on each shoulder and across the top. */
  each: number;
  across: number;
  bumpers: Point[];
}

const at = (list: number[][]): Point[] => list.map(([x, y]) => [MID + x, y]);
const CROWN = 16;

// Every plan has five targets, keeps gaps wider than a ball, and has no ledge
// a ball can rest on.
const PLANS: Plan[] = [
  {
    from: [0, 300],
    to: [36, 200],
    top: 34,
    each: 2,
    across: 1,
    bumpers: at([
      [-56, 180],
      [56, 180],
      [0, 262],
    ]),
  },
  {
    from: [0, 300],
    to: [46, 204],
    top: 36,
    each: 2,
    across: 1,
    bumpers: at([
      [0, 125],
      [-62, 240],
      [62, 240],
    ]),
  },
  {
    from: [0, 290],
    to: [28, 226],
    top: 84,
    each: 1,
    across: 3,
    bumpers: at([
      [-64, 170],
      [64, 170],
      [0, 250],
    ]),
  },
  {
    from: [0, 310],
    to: [42, 214],
    top: 36,
    each: 2,
    across: 1,
    bumpers: at([
      [-44, 150],
      [54, 210],
      [-44, 270],
    ]),
  },
  {
    from: [0, 290],
    to: [44, 196],
    top: 40,
    each: 2,
    across: 1,
    bumpers: at([
      [0, 120],
      [-50, 200],
      [50, 200],
    ]),
  },
];

/** A curve that carries on from the shoulder up to the flat top. */
function crownOf({ from, to, top }: Plan): Point[] {
  const end: Point = [MID - top, CROWN];
  const rise = to[1] - CROWN;
  const lean = (from[1] - to[1]) / (to[0] - from[0]);
  const up = rise * 0.75;
  const c1: Point = [to[0] + up / lean, to[1] - up];
  const c2: Point = [end[0] - (end[0] - to[0]) * 0.8, CROWN];
  const out: Point[] = [to];
  for (let i = 1; i <= 10; i++) {
    const u = i / 10;
    const v = 1 - u;
    const k = [v * v * v, 3 * v * v * u, 3 * v * u * u, u * u * u];
    const mix = (j: number) => k[0] * to[j] + k[1] * c1[j] + k[2] * c2[j] + k[3] * end[j];
    out.push(round([mix(0), mix(1)]));
  }
  return out;
}

export const PLAN_COUNT = PLANS.length;

function build(plan: Plan): Table {
  const walls: Wall[] = [];
  const roles: number[] = [];
  const targets: Target[] = [];
  const add = (from: Point, to: Point, role = -1) => {
    walls.push({ from, to });
    roles.push(role);
  };
  const edge = (a: Point, b: Point, n = 0) => {
    if (!n) return add(a, b);
    const dx = b[0] - a[0];
    const dy = b[1] - a[1];
    const len = Math.sqrt(dx * dx + dy * dy);
    // The frame runs clockwise, so the inside is on the right.
    const face: Point = [-dy / len, dx / len];
    const cut = (i: number) =>
      i === 0 ? a : i === n ? b : round([a[0] + (dx * i) / n, a[1] + (dy * i) / n]);
    for (let i = 0; i < n; i++) {
      add(cut(i), cut(i + 1), targets.length);
      targets.push({ from: cut(i), to: cut(i + 1), face });
    }
  };
  const h = [plan.from, ...crownOf(plan)];
  const low = GUIDE.slice().reverse();
  const high = GUIDE.map(mirror);
  for (const w of outlineWalls(low, false)) add(w.from, w.to);
  add(GUIDE[0], h[0]);
  for (let i = 0; i + 1 < h.length; i++) edge(h[i], h[i + 1], i ? 0 : plan.each);
  edge(h[h.length - 1], mirror(h[h.length - 1]), plan.across);
  for (let i = h.length - 2; i >= 0; i--) edge(mirror(h[i + 1]), mirror(h[i]), i ? 0 : plan.each);
  add(mirror(h[0]), high[0]);
  for (const w of outlineWalls(high, false)) add(w.from, w.to);
  SLINGS.forEach((s, i) => {
    outlineWalls(s).forEach((w, k) => {
      add(w.from, w.to, k === 0 ? 100 + i : -1);
    });
  });
  return {
    arena: arena({
      width: W,
      height: H + 40,
      radius: R,
      edges: 'none',
      cushion: 0.45,
      walls,
      posts: plan.bumpers.map((p) => ({ at: p, r: BUMPER })),
    }),
    frame: [...low, ...h, ...h.slice().reverse().map(mirror), ...high],
    bumpers: plan.bumpers,
    targets,
    roles,
  };
}

const built: Table[] = [];
/** The table for one plan, built on first use. */
export const tableOf = (plan: number): Table => (built[plan] ??= build(PLANS[plan]));
