import {
  type Arena,
  arena,
  type Body,
  type Bump,
  type FlySetup,
  type Impact,
  type Point,
  type Post,
  type Roll,
  type RollSetup,
  type Shot,
  toShot,
  type Wall,
} from 'zolvery';

export const W = 600;
export const H = 490;
export const FLOOR = 420;
export const R = 15;
/** From the middle of the hoop to the middle of either side of the rim. */
export const RIM = 33;
export const RIM_R = 4;
export const HOOP_X = 500;
export const BOARD_X = HOOP_X + RIM + 10;
export const BOARD_UP = 110;
export const BOARD_DOWN = 26;
/** Height of the ball above the floor. */
export const REACH = 112;
export const GUARD_R = 13;
/** Where each spot is, nearest first. */
export const SPOTS = [320, 195, 65];
export const WORTH = [1, 2, 3];

const G = 1100;
export const RATE = 60;
const DT = 1 / RATE;
/** Farthest a full-power shot carries on level ground. */
const CARRY = 1400;
const LONGEST = 4.5;

export interface Court {
  name: string;
  /** y of the rim. */
  hoop: number;
  /** A defender: x and the y of the raised hands. */
  guard?: [number, number];
  /** A hanging beam: left, right, bottom. */
  beam?: [number, number, number];
  /** Lift of the surest arc from each spot. */
  lifts: [number, number, number];
  /** Percent of middling shots that drop from each spot. */
  odds: [number, number, number];
}

export const COURTS: Court[] = [
  { name: 'Open gym', hoop: 240, lifts: [70, 110, 120], odds: [95, 73, 54] },
  { name: 'High hoop', hoop: 205, lifts: [60, 90, 120], odds: [92, 72, 53] },
  { name: 'Low hoop', hoop: 270, lifts: [70, 110, 130], odds: [98, 75, 56] },
  {
    name: 'Paint patrol',
    hoop: 240,
    guard: [395, 210],
    lifts: [110, 110, 120],
    odds: [82, 73, 54],
  },
  { name: 'Zone defense', hoop: 245, guard: [262, 240], lifts: [80, 170, 130], odds: [94, 69, 56] },
  {
    name: 'Full-court press',
    hoop: 245,
    guard: [135, 255],
    lifts: [80, 110, 160],
    odds: [94, 73, 51],
  },
  {
    name: 'Low ceiling',
    hoop: 260,
    beam: [-20, 300, 140],
    lifts: [80, 100, 70],
    odds: [96, 72, 51],
  },
  { name: 'Rafters', hoop: 260, beam: [330, 430, 140], lifts: [80, 80, 70], odds: [96, 72, 50] },
  { name: 'Skyscraper', hoop: 215, guard: [400, 195], lifts: [100, 110, 120], odds: [82, 70, 53] },
  {
    name: 'Half-court trap',
    hoop: 220,
    guard: [262, 245],
    lifts: [80, 150, 120],
    odds: [91, 71, 56],
  },
];

export const handOf = (spot: number): Point => [SPOTS[spot], FLOOR - REACH];

export type Outcome = 'swish' | 'bank' | 'roll' | 'rim' | 'board' | 'block' | 'short' | 'long';

export interface Flight extends Roll {
  outcome: Outcome;
  made: boolean;
  /** Seconds until the outcome was known. */
  at: number;
}

const speedOf = (power: number) => Math.sqrt((G * CARRY * power) / 1000);

function launch(from: Point, s: Shot): Body {
  const len = Math.sqrt(s.x * s.x + s.y * s.y) || 1;
  const v = speedOf(s.power);
  return { x: from[0], y: from[1], vx: (s.x / len) * v, vy: (s.y / len) * v };
}

/** The shot from `from` that peaks `lift` above its higher end and drops through `to`. */
export function arcTo(from: Point, to: Point, lift: number): Shot {
  const top = Math.min(from[1], to[1]) - lift;
  const up = Math.sqrt(2 * G * (from[1] - top));
  const t = up / G + Math.sqrt((2 * (to[1] - top)) / G);
  const vx = (to[0] - from[0]) / t;
  // Each step adds gravity before moving, half a step ahead of the true arc.
  const vy = -(up + (G * DT) / 2);
  return toShot(vx, vy, (vx * vx + vy * vy) / (G * CARRY));
}

/** The surest shot from a spot. */
export const sureShot = (c: Court, spot: number) =>
  arcTo(handOf(spot), [HOOP_X + 2, c.hoop], c.lifts[spot]);

/** The span of power the controls cover from a spot. Longer shots get a wider, less forgiving span. */
export function rangeOf(c: Court, spot: number): [number, number] {
  const mid = sureShot(c, spot).power / 1000;
  const half = [0.12, 0.21, 0.3][spot];
  const center = mid + half * 0.15;
  return [Math.max(0.02, center - half), Math.min(1, center + half)];
}

interface Built {
  court: Court;
  base: Arena;
  arena: Arena;
}

const built: (Built | undefined)[] = [];

