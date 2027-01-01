import {
  approach,
  type Body,
  clampTo,
  court,
  drawLuck,
  type Pad,
  type PadInput,
  type Point,
  type Random,
  readPad,
  roundTo,
  type SportFlow,
  type SportSide,
  sportClock,
  sway,
  sweep,
  toPad,
  type Wall,
} from 'zolvery';

export const RATE = 60;
const DT = 1 / RATE;
/** Length of the table from goal to goal. */
export const W = 900;
/** Width of the table along the rods. */
export const H = 600;
export const MID = H / 2;
/** Half the width of a goal. */
export const MOUTH = 104;
/** Depth of each goal behind the end wall. */
export const NET = 32;
/** How far the slanted corners reach along and across the table. */
export const CUT = 70;
export const CUT_IN = 110;
export const R = 11;
/** Half the width of a player. */
export const BODY = 17;
/** How far in front of a rod a held ball rests. */
const FOOT = 33;
/** How far beside a player's middle a ball still meets them. */
const REACH = 27;
/** How far in front of or behind a rod a kick reaches a loose ball. */
const KICK = 50;

const SHOT = 950;
const QUICK = 1200;
const PASS = 640;
/** Fastest the rods slide, in shares of their travel a second. */
const SLIDE = 7;
const KEYS = 4.2;
/** Steps a player may hold the ball. */
export const HOLD = RATE * 3;
/** Steps after taking a pass in which a kick is a quicker one-touch shot. */
const ONE_TOUCH = 30;
export const SWING = 12;
const BUFFER = 10;
const COOL = 24;
/** Steepest slope of an aimed shot, across over along. */
const STEEP = 1.6;
const AIMS = 60;

export const clock = sportClock({ rate: RATE, ready: 0.7, pause: 1.5, overtime: 30 });
const secondsFor = (goal: number) => (goal <= 3 ? 75 : goal <= 5 ? 120 : 150);

const TABLE = court({ width: W, height: H });
export const { way, at, depth } = TABLE;

const end = (side: SportSide): Wall[] => {
  const x = (d: number) => at(side, d);
  const wall = (a: Point, b: Point): Wall => ({ from: [x(a[0]), a[1]], to: [x(b[0]), b[1]] });
  return [
    wall([CUT, 0], [0, CUT_IN]),
    wall([0, CUT_IN], [0, MID - MOUTH]),
    wall([0, MID - MOUTH], [-NET * 3, MID - MOUTH]),
    wall([CUT, H], [0, H - CUT_IN]),
    wall([0, H - CUT_IN], [0, MID + MOUTH]),
    wall([0, MID + MOUTH], [-NET * 3, MID + MOUTH]),
  ];
};
const ARENA = TABLE.arena({
  radius: R,
  cushion: 0.72,
  edges: 'none',
  walls: [
    { from: [CUT, 0], to: [W - CUT, 0] },
    { from: [CUT, H], to: [W - CUT, H] },
    ...end(0),
    ...end(1),
  ],
});

interface Rod {
  side: SportSide;
  /** 0 for the goalkeeper up to 3 for the forwards. */
  rank: number;
  x: number;
  /** Where each player stands across from the middle with the rod centered. */
  men: number[];
  /** How far the rod slides either way. */
  travel: number;
}

const row = (n: number, gap: number) =>
  Array.from({ length: n }, (_, i) => (i - (n - 1) / 2) * gap);
const FORM = [
  { d: 50, men: row(1, 0), travel: 90 },
  { d: 164, men: row(2, 240), travel: 140 },
  { d: 392, men: row(4, 134), travel: 70 },
  { d: 622, men: row(3, 180), travel: 92 },
];
/** Every rod in order along the table. */
export const RODS: Rod[] = [0, 1]
  .flatMap((side) =>
    FORM.map((f, rank) => ({ side, rank, x: at(side, f.d), men: f.men, travel: f.travel })),
  )
  .sort((a, b) => a.x - b.x);
