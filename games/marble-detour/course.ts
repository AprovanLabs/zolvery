// The board, the pieces, and how a marble runs through them.
import { arena, type Body, type Knock, type Point, type Post, refuse, type Wall } from 'zolvery';

export const W = 320;
export const H = 380;
/** Radius of the marble. */
export const R = 9;
/** Pieces snap to this spacing. */
export const STEP = 10;
export const MOST = 6;
/** Longest run in seconds. */
export const LONGEST = 8;
/** How near the marble's edge must come to a bell's center. */
const BELL = 15;
export const BUMPER = 15;
export const PEG = 9;
/** Half the width of the cup's mouth. */
export const CUP = 26;

const GRAVITY = 520;
const FASTEST = 420;
const DRAG = 0.15;

export const RAMP = 0;
export const BUMP = 1;
export const SPRING = 2;
export const NAMES = ['Ramp', 'Bumper', 'Spring'];

/** kind, x, y, turn. */
export type Piece = [kind: number, x: number, y: number, turn: number];

/** Half of each ramp, from its center to its right end. Turns 0-2 roll left, 3-5 roll right. */
const RAMPS: Point[] = [
  [24, -24],
  [30, -17],
  [33, -10],
  [33, 10],
  [30, 17],
  [24, 24],
];

/** Where each spring throws, as a launch speed. */
export const SPRINGS: Point[] = [
  [-200, -320],
  [-100, -380],
  [100, -380],
  [200, -320],
];

/** Half of each spring's pad, square to its throw. */
export const PADS: Point[] = [
  [21, 9],
  [22, 5],
  [22, -5],
  [21, -9],
];

export const TURNS = [RAMPS.length, 1, SPRINGS.length];

export type Course = {
  name: string;
  start: Point;
  cup: Point;
  bells: Point[];
  /** Fixed ledges: x1, y1, x2, y2. */
  ledges: number[][];
  pegs: Point[];
};

export type Run = {
  end: 'cup' | 'out' | 'stuck' | 'long';
  time: number;
  /** Second each bell rang, or -1. */
  bells: number[];
  /** Second each piece was first hit, or -1. */
  hits: number[];
  /** Second the marble last touched any piece, or 0. */
  left: number;
  /** Later hits worth showing: piece, second, in turn. */
  knocks: number[];
  track: number[];
  solved: boolean;
};

const len = (x: number, y: number) => Math.sqrt(x * x + y * y);

/** The two ends of a ramp or spring. */
export function ends(p: Piece): [Point, Point] {
  const [dx, dy] = (p[0] === RAMP ? RAMPS : PADS)[p[3]];
  return [
    [p[1] - dx, p[2] - dy],
    [p[1] + dx, p[2] + dy],
  ];
}

/** The outline of the cup, from its left lip to its right. */
function cupWalls([x, y]: Point): Point[] {
  return [
    [x - CUP, y - 8],
    [x - CUP + 6, y + 22],
    [x + CUP - 6, y + 22],
    [x + CUP, y - 8],
  ];
}

function slide(b: Body, kx: number, ky: number, ux: number, uy: number, pace: number) {
  // Land softly and settle toward one rolling pace, so a small change upstream
  // stays small downstream.
  const into = -(b.vx * kx + b.vy * ky);
  if (into > 0) {
    b.vx += into * kx;
    b.vy += into * ky;
  }
  if (ky > -0.3) return;
  // Along the surface touched, which curves around the ends.
  let tx = -ky;
  let ty = kx;
  if (tx * ux + ty * uy < 0) {
    tx = -tx;
    ty = -ty;
  }
  const along = b.vx * tx + b.vy * ty;
  const next = along + (pace - along) * (into > 60 ? 0.6 : 0.08);
  b.vx += (next - along) * tx;
  b.vy += (next - along) * ty;
}