function build(court: Court): Built {
  const y = court.hoop;
  const walls: Wall[] = [
    { from: [BOARD_X, y - BOARD_UP], to: [BOARD_X, y + BOARD_DOWN], bounce: 0.7 },
    { from: [HOOP_X + RIM + 2, y], to: [BOARD_X - 2, y], bounce: 0.45 },
    { from: [-300, FLOOR], to: [W + 300, FLOOR], bounce: 0.68 },
  ];
  const posts: Post[] = [
    { at: [HOOP_X - RIM, y], r: RIM_R, bounce: 0.5 },
    { at: [HOOP_X + RIM, y], r: RIM_R, bounce: 0.5 },
  ];
  if (court.guard) {
    const [gx, top] = court.guard;
    posts.push({ at: [gx, top], r: GUARD_R, bounce: 0.45 });
    walls.push({ from: [gx - GUARD_R, top], to: [gx - GUARD_R, FLOOR], bounce: 0.45 });
    walls.push({ from: [gx + GUARD_R, top], to: [gx + GUARD_R, FLOOR], bounce: 0.45 });
  }
  if (court.beam) {
    const [l, r, b] = court.beam;
    walls.push({ from: [l, b], to: [r, b], bounce: 0.5 });
    walls.push({ from: [r, b], to: [r, -600], bounce: 0.5 });
    walls.push({ from: [l, b], to: [l, -600], bounce: 0.5 });
  }
  const base = arena({ width: W, height: H, radius: R, edges: 'none', walls, posts });
  const out = { court, base } as Built;
  out.arena = { ...base, roll: (spots, body, shot, o) => fly(out, spots[body]!, shot, o) };
  return out;
}

const get = (i: number) => (built[i] ??= build(COURTS[i]));
export const arenaOf = (i: number) => get(i).arena;
export const flight = (i: number, spot: number, shot: Shot, o?: RollSetup): Flight =>
  fly(get(i), handOf(spot), shot, o);

function fly({ court, base }: Built, from: Point, shot: Shot, o: RollSetup = {}): Flight {
  const b = launch(from, shot);
  const y = court.hoop;
  const record = !!o.record;
  const frames: number[][] = [];
  const hits: Impact[] = [];
  if (record) frames.push([b.x, b.y]);
  const steps = Math.ceil(Math.min(o.until ?? LONGEST, LONGEST) * RATE);
  let rim = false;
  let board = false;
  let under = false;
  let blocked = false;
  let outcome: Outcome | null = null;
  let made = false;
  let at = 0;
  let t = 0;
  let stop = steps;
  let crossed = 0;

  const decide = (what: Outcome, after: number) => {
    outcome = what;
    made = what === 'swish' || what === 'bank' || what === 'roll';
    at = t;
    stop = record ? Math.min(steps, Math.ceil((t + after) * RATE)) : 0;
  };
  const miss = (): Outcome => (rim ? 'rim' : board ? 'board' : crossed > HOOP_X ? 'long' : 'short');

  const setup: FlySetup = {
    bump(body: Body, bump: Bump) {
      const [nx, ny] = bump.normal;
      const into = -(body.vx * nx + body.vy * ny);
      if (record && hits.length < 30 && into > 80 && !blocked)
        hits.push({ body: 0, other: -1, t, force: into / 1000 });
      if (bump.kind === 'wall' && bump.index === 2) {
        body.vx *= 0.8;
        if (!outcome) decide(miss(), 0.5);
        return;
      }
      if (outcome) return;
      if (body.x > HOOP_X - RIM - R - 6 && body.y > y - BOARD_UP - R - 4) {
        // The point touched tells rim from backboard.
        const tx = body.x - nx * R;
        const ty = body.y - ny * R;
        if (tx < BOARD_X - 1 && Math.abs(ty - y) < RIM_R + 2) {
          rim = true;
          // Backspin softens the bounce.
          body.vx *= 0.92;
          body.vy *= 0.96;
        } else board = true;
      } else if (rim || board) decide(miss(), 0.6);
      else {
        // Defenders and beams knock the ball back.
        body.vx = -Math.abs(body.vx) * 0.4 - 80;
        body.vy = Math.max(body.vy * 0.5, 60);
        blocked = true;
        decide('block', 0.7);
        return true;
      }
    },
  };

  let step = 0;
  for (; step < stop; step++) {
    t = (step + 1) * DT;
    const px = b.x;
    const py = b.y;
    b.vy += G * DT;
    if (made) {
      if (b.y < y + 60) {
        // The net gathers the ball toward the middle.
        b.vx = b.vx * 0.82 + (HOOP_X - b.x) * 1.5;
        if (b.vy > 260) b.vy *= 0.93;
      }
      b.x += b.vx * DT;
      b.y += b.vy * DT;
      if (b.y > FLOOR - R) {
        b.y = FLOOR - R;
        b.vy = -b.vy * 0.62;
      }
    } else base.fly(b, DT, setup);
    if (record) frames.push([b.x, b.y]);
    if (outcome) continue;
    if (py <= y && b.y > y) {
      const x = px + ((b.x - px) * (y - py)) / (b.y - py);
      crossed = Math.max(crossed, x);
      if (x > HOOP_X - RIM && x < HOOP_X + RIM && !under) {
        decide(rim ? 'roll' : board ? 'bank' : 'swish', 0.8);
        continue;
      }
    } else if (py > y && b.y <= y && b.x > HOOP_X - RIM && b.x < HOOP_X + RIM) under = true;
    if (under && (b.y > y + R || b.x < HOOP_X - RIM - R)) under = false;
    if (b.x > BOARD_X && b.y < y) crossed = b.x;
    if (b.x < -R * 2 || b.x > W + R * 2) decide(miss(), 0.05);
  }
  const end: Outcome = outcome ?? miss();
  if (!outcome) at = t;
  const out: Flight = {
    spots: [[b.x, b.y]],
    first: -1,
    hits,
    drops: [],
    time: step * DT,
    cost: step,
    outcome: end,
    made,
    at,
  };
  if (record) out.track = { rate: RATE, frames };
  return out;
}