/** The rods of each side, from the goalkeeper forward. */
export const LINEUP = [0, 1].map((side) =>
  FORM.map((_, rank) => RODS.findIndex((r) => r.side === side && r.rank === rank)),
);

export const manId = (rod: number, k: number) => rod * 8 + k;
export const rodOf = (id: number) => Math.floor(id / 8);
export const manY = (rod: number, k: number, u: number) =>
  MID + RODS[rod].men[k] + u * RODS[rod].travel;
export const footX = (rod: number) => RODS[rod].x + way(RODS[rod].side) * FOOT;
/** The slide that puts player `k` of `rod` at `y`. */
export const slideFor = (rod: number, k: number, y: number) =>
  clampTo((y - MID - RODS[rod].men[k]) / RODS[rod].travel, -1, 1);

/** The player of `rod` nearest `y` with the rod slid to `u`. */
export function nearest(rod: number, u: number, y: number) {
  let best = 0;
  for (let k = 1; k < RODS[rod].men.length; k++)
    if (Math.abs(manY(rod, k, u) - y) < Math.abs(manY(rod, best, u) - y)) best = k;
  return best;
}

interface Side {
  /** How far the rods are slid, from -1 to 1. */
  u: number;
  /** The target last pointed at, and whether to ignore it until it changes. */
  held: number;
  rest: boolean;
  /** Speed of the slide. */
  v: number;
  /** Which way a recent slide bends a shot, from -1 to 1. */
  lean: number;
  /** Steps left of a swing. */
  swing: number;
  /** The rod swinging, or -1 for all of them. */
  rod: number;
  cool: number;
  /** Steps left in which an early kick or pass still counts. */
  queue: number;
  /** What was asked early: 1 kick, 2 pass. */
  want: number;
  /** The slope asked for with that kick, or 9 for none. */
  slope: number;
  /** Where on the goal line a plain kick would go. */
  aim: number;
  taps: number;
  alts: number;
  aims: number;
}

interface Ball extends Body {
  /** The player holding the ball, or -1. */
  has: number;
  /** The rod that last played it, or -1. */
  by: number;
  /** The side that last played it, or -1. */
  side: SportSide;
  flight: '' | 'pass' | 'shot' | 'quick';
  /** The rod a pass is meant for, or -1. */
  to: number;
  /** Steps since it was last played or taken. */
  age: number;
  /** Whether it was taken from a pass. */
  fed: boolean;
  /** Steps it has rolled loose and slowly. */
  idle: number;
}

export interface State extends SportFlow {
  sides: Side[];
  ball: Ball;
  /** The side the next kickoff goes to. */
  next: SportSide;
  luck: number[];
  /** Counts kicks, passes, catches, and blocks, for sounds. */
  n: number;
}

const NONE = 9;

const newSide = (): Side => ({
  u: 0,
  held: 0,
  rest: false,
  v: 0,
  lean: 0,
  swing: 0,
  rod: -1,
  cool: 0,
  queue: 0,
  want: 0,
  slope: NONE,
  aim: MID,
  taps: 0,
  alts: 0,
  aims: 0,
});

export function start(goal: number, random: Random): State {
  const s: State = {
    ...clock.start({ goal, seconds: secondsFor(goal) }),
    sides: [newSide(), newSide()],
    ball: {
      x: W / 2,
      y: MID,
      vx: 0,
      vy: 0,
      has: -1,
      by: -1,
      side: -1,
      flight: '',
      to: -1,
      age: 0,
      fed: false,
      idle: 0,
    },
    next: 0,
    luck: drawLuck(random),
    n: 0,
  };
  serve(s, 0, random);
  return s;
}

function serve(s: State, side: SportSide, random: Random) {
  for (const t of s.sides) {
    t.u = 0;
    t.rest = true;
    t.v = 0;
    t.lean = 0;
    t.swing = 0;
    t.queue = 0;
  }
  const rod = LINEUP[side][2];
  take(s, manId(rod, 1 + random.int(0, 1)), false, random);
  place(s, 1);
}

