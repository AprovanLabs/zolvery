// The shape of the table. The lower half never changes; the seed generates an
// upper half with its own frame, bumpers, and targets.
import {
  type Arena,
  arena,
  distanceToPath,
  generate,
  inPolygon,
  mirrorHalf,
  outlineWalls,
  type Point,
  type Random,
  randomPoint,
  reachFrom,
  roundCorners,
  scatter,
  splitEdge,
  type Wall,
} from 'zolvery';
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

/** A generated upper half, kept in state. */
export interface Plan {
  /** The upper frame, clockwise from the lower left. */
  frame: Point[];
  /** Indexes of the frame's edges that are targets. */
  targets: number[];
  bumpers: Point[];
}

const CROWN = 16;
/** Narrowest gap left around a bumper. */
const ROOM = 34;
const BUMPERS = 3;
const LOWEST = 285;

/** One side of the upper frame, drawn on the left. */
interface Side {
  /** Corners from the side wall up to the top. */
  corners: Point[];
  cuts: number[];
  /** Targets on the edge after each corner. */
  banks: number[];
}

const dist = (a: Point, b: Point) => {
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  return Math.sqrt(dx * dx + dy * dy);
};

/** A slanted bank long enough for `n` targets, rising from `a`. */
function bank(random: Random, a: Point, n: number, lean: number): Point {
  const each = n === 1 ? random.int(58, 72) : random.int(46, 54);
  const rise = Math.round((each * n) / Math.sqrt(1 + lean * lean));
  return [a[0] + Math.round(rise * lean), a[1] - rise];
}
const leanOf = (random: Random, lo: number, hi: number) => random.int(lo, hi) / 100;

/** Lays out one side holding `n` targets and ending at `top`. */
function sideOf(random: Random, n: number, top: Point, kind: number): Side {
  const y = random.int(285, 330);
  if (kind === 1 && n === 2) {
    // Two banks with a straight stretch between.
    const a: Point = [0, y + 10];
    const b = bank(random, a, 1, leanOf(random, 45, 75));
    const c: Point = [b[0], b[1] - random.int(20, 50)];
    const d = bank(random, c, 1, leanOf(random, 45, 80));
    return {
      corners: [a, b, c, d, [d[0], CROWN], top],
      cuts: [0, 0, 0, 0, 200, 0],
      banks: [1, 0, 1, 0, 0],
    };
  }
  if (kind === 2) {
    // A bank high up, above a straight wall.
    const lean = leanOf(random, 60, 100);
    const probe = bank(random, [0, 0], n, lean);
    const rise = -probe[1];
    const a: Point = [0, random.int(150, 190) + rise];
    const b: Point = [probe[0], a[1] - rise];
    return {
      corners: [[0, 330], a, b, [b[0] + random.int(0, 20), CROWN], top],
      cuts: [0, 0, 0, 200, 0],
      banks: [0, n, 0, 0],
    };
  }
  const a: Point = [0, y];
  const b = bank(random, a, n, leanOf(random, 35, 65));
  const lean = (b[0] - a[0]) / (a[1] - b[1]);
  const k = random.int(30, 100) / 100;
  const c: Point = [Math.round(b[0] + (b[1] - CROWN) * lean * k), CROWN];
  return { corners: [a, b, c, top], cuts: [0, 0, random.int(90, 220), 0], banks: [n, 0, 0] };
}

/** Builds the frame from two sides. */
function frameOf(left: Side, right: Side, across: number, wedge: Point[] = []) {
  const corners = [...left.corners, ...wedge, ...right.corners.slice().reverse().map(mirror)];
  const cuts = [...left.cuts, ...wedge.map(() => 0), ...right.cuts.slice().reverse()];
  const banks = [...left.banks, across, ...wedge.map(() => 0), ...right.banks.slice().reverse()];
  const frame: Point[] = [];
  const targets: number[] = [];
  for (let i = 0; i + 1 < corners.length; i++) {
    const a = corners[i];
    const b = corners[i + 1];
    if (banks[i]) {
      const pts = splitEdge(a, b, banks[i]).map(round);
      if (!frame.length) frame.push(pts[0]);
      for (const p of pts.slice(1)) {
        targets.push(frame.length - 1);
        frame.push(p);
      }
    } else if (cuts[i + 1]) {
      // Corners are rounded one at a time so banks keep their full length.
      const c = corners[i + 2];
      const arc = roundCorners([a, b, c], cuts[i + 1], { closed: false, steps: 8 }).map(round);
      if (!frame.length) frame.push(arc[0]);
      for (const p of arc.slice(1)) frame.push(p);
      i++;
    } else {
      if (!frame.length) frame.push(a);
      frame.push(b);
    }
  }
  return { frame, targets };
}