/** Lets the marble fall through a course with these pieces. */
export function run(c: Course, pieces: readonly Piece[], until = LONGEST): Run {
  const walls: Wall[] = [];
  const owner: number[] = [];
  const downhill: Point[] = [];
  const wall = (from: Point, to: Point, who: number, bounce = 0.3) => {
    walls.push({ from, to, bounce });
    owner.push(who);
    let dx = to[0] - from[0];
    let dy = to[1] - from[1];
    if (dy < 0) {
      dx = -dx;
      dy = -dy;
    }
    const l = len(dx, dy);
    downhill.push([dx / l, dy / l]);
  };
  wall([0, -40], [0, H + 60], -1);
  wall([W, -40], [W, H + 60], -1);
  wall([0, 0], [W, 0], -1);
  const cup = cupWalls(c.cup);
  for (let i = 0; i < 3; i++) wall(cup[i], cup[i + 1], -1, 0.2);
  for (const l of c.ledges) wall([l[0], l[1]], [l[2], l[3]], -2);
  const posts: Post[] = c.pegs.map((at) => ({ at, r: PEG, bounce: 0.4 }));
  const postOwner = c.pegs.map(() => -1);
  pieces.forEach((p, i) => {
    if (p[0] === BUMP) {
      posts.push({ at: [p[1], p[2]], r: BUMPER });
      postOwner.push(i);
    } else {
      const [a, b] = ends(p);
      wall(a, b, i);
    }
  });
  const [cx, cy] = c.cup;
  const table = arena({
    width: W,
    height: H,
    radius: R,
    cushion: 0.3,
    edges: 'open',
    walls,
    posts,
    holes: [
      { at: [cx, cy + 4], r: 20 },
      { at: [cx - 13, cy + 4], r: 14 },
      { at: [cx + 13, cy + 4], r: 14 },
    ],
  });
  const hits = pieces.map(() => -1);
  const last = pieces.map(() => -1);
  const knocks: number[] = [];
  let left = 0;
  const note = (i: number, t: number) => {
    left = t;
    if (hits[i] < 0) hits[i] = t;
    if (t - last[i] > 0.25 && knocks.length < 48) knocks.push(i, t);
    last[i] = t;
  };
  const knock = (b: Body, k: Knock) => {
    const [kx, ky] = k.normal;
    if (k.kind === 'post') {
      const i = postOwner[k.index];
      if (i < 0) return false;
      note(i, k.t);
      // A kick of one strength, lifted a little, whatever speed came in.
      let ux = kx * 1.3;
      let uy = ky - 0.3;
      if (Math.abs(ux) < 0.3 && uy < 0) ux = (kx < 0 || (kx === 0 && b.vx < 0) ? -1 : 1) * 0.3;
      const l = len(ux, uy);
      ux /= l;
      uy /= l;
      b.vx = ux * 270;
      b.vy = uy * 270;
      return true;
    }
    if (k.kind !== 'wall') return false;
    const i = owner[k.index];
    if (i === -1) return false;
    if (i >= 0) note(i, k.t);
    if (i >= 0 && pieces[i][0] === SPRING) {
      const [sx, sy] = SPRINGS[pieces[i][3]];
      const l = len(sx, sy);
      if ((kx * sx + ky * sy) / l < 0.3) return false;
      b.vx = sx;
      b.vy = sy;
      return true;
    }
    const [ux, uy] = downhill[k.index];
    slide(b, kx, ky, ux, uy, 150 + 120 * uy);
    return true;
  };
  const d = table.drop(c.start, {
    gravity: GRAVITY,
    fastest: FASTEST,
    drag: DRAG,
    until,
    marks: c.bells.map((at) => ({ at, r: BELL })),
    knock,
  });
  const end =
    d.end === 'hole' ? 'cup' : d.end === 'out' ? 'out' : d.end === 'rest' ? 'stuck' : 'long';
  return {
    end,
    time: d.time,
    bells: d.marks,
    hits,
    left,
    knocks,
    track: d.track,
    solved: end === 'cup' && d.marks.every((t) => t >= 0),
  };
}

// Fitting pieces on the board