// Controls

/** The input that slides the rods to `u`. */
export function controls(
  move: { u: number } | { push: number },
  c: { taps: number; alts: number; aims: number; slope?: number },
): PadInput {
  const pick =
    c.slope === undefined
      ? -1
      : Math.round(((clampTo(c.slope, -STEEP, STEEP) / STEEP + 1) / 2) * AIMS);
  const base = { taps: c.taps, altTaps: c.alts, swapTaps: c.aims, pick };
  return 'u' in move
    ? toPad({ ...base, x: W / 2, y: MID + clampTo(move.u, -1, 1) * 250, pointing: true })
    : toPad({ ...base, y: move.push });
}
const slopeOf = (pick: number) => ((clampTo(pick, 0, AIMS) / AIMS) * 2 - 1) * STEEP;

function read(t: Side, input: unknown): Pad {
  const a = [t.taps];
  const b = [t.alts];
  const c = [t.aims];
  const pad = readPad(input, a, 0, b, c);
  t.taps = a[0];
  t.alts = b[0];
  t.aims = c[0];
  return pad;
}

function slide(t: Side, pad: Pad) {
  const was = t.u;
  if (pad.pointing) {
    const to = roundTo(clampTo((pad.y - MID) / 250, -1, 1), 3);
    if (to !== t.held) t.rest = false;
    t.held = to;
    if (!t.rest) t.u = approach(t.u, to, SLIDE * DT);
  } else t.u = clampTo(t.u + pad.y * KEYS * DT, -1, 1);
  t.u = roundTo(t.u, 4);
  const v = (t.u - was) * RATE;
  t.v = roundTo(t.v + (v - t.v) * 0.35);
  // A slide bends the next shot its way, and the bend lingers a moment.
  const push = clampTo(t.v / 2.2, -1, 1);
  if (Math.abs(push) > Math.abs(t.lean) || push * t.lean < -0.1)
    t.lean = approach(t.lean, push, 0.2);
  else t.lean = approach(t.lean, push, 0.025);
  t.lean = roundTo(t.lean, 3);
}

// Reading the table

/** Room beside the straight line from (x0, y0) to (x1, y1) past `side`'s opponents. */
export function room(s: State, side: SportSide, x0: number, y0: number, x1: number, y1: number) {
  let least = 200;
  const span = x1 - x0;
  if (Math.abs(span) < 1) return least;
  for (const i of LINEUP[1 - side]) {
    const f = (RODS[i].x - x0) / span;
    if (f <= 0 || f > 1) continue;
    const y = y0 + (y1 - y0) * f;
    const u = s.sides[1 - side].u;
    for (let k = 0; k < RODS[i].men.length; k++)
      least = Math.min(least, Math.abs(manY(i, k, u) - y) - REACH);
  }
  return least;
}

const EDGE = MOUTH - R - 8;
export const goalX = (side: SportSide) => at(1 - side, 0);

/** The place on the goal line with the most room, near `prefer`. */
export function openAim(
  s: State,
  side: SportSide,
  x: number,
  y: number,
  prefer = MID,
  pull = 0.15,
) {
  let best = MID;
  let top = -Infinity;
  for (let i = -4; i <= 4; i++) {
    const g = MID + (i / 4) * EDGE;
    const score = Math.min(60, room(s, side, x, y, goalX(side), g)) - Math.abs(g - prefer) * pull;
    if (score > top) {
      top = score;
      best = g;
    }
  }
  return best;
}

/**
 * Where a plain kick from (x, y) goes: on toward goal, bent the way the rods
 * just slid, and drawn a little toward any gap nearby.
 */