/** Whether a side's crown has room and every edge leans inward. */
function sound(s: Side) {
  const c = s.corners;
  const top = c[c.length - 1];
  const bend = c[c.length - 2];
  const below = c[c.length - 3];
  return bend[0] >= below[0] && top[0] - bend[0] >= 30 && below[1] - CROWN >= 70;
}

function faceOf(a: Point, b: Point): Point {
  const d = dist(a, b);
  // The frame runs clockwise, so the inside is on the right.
  return [(a[1] - b[1]) / d, (b[0] - a[0]) / d];
}

/** Bumper arrangements around a middle, as offsets. */
function formation(random: Random): Point[] {
  const w = random.int(46, 80);
  const h = random.int(70, 110);
  const kind = random.int(0, 5);
  if (kind === 0)
    return [
      [-w, -h / 2],
      [w, -h / 2],
      [0, h / 2],
    ];
  if (kind === 1)
    return [
      [0, -h / 2],
      [-w, h / 2],
      [w, h / 2],
    ];
  if (kind === 2) {
    const s = random.int(0, 1) ? 1 : -1;
    const z = random.int(36, 56) * s;
    const v = random.int(64, 80);
    return [
      [-z, -v],
      [z, 0],
      [-z, v],
    ];
  }
  if (kind === 3) {
    const s = random.int(0, 1) ? 1 : -1;
    const v = random.int(60, 75);
    const z = random.int(55, 70);
    return [
      [-z * s, v],
      [0, 0],
      [z * s, -v],
    ];
  }
  if (kind === 4) {
    const z = random.int(84, 100);
    const v = random.int(-50, 50);
    return [
      [-z, v / 2],
      [0, -v / 2],
      [z, v / 2],
    ];
  }
  return [];
}

const SPLITS = [
  [2, 1, 2],
  [2, 1, 2],
  [2, 1, 2],
  [1, 3, 1],
  [2, 2, 1],
  [1, 2, 2],
  [2, 0, 3],
  [3, 0, 2],
];

function attempt(random: Random): Plan | null {
  const [nl, nt, nr] = random.pick(SPLITS);
  const split = nt === 0;
  const half = split
    ? random.int(50, 62)
    : nt === 0
      ? random.int(10, 40)
      : nt === 1
        ? random.int(32, 44)
        : nt * random.int(25, 28);
  const even = nl === nr && random.next() < 0.7;
  const shift = even ? 0 : random.int(-30, 30) / (split ? 2 : 1);
  const kind = random.int(0, 2);
  const left = sideOf(random, nl, [MID + shift - half, CROWN], kind);
  const right = even ? left : sideOf(random, nr, [MID - shift - half, CROWN], random.int(0, 2));
  if (!sound(left) || !sound(right)) return null;
  const x = MID + shift;
  // A wedge hanging from the top splits the crown in two.
  const wedge = split
    ? roundCorners(
        [
          [x - half, CROWN],
          ...mirrorHalf(
            [
              [x - 22, CROWN],
              [x, CROWN + random.int(80, 110)],
            ],
            x,
          ),
          [x + half, CROWN],
        ],
        [0, 22, 5, 22, 0],
        { closed: false, steps: 4 },
      )
        .slice(1, -1)
        .map(round)
    : [];
  const { frame, targets } = frameOf(left, right, nt, wedge);
  const fits = (p: Point) =>
    p[1] <= LOWEST &&
    p[1] > CROWN &&
    inPolygon(frame, p[0], p[1]) &&
    distanceToPath(p, frame, false) >= BUMPER + ROOM;
  const gap = 2 * BUMPER + ROOM;
  const shape = formation(random);
  let bumpers: Point[] = [];
  if (shape.length) {
    for (let i = 0; i < 20 && !bumpers.length; i++) {
      const c = randomPoint(random, [MID - 30, 130, MID + 30, 240]);
      const set = shape.map((o) => round([c[0] + o[0], c[1] + o[1]]));
      const ok = set.every((p, j) => fits(p) && set.every((q, k) => k <= j || dist(p, q) >= gap));
      if (ok) bumpers = set;
    }
  }
  if (!bumpers.length) {
    bumpers = scatter(random, BUMPERS, {
      from: (r) => randomPoint(r, [70, 90, W - 70, LOWEST]),
      gap: gap + 6,
      fits,
    });
    if (bumpers.length < BUMPERS) return null;
  }
  return { frame, targets, bumpers };
}