function gapTo(x: number, y: number, ax: number, ay: number, bx: number, by: number) {
  const dx = bx - ax;
  const dy = by - ay;
  const l = dx * dx + dy * dy;
  let k = l ? ((x - ax) * dx + (y - ay) * dy) / l : 0;
  k = Math.max(0, Math.min(1, k));
  return len(ax + dx * k - x, ay + dy * k - y);
}

const side = (ax: number, ay: number, bx: number, by: number, x: number, y: number) =>
  (bx - ax) * (y - ay) - (by - ay) * (x - ax);

/** A piece or obstacle as a thick segment. */
type Bar = [ax: number, ay: number, bx: number, by: number, r: number];

function barGap(a: Bar, b: Bar) {
  const s1 = side(a[0], a[1], a[2], a[3], b[0], b[1]);
  const s2 = side(a[0], a[1], a[2], a[3], b[2], b[3]);
  const s3 = side(b[0], b[1], b[2], b[3], a[0], a[1]);
  const s4 = side(b[0], b[1], b[2], b[3], a[2], a[3]);
  if (s1 * s2 < 0 && s3 * s4 < 0) return -1;
  return (
    Math.min(
      gapTo(a[0], a[1], b[0], b[1], b[2], b[3]),
      gapTo(a[2], a[3], b[0], b[1], b[2], b[3]),
      gapTo(b[0], b[1], a[0], a[1], a[2], a[3]),
      gapTo(b[2], b[3], a[0], a[1], a[2], a[3]),
    ) -
    a[4] -
    b[4]
  );
}

const dot = ([x, y]: Point, r: number): Bar => [x, y, x, y, r];

function barOf(p: Piece): Bar {
  if (p[0] === BUMP) return [p[1], p[2], p[1], p[2], BUMPER];
  const [a, b] = ends(p);
  return [a[0], a[1], b[0], b[1], p[0] === RAMP ? 4 : 6];
}

function fixedBars(c: Course): Bar[] {
  const [x, y] = c.cup;
  return [
    dot(c.start, 16),
    [x - 14, y + 6, x + 14, y + 6, 16],
    ...c.ledges.map((l): Bar => [l[0], l[1], l[2], l[3], 4]),
    ...c.pegs.map((p) => dot(p, PEG)),
  ];
}

/** Distance from a point to a piece's surface. */
export function reach(p: Piece, x: number, y: number) {
  const b = barOf(p);
  return gapTo(x, y, b[0], b[1], b[2], b[3]) - b[4];
}

function clear(p: Piece, bars: Bar[]) {
  const b = barOf(p);
  if (Math.min(b[0], b[2]) - b[4] < 4 || Math.max(b[0], b[2]) + b[4] > W - 4) return false;
  if (Math.min(b[1], b[3]) - b[4] < 8 || Math.max(b[1], b[3]) + b[4] > H - 8) return false;
  for (const o of bars) if (barGap(b, o) < 6) return false;
  return true;
}

const barsBut = (c: Course, pieces: readonly Piece[], skip: number) => [
  ...fixedBars(c),
  ...pieces.filter((_, i) => i !== skip).map(barOf),
];

/** Whether piece `p` fits beside the others, leaving out piece `skip`. */
export const fits = (c: Course, pieces: readonly Piece[], p: Piece, skip = -1) =>
  clear(p, barsBut(c, pieces, skip));

export const snap = (v: number) => Math.round(v / STEP) * STEP;

/** The free spot nearest `p`, within `rings` steps, or null. */
export function settle(
  c: Course,
  pieces: readonly Piece[],
  p: Piece,
  skip = -1,
  rings = 4,
): Piece | null {
  const bars = barsBut(c, pieces, skip);
  const x = Math.max(20, Math.min(W - 20, snap(p[1])));
  const y = Math.max(20, Math.min(H - 20, snap(p[2])));
  const at = (i: number, j: number): Piece => [p[0], x + i * STEP, y + j * STEP, p[3]];
  if (clear(at(0, 0), bars)) return at(0, 0);
  let best: Piece | null = null;
  let near = Infinity;
  for (let r = 1; r <= rings; r++) {
    if (r * r > near) break;
    for (let i = -r; i <= r; i++)
      for (let j = -r; j <= r; j++) {
        if (Math.max(Math.abs(i), Math.abs(j)) !== r) continue;
        const d = i * i + j * j;
        if (d >= near) continue;
        const q = at(i, j);
        if (clear(q, bars)) {
          best = q;
          near = d;
        }
      }
  }
  return best;
}