function plainAim(s: State, side: SportSide, x: number, y: number) {
  const lean = s.sides[side].lean;
  const want = clampTo(MID + (y - MID) * 0.8 + lean * EDGE * 1.2, MID - EDGE, MID + EDGE);
  let best = want;
  let top = -Infinity;
  for (let i = -2; i <= 2; i++) {
    const g = clampTo(want + i * 14, MID - EDGE, MID + EDGE);
    const score = Math.min(20, room(s, side, x, y, goalX(side), g)) - Math.abs(g - want) * 0.5;
    if (score > top) {
      top = score;
      best = g;
    }
  }
  return best;
}

/** The teammate a pass from `rod` goes to: up the table, or back to midfield from the forwards. */
export function receiver(s: State, rod: number, x = s.ball.x, y = s.ball.y) {
  const { side, rank } = RODS[rod];
  const u = s.sides[side].u;
  let best = -1;
  let top = -Infinity;
  const back = rank === 3;
  for (let r = back ? 2 : rank + 1; r <= (back ? 2 : Math.min(3, rank + 2)); r++) {
    const to = LINEUP[side][r];
    for (let k = 0; k < RODS[to].men.length; k++) {
      const ty = manY(to, k, u);
      const across = Math.abs(ty - y);
      const along = Math.abs(RODS[to].x - x);
      const score =
        Math.min(50, room(s, side, x, y, RODS[to].x, ty)) * 2 -
        across * 0.25 -
        (across > along * 1.1 ? 200 : 0) -
        (back ? 0 : (r - rank - 1) * 30);
      if (score > top) {
        top = score;
        best = manId(to, k);
      }
    }
  }
  return best;
}

export const quick = (s: State) => s.ball.has >= 0 && s.ball.fed && s.ball.age < ONE_TOUCH;

// Playing the ball

function take(s: State, id: number, fed: boolean, random: Random) {
  const b = s.ball;
  const rod = rodOf(id);
  b.has = id;
  b.by = rod;
  b.side = RODS[rod].side;
  b.flight = '';
  b.to = -1;
  b.age = 0;
  b.fed = fed;
  b.idle = 0;
  b.vx = 0;
  b.vy = 0;
  s.n++;
  s.luck = drawLuck(random);
  s.sides[b.side].aim = roundTo(
    plainAim(s, b.side, footX(rod), manY(rod, id % 8, s.sides[b.side].u)),
    1,
  );
}

function place(s: State, k: number) {
  const b = s.ball;
  const rod = rodOf(b.has);
  const x = footX(rod);
  const y = clampTo(manY(rod, b.has % 8, s.sides[b.side].u), R, H - R);
  b.x = roundTo(b.x + (x - b.x) * k);
  b.y = roundTo(b.y + (y - b.y) * k);
}

function send(
  s: State,
  rod: number,
  dx: number,
  dy: number,
  speed: number,
  flight: Ball['flight'],
  random: Random,
) {
  const b = s.ball;
  const d = Math.sqrt(dx * dx + dy * dy) || 1;
  b.has = -1;
  b.by = rod;
  b.side = RODS[rod].side;
  b.flight = flight;
  b.to = -1;
  b.age = 0;
  b.fed = false;
  b.idle = 0;
  b.vx = roundTo((dx / d) * speed);
  b.vy = roundTo((dy / d) * speed);
  s.n++;
  s.luck = drawLuck(random);
  const t = s.sides[b.side];
  t.swing = SWING;
  t.rod = rod;
  t.queue = 0;
}

/** The slope of a shot from (x, y) toward `g` on the goal line. */
export const slopeTo = (side: SportSide, x: number, y: number, g: number) =>
  (g - y) / Math.max(40, Math.abs(goalX(side) - x));