/** Where shots leave the flippers. */
const SHOTS: Point[] = [
  [150, 500],
  [W - 150, 500],
];

/** Whether a ball shot from `s` can strike the target head on. */
function open(plan: Plan, i: number, s: Point) {
  const a = plan.frame[i];
  const b = plan.frame[i + 1];
  const [fx, fy] = faceOf(a, b);
  const m: Point = [(a[0] + b[0]) / 2 + fx * R, (a[1] + b[1]) / 2 + fy * R];
  const d = dist(m, s);
  // Too shallow an angle glances off.
  if (((s[0] - m[0]) * fx + (s[1] - m[1]) * fy) / d < 0.3) return false;
  return plan.bumpers.every((p) => distanceToPath(p, [s, m], false) > BUMPER + R * 0.5);
}

/** How many targets can be hit straight from a flipper. */
const aimable = (plan: Plan) =>
  plan.targets.filter((i) => SHOTS.some((s) => open(plan, i, s))).length;

/** Whether every target can be reached and no ground is shut off. */
export function playable(plan: Plan): boolean {
  if (plan.targets.length !== TARGETS || aimable(plan) < 4) return false;
  const f = plan.frame;
  const floor = 380;
  const outline: Point[] = [[0, floor], ...f, [W, floor]];
  const got = reachFrom(
    { outline, posts: plan.bumpers.map((at) => ({ at, r: BUMPER })), radius: R + 2 },
    [MID, floor - 30],
  );
  if (got.share < 0.99) return false;
  return plan.targets.every((i) => {
    const a = f[i];
    const b = f[i + 1];
    const [fx, fy] = faceOf(a, b);
    return got.has([(a[0] + b[0]) / 2 + fx * 16, (a[1] + b[1]) / 2 + fy * 16], 14);
  });
}

const SPARE: Side = {
  corners: [
    [0, 300],
    [40, 200],
    [70, CROWN],
    [MID - 36, CROWN],
  ],
  cuts: [0, 0, 160, 0],
  banks: [2, 0, 0],
};
/** A plain table for when no generated one is playable. */
export const spare = (): Plan => ({
  ...frameOf(SPARE, SPARE, 1),
  bumpers: [
    [144, 180],
    [256, 180],
    [200, 262],
  ],
});

/** A new table for this seed. */
export const makePlan = (random: Random): Plan =>
  generate(random, { make: attempt, playable, tries: 40, fallback: spare });

function build(plan: Plan): Table {
  const walls: Wall[] = [];
  const roles: number[] = [];
  const targets: Target[] = [];
  const add = (from: Point, to: Point, role = -1) => {
    walls.push({ from, to });
    roles.push(role);
  };
  const frame = [...GUIDE.slice().reverse(), ...plan.frame, ...GUIDE.map(mirror)];
  for (let i = 0; i + 1 < frame.length; i++) {
    const a = frame[i];
    const b = frame[i + 1];
    if (plan.targets.includes(i - GUIDE.length)) {
      add(a, b, targets.length);
      targets.push({ from: a, to: b, face: faceOf(a, b) });
    } else add(a, b);
  }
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
    frame,
    bumpers: plan.bumpers,
    targets,
    roles,
  };
}

// The last few tables built, since each replay chunk hands over a fresh copy.
const built: { key: string; plan: Plan; table: Table }[] = [];
/** The table for a plan, built on first use. */
export function tableOf(plan: Plan): Table {
  for (const b of built) if (b.plan === plan) return b.table;
  const key = JSON.stringify(plan);
  for (const b of built)
    if (b.key === key) {
      b.plan = plan;
      return b.table;
    }
  const table = build(plan);
  built.unshift({ key, plan, table });
  if (built.length > 4) built.pop();
  return table;
}