const whole = (v: unknown, lo: number, hi: number): v is number =>
  Number.isInteger(v) && (v as number) >= lo && (v as number) <= hi;

/** Checks pieces that came from a player. */
export function checkPieces(c: Course, value: unknown): Piece[] {
  if (!Array.isArray(value)) refuse('Place some pieces first');
  if (value.length > MOST) refuse(`A run takes at most ${MOST} pieces`);
  const out: Piece[] = [];
  for (const v of value) {
    if (
      !Array.isArray(v) ||
      v.length !== 4 ||
      !whole(v[0], 0, 2) ||
      !whole(v[1], 0, W) ||
      !whole(v[2], 0, H) ||
      v[1] % STEP ||
      v[2] % STEP ||
      !whole(v[3], 0, TURNS[v[0]] - 1)
    )
      refuse("That piece can't go there");
    const p: Piece = [v[0], v[1], v[2], v[3]];
    if (!fits(c, out, p)) refuse("That piece doesn't fit there");
    out.push(p);
  }
  return out;
}

/** The turn that mirrors this one. */
export function flipped(p: Piece): number {
  if (p[0] === RAMP) return 5 - p[3];
  if (p[0] === SPRING) return 3 - p[3];
  return 0;
}

/** A ramp turned to roll toward `dx`, keeping its slope. */
export function toward(p: Piece, dx: number): number {
  if (p[0] === RAMP) return p[3] >= 3 === dx >= 0 ? p[3] : 5 - p[3];
  if (p[0] === SPRING) {
    const wide = Math.abs(dx) > 120 ? 1 : 0;
    return dx < 0 ? 1 - wide : 2 + wide;
  }
  return 0;
}

/** Where the marble's center was at second `t`. */
export function spotAt(track: readonly number[], t: number): Point {
  for (let i = 3; i < track.length; i += 3)
    if (track[i] >= t) {
      const span = track[i] - track[i - 3];
      const k = span > 0 ? Math.max(0, (t - track[i - 3]) / span) : 1;
      return [
        track[i - 2] + (track[i + 1] - track[i - 2]) * k,
        track[i - 1] + (track[i + 2] - track[i - 1]) * k,
      ];
    }
  return [track[track.length - 2], track[track.length - 1]];
}

/** A piece of this kind set to catch a marble passing through `at`, aimed at `goal`. */
export function catching(kind: number, at: Point, goal: Point, turn?: number): Piece {
  const dx = goal[0] - at[0];
  const base: Piece = [kind, 0, 0, kind === RAMP ? 4 : 0];
  const t = turn ?? toward(base, dx);
  const dir = dx < 0 ? -1 : 1;
  if (kind === RAMP) {
    const right = t >= 3 ? 1 : -1;
    return [kind, snap(at[0] + right * 8), snap(at[1] + 14), t];
  }
  if (kind === BUMP) return [kind, snap(at[0] - dir * 13), snap(at[1] + 20), 0];
  return [kind, snap(at[0]), snap(at[1] + 12), t];
}

/** The next place the marble still has to reach. */
export function nextGoal(c: Course, r: Run, from: Point): Point {
  let best: Point = c.cup;
  let near = Infinity;
  c.bells.forEach((b, i) => {
    if (r.bells[i] >= 0) return;
    // Prefer bells below, which are easier to reach next.
    const d = len(b[0] - from[0], b[1] - from[1]) + (b[1] < from[1] - 40 ? 80 : 0);
    if (d < near) {
      near = d;
      best = b;
    }
  });
  return best;
}