function shoot(s: State, rod: number, slope: number, random: Random, soft = false) {
  const b = s.ball;
  const side = RODS[rod].side;
  const fast = quick(s);
  if (b.has >= 0) place(s, 1);
  // A ball behind the rod comes through to the front.
  if ((b.x - RODS[rod].x) * way(side) < FOOT) b.x = footX(rod);
  const far = Math.abs(goalX(side) - b.x);
  let k: number;
  if (slope === NONE) k = slopeTo(side, b.x, b.y, plainAim(s, side, b.x, b.y));
  else {
    k = slope;
    // A flick close to the goal is drawn inside the posts.
    const g = b.y + k * far;
    const inside = clampTo(g, MID - EDGE, MID + EDGE);
    if (Math.abs(g - inside) < 70 + far * 0.12) k = slopeTo(side, b.x, b.y, inside);
  }
  const spread = (soft ? 0.12 : 0.03) + (far / W) * 0.08;
  k += sway(random) * spread * (fast ? 0.6 : 1);
  send(
    s,
    rod,
    way(side),
    k,
    fast ? QUICK : soft ? SHOT * 0.8 : SHOT,
    fast ? 'quick' : 'shot',
    random,
  );
}

function pass(s: State, rod: number, random: Random) {
  const b = s.ball;
  if (b.has >= 0) place(s, 1);
  const side = RODS[rod].side;
  if ((b.x - RODS[rod].x) * way(side) < FOOT) b.x = footX(rod);
  const to = receiver(s, rod);
  const r = rodOf(to);
  send(s, rod, footX(r) - b.x, manY(r, to % 8, s.sides[side].u) - b.y, PASS, 'pass', random);
  b.to = r;
}

function act(s: State, rod: number, random: Random) {
  const t = s.sides[RODS[rod].side];
  if (t.want === 2) pass(s, rod, random);
  else shoot(s, rod, t.slope, random);
}

/** The rod of `side` that can kick the loose ball now, or -1. */
function inReach(s: State, side: SportSide) {
  const b = s.ball;
  for (const i of LINEUP[side]) {
    if (Math.abs(b.x - RODS[i].x) > KICK) continue;
    if (b.by === i && b.age < 15) continue;
    const k = nearest(i, s.sides[side].u, b.y);
    if (Math.abs(manY(i, k, s.sides[side].u) - b.y) < REACH + 10) return i;
  }
  return -1;
}

const pace = (b: Body) => Math.sqrt(b.vx * b.vx + b.vy * b.vy);

/** Whether `rod` lets the ball through. */
function lifted(b: Ball, rod: number) {
  if (rod === b.by && b.age < 12) return true;
  if (RODS[rod].side !== b.side) return false;
  if (b.flight === 'pass') return rod !== b.to;
  return b.flight !== '' && b.vx * way(b.side) > 0;
}

const loose = (b: Ball) => !b.flight;

function reachOf(b: Ball, rod: number) {
  const r = RODS[rod];
  if (b.flight === 'pass' && rod === b.to) return REACH + 22;
  if (loose(b)) return REACH + 8;
  return r.rank === 0 ? REACH + 8 : r.rank === 1 ? REACH + 3 : REACH;
}

/** Whether the ball arrives as a pass up the table. */
const fed = (b: Ball, rod: number) =>
  b.flight === 'pass' && b.to === rod && RODS[b.by].rank < RODS[rod].rank;

function meet(s: State, rod: number, random: Random) {
  const b = s.ball;
  const { side } = RODS[rod];
  const t = s.sides[side];
  const k = nearest(rod, t.u, b.y);
  const off = b.y - manY(rod, k, t.u);
  const v = pace(b);
  const shot = (b.flight === 'shot' || b.flight === 'quick') && b.side !== side;
  if (t.queue > 0) {
    take(s, manId(rod, k), fed(b, rod), random);
    // Meeting an opponent's ball first time is hurried.
    if (b.fed || t.want === 2) act(s, rod, random);
    else shoot(s, rod, t.slope, random, true);
    return;
  }
  if (shot && v > 500 && Math.abs(off) > REACH * 0.55) {
    // A glancing block sends the ball away.
    const dir = off < 0 ? -1 : 1;
    const out = Math.max(300, v * 0.42);
    const spread = 0.5 + random.next() * 0.9;
    const n = Math.sqrt(1 + spread * spread);
    b.x = footX(rod);
    b.vx = (way(side) * out) / n;
    b.vy = (dir * spread * out) / n;
    b.by = rod;
    b.side = side;
    b.flight = '';
    b.to = -1;
    b.age = 0;
    s.n++;
    s.luck = drawLuck(random);
    return;
  }
  take(s, manId(rod, k), fed(b, rod), random);
}

function fly(s: State, random: Random) {
  const b = s.ball;
  let done = false;
  ARENA.fly(b, DT, {
    drag: b.flight ? 0.15 : 1.1,
    meet(body, within) {
      if (done) return null;
      const look = sweep(body, within);
      const dir = body.vx > 0 ? 1 : -1;
      for (let i = 0; i < RODS.length; i++) {
        const face = RODS[i].x - dir * 14;
        if (Math.abs(face - body.x) > 40 || lifted(b, i)) continue;
        const reach = reachOf(b, i);
        const u = s.sides[RODS[i].side].u;
        for (let k = 0; k < RODS[i].men.length; k++) {
          const y = manY(i, k, u);
          look.cross(face, dir, y - reach, y + reach, i);
        }
      }
      look.cross(-R, -1, MID - MOUTH, MID + MOUTH, 100);
      look.cross(W + R, 1, MID - MOUTH, MID + MOUTH, 101);
      return look.found();
    },
    bump(body, hit) {
      if (hit.kind !== 'block') {
        if (b.flight === 'pass') {
          b.flight = '';
          b.to = -1;
        }
        return;
      }
      if (hit.index >= 100) {
        const scorer = 1 - (hit.index - 100);
        clock.score(s, scorer, 1, b.flight === 'quick' && b.side === scorer ? 'quick' : 'goal');
        s.next = 1 - scorer;
        b.x = scorer ? -NET + R + 4 : W + NET - R - 4;
        b.y = clampTo(b.y, MID - MOUTH + R, MID + MOUTH - R);
        done = true;
      } else {
        meet(s, hit.index, random);
        if (b.has >= 0) done = true;
      }
      if (done) {
        body.vx = 0;
        body.vy = 0;
      }
      return true;
    },
  });
}

/** The rod a loose ball at `x` drifts to. */
export function rodNear(x: number) {
  let best = 0;
  for (let i = 1; i < RODS.length; i++)
    if (Math.abs(RODS[i].x - x) < Math.abs(RODS[best].x - x)) best = i;
  return best;
}

/** Keeps a loose ball moving toward somewhere a player can reach it. */
function settle(s: State, random: Random) {
  const b = s.ball;
  if (
    b.flight &&
    (pace(b) < 320 || (b.flight === 'pass' && (b.x - footX(b.to)) * Math.sign(b.vx) > 20))
  ) {
    b.flight = '';
    b.to = -1;
  }
  if (b.flight) return;
  // A player slid into the ball takes it.
  for (let i = 0; i < RODS.length; i++) {
    if (Math.abs(b.x - RODS[i].x) > FOOT + 8 || lifted(b, i)) continue;
    const u = s.sides[RODS[i].side].u;
    const k = nearest(i, u, b.y);
    if (Math.abs(manY(i, k, u) - b.y) < REACH + 6) {
      meet(s, i, random);
      return;
    }
  }
  b.idle++;
  if (pace(b) > 260) return;
  const i = rodNear(b.x);
  const r = RODS[i];
  // The table slopes gently toward each rod and into its reach.
  const outer = r.men[r.men.length - 1] + r.travel;
  const gy = clampTo(b.y, MID - outer, MID + outer);
  let gx = footX(i);
  let ty = gy;
  if (b.idle > RATE * 1.5) {
    // Left alone, it rolls on to the nearest player.
    ty = manY(i, nearest(i, s.sides[r.side].u, b.y), s.sides[r.side].u);
    gx = r.x + way(r.side) * 10;
  }
  const dx = gx - b.x;
  const dy = ty - b.y;
  const d = Math.sqrt(dx * dx + dy * dy);
  const pull = b.idle > RATE * 1.5 ? 230 : 150;
  const f = d < 1 ? 0 : Math.min(pull, d * 5) / d;
  b.vx = roundTo(b.vx + (dx * f - b.vx) * 0.08);
  b.vy = roundTo(b.vy + (dy * f - b.vy) * 0.08);
}