/**
 * A sensible first spot for a new piece: on the path past the last piece the
 * marble uses, turned toward what it still has to reach.
 */
export function suggest(c: Course, pieces: readonly Piece[], r: Run, kind: number): Piece | null {
  const after = Math.min(r.left, Math.max(0, r.time - 0.3));
  const from = spotAt(r.track, after);
  const goal = nextGoal(c, r, from);
  // Catch the marble a little above the goal, or soon after the last piece.
  const want = Math.min(H - 80, kind === SPRING ? goal[1] + 80 : goal[1] - 30);
  let t = Math.min(r.time - 0.1, after + 0.45);
  for (let i = 0; i < r.track.length; i += 3) {
    if (r.track[i] < after + 0.2) continue;
    t = r.track[i];
    if (r.track[i + 2] >= want || t > after + 1.2) break;
  }
  // The first spot that catches the marble cleanly. Aiming it is left to the player.
  let spare: Piece | null = null;
  for (const shift of [0, 0.1, 0.2, -0.1, 0.3, 0.45, -0.2, 0.6]) {
    const at = spotAt(r.track, Math.max(0.15, Math.min(r.time - 0.05, t + shift)));
    const p = settle(c, pieces, catching(kind, at, nextGoal(c, r, at)), -1, 3);
    if (!p) continue;
    const next = run(c, [...pieces, p], 6);
    if (next.hits[pieces.length] < 0) continue;
    spare ??= p;
    if (next.end === 'stuck' || next.end === 'long') continue;
    if (r.hits.some((h, i) => h >= 0 && next.hits[i] < 0)) continue;
    return p;
  }
  return (
    spare ??
    settle(c, pieces, [kind, W / 2, H / 2, kind === RAMP ? 4 : kind === SPRING ? 2 : 0], -1, 20)
  );
}

// Packed courses: name|start|cup|bells|ledges|pegs|runs

const nums = (s: string) => (s ? s.split(',').map(Number) : []);
function groups(s: string, n: number): number[][] {
  const v = nums(s);
  const out: number[][] = [];
  for (let i = 0; i + n <= v.length; i += n) out.push(v.slice(i, i + n));
  return out;
}

export type Day = { course: Course; runs: Piece[][] };

export function pack({ course: c, runs }: Day): string {
  return [
    c.name,
    c.start.join(),
    c.cup.join(),
    c.bells.flat().join(),
    c.ledges.flat().join(),
    c.pegs.flat().join(),
    runs.map((r) => r.flat().join()).join(';'),
  ].join('|');
}

const isSpot = (p: unknown): p is Point =>
  Array.isArray(p) && p.length === 2 && whole(p[0], 0, W) && whole(p[1], 0, H);

/** Reads a packed course, refusing anything malformed. */
export function unpack(text: unknown): Day {
  const bad = (): never => {
    throw new Error('This board is unreadable');
  };
  if (typeof text !== 'string' || text.length > 2000) return bad();
  const f = text.split('|');
  if (f.length !== 7 || !f[0] || f[0].length > 40) return bad();
  const course: Course = {
    name: f[0],
    start: nums(f[1]) as Point,
    cup: nums(f[2]) as Point,
    bells: groups(f[3], 2) as Point[],
    ledges: groups(f[4], 4),
    pegs: groups(f[5], 2) as Point[],
  };
  if (
    !isSpot(course.start) ||
    !isSpot(course.cup) ||
    course.bells.length !== 3 ||
    !course.bells.every(isSpot) ||
    course.ledges.length > 4 ||
    !course.ledges.every((l) => isSpot([l[0], l[1]]) && isSpot([l[2], l[3]])) ||
    course.pegs.length > 6 ||
    !course.pegs.every(isSpot)
  )
    return bad();
  const runs = f[6].split(';').map((r) => {
    try {
      return checkPieces(course, groups(r, 4));
    } catch {
      return bad();
    }
  });
  if (!runs.length || runs.length > 6) return bad();
  return { course, runs };
}