/** The rod of `side` that matters most now. */
export function focusOf(s: State, side: SportSide) {
  const b = s.ball;
  if (b.has >= 0 && b.side === side) return rodOf(b.has);
  if (b.to >= 0 && b.side === side) return b.to;
  let best = LINEUP[side][0];
  for (const i of LINEUP[side])
    if (Math.abs(RODS[i].x - b.x) < Math.abs(RODS[best].x - b.x)) best = i;
  return best;
}

export function step(s: State, inputs: unknown[], random: Random) {
  if (s.over) return;
  const b = s.ball;
  const phase = clock.tick(s, b.has < 0 && (b.flight === 'shot' || b.flight === 'quick'));
  const pads = s.sides.map((t, i) => read(t, inputs[i]));
  if (phase === 'over') return;
  for (const t of s.sides) {
    if (t.swing > 0) t.swing--;
    if (t.cool > 0) t.cool--;
  }
  if (phase === 'restart') {
    serve(s, s.next, random);
    clock.ready(s, 0.5);
    return;
  }
  if (phase !== 'play') return;

  for (let i = 0; i < 2; i++) {
    const t = s.sides[i];
    const pad = pads[i];
    slide(t, pad);
    if (t.queue > 0) t.queue--;
    const aimed = pad.swap && (pad.pick ?? -1) >= 0;
    // Swinging again and again at nothing tires the wrist.
    const holding = b.has >= 0 && b.side === i;
    if ((pad.pressed || pad.alt || aimed) && (holding || t.rod >= 0 || t.cool <= 0)) {
      t.cool = COOL;
      t.want = pad.alt && !pad.pressed && !aimed ? 2 : 1;
      t.slope = aimed ? roundTo(slopeOf(pad.pick!), 3) : NONE;
      t.queue = BUFFER;
      t.swing = SWING;
      t.rod = -1;
    }
  }

  b.age = Math.min(b.age + 1, 999);
  if (b.has >= 0) {
    const rod = rodOf(b.has);
    const t = s.sides[b.side];
    place(s, b.age < 6 ? 0.45 : 1);
    if (t.queue > 0) act(s, rod, random);
    else if (b.age >= HOLD) shoot(s, rod, NONE, random, true);
    else {
      if (b.age % 2 === 0) t.aim = roundTo(plainAim(s, b.side, b.x, b.y), 1);
      return;
    }
    return;
  }
  for (let i = 0; i < 2; i++) {
    if (s.sides[i].queue <= 0) continue;
    const rod = inReach(s, i);
    // A ball on its way in is met as it arrives.
    if (rod >= 0 && (!b.flight || (b.x - RODS[rod].x) * b.vx > 0 || pace(b) < 400)) {
      if (s.sides[i].want === 2) pass(s, rod, random);
      else shoot(s, rod, s.sides[i].slope, random, true);
      return;
    }
  }
  fly(s, random);
  if (s.phase !== 'play' || b.has >= 0) return;
  settle(s, random);
  if (b.has < 0 && (b.idle > RATE * 5 || b.x < -NET * 2 || b.x > W + NET * 2)) {
    const i = rodNear(b.x);
    take(s, manId(i, nearest(i, s.sides[RODS[i].side].u, b.y)), false, random);
  }
}
