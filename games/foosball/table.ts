import {
  approach,
  type Body,
  clampTo,
  drawLuck,
  type Mallet,
  malletTable,
  type Pad,
  type PadInput,
  type Random,
  readPad,
  roundTo,
  type SportFlow,
  type SportSide,
  sportClock,
  toPad,
} from 'zolvery';

export const RATE = 60;
const DT = 1 / RATE;
/** Length of the table from goal to goal. */
export const W = 900;
/** Width of the table along the rods. */
export const H = 600;
export const CORNER = 90;
/** Half the width of a goal. */
export const MOUTH = 118;
export const R = 12;
/** Radius of a player's foot. */
export const FOOT = 18;

export const table = malletTable({
  width: W,
  height: H,
  corner: CORNER,
  mouth: MOUTH,
  puck: R,
  mallet: FOOT,
  rate: RATE,
  halves: false,
  fastest: 1500,
  speed: 1500,
  bounce: 0.55,
  power: 1.3,
  carry: 0.3,
  cushion: 0.82,
  drag: 0.55,
});
export const { way, at, depth, mid: MID } = table.court;
/** Distance between a foot and the ball when they touch. */
export const D = table.reach;

/** How far in front of each rod the table's shallow dip lies. */
export const REST = 38;
/** Furthest a foot swings forward, and furthest behind a rod a kick reaches. */
export const FRONT = 30;
export const BACK = -36;
/** How far beside a player's middle a kick still meets the ball. */
export const WIDE = D + 10;
/** How much of that a swinging foot leans across to meet the ball. */
const LEAN = 14;

/** Speed the ball leaves the foot at, for each strength of kick. */
export const SPEEDS = [520, 760, 1000, 1250];
export const SOFT = 0;
export const PLAIN = 2;
/** Steepest slope of a kick, across over along. */
export const STEEP = 0.9;
/** How far off-center contact turns a kick. */
const CURVE = 0.4;
/** How far a sliding rod turns a kick. */
const CARRY = 0.45;

/** Fastest the rods slide, in shares of their travel a second. */
const SLIDE = 8;
const KEYS = 4.5;
const BUFFER = 9;
const COOL = 8;
const RETURN = 220;
/** Steps a foot stays out after a kick. */
const FOLLOW = 5;
/** Steps a ball may lie idle before it rolls to a player, and before it is served again. */
const DRIFT = 70;
/** Steps a ball may go unplayed before it rolls over to the other side. */
export const STALE = RATE * 5;
const WARN = RATE * 2;

export const clock = sportClock({ rate: RATE, ready: 0.7, pause: 1.4, overtime: 30 });
const secondsFor = (goal: number) => (goal <= 3 ? 90 : goal <= 5 ? 120 : 150);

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
  { d: 44, men: row(1, 0), travel: 108 },
  { d: 148, men: row(2, 250), travel: 135 },
  { d: 384, men: row(3, 190), travel: 80 },
  { d: 620, men: row(3, 180), travel: 88 },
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
export const manY = (rod: number, k: number, u: number) =>
  MID + RODS[rod].men[k] + u * RODS[rod].travel;
/** The slide that puts player `k` of `rod` at `y`. */
export const slideFor = (rod: number, k: number, y: number) =>
  clampTo((y - MID - RODS[rod].men[k]) / RODS[rod].travel, -1, 1);
/** How far in front of `rod` the place `x` lies. */
export const ahead = (rod: number, x: number) => (x - RODS[rod].x) * way(RODS[rod].side);
export const restX = (rod: number) => RODS[rod].x + way(RODS[rod].side) * REST;

/** The player of `rod` nearest `y` with the rod slid to `u`. */
export function nearest(rod: number, u: number, y: number) {
  let best = 0;
  for (let k = 1; k < RODS[rod].men.length; k++)
    if (Math.abs(manY(rod, k, u) - y) < Math.abs(manY(rod, best, u) - y)) best = k;
  return best;
}

export interface Side {
  /** How far the rods are slid, from -1 to 1. */
  u: number;
  /** Speed of the slide, evened out. */
  v: number;
  /** 0 at rest, 1 wound up, 2 swinging through, 3 coming back. */
  kick: number;
  /** How far forward of the rod the feet are. */
  out: number;
  /** How far across the swinging foot leans. */
  lean: number;
  /** The rod swinging, or -1 for all of them at nothing. */
  rod: number;
  /** Strength of the kick, an index of SPEEDS, and its slope. */
  power: number;
  angle: number;
  /** Whether this kick has met the ball. */
  met: boolean;
  /** Steps left of a wind-up, a follow-through, or the rest before the next kick. */
  wait: number;
  /** Kicks made, for the view. */
  kicks: number;
  taps: number;
  alts: number;
  aims: number;
}

export interface Ball extends Body {
  /** The rod that last touched it, or -1. */
  by: number;
  /** The side that last touched it, or -1. */
  side: SportSide;
  /** 0 loose, 1 kicked softly, 2 kicked hard, 3 given away after lying unplayed. */
  flow: number;
  /** Steps since it was last touched. */
  age: number;
  /** Steps it has rolled slowly. */
  idle: number;
  /** Steps since anyone kicked it. */
  stale: number;
}

export interface State extends SportFlow {
  sides: Side[];
  ball: Ball;
  /** The side the next serve goes to. */
  next: SportSide;
  luck: number[];
  /** How hard the ball was struck and met a wall in this step, in hundredths. */
  hit: number;
  rail: number;
  /** Whether that strike was a kick. */
  kicked: boolean;
  /** Whether the ball came off a side wall since it was kicked. */
  banked: boolean;
}

const newSide = (): Side => ({
  u: 0,
  v: 0,
  kick: 0,
  out: 0,
  lean: 0,
  rod: -1,
  power: PLAIN,
  angle: 0,
  met: false,
  wait: 0,
  kicks: 0,
  taps: 0,
  alts: 0,
  aims: 0,
});

const fresh = (x: number, y: number): Ball => ({
  ...table.rest({ x, y }),
  by: -1,
  side: -1,
  flow: 0,
  age: 0,
  idle: 0,
  stale: 0,
});

export function start(goal: number, random: Random): State {
  const s: State = {
    ...clock.start({ goal, seconds: secondsFor(goal) }),
    sides: [newSide(), newSide()],
    ball: fresh(W / 2, MID),
    next: 0,
    luck: drawLuck(random),
    hit: 0,
    rail: 0,
    kicked: false,
    banked: false,
  };
  serve(s, 0, random);
  return s;
}

/** Rolls the ball in to the defender of `side` with the clearer way ahead. */
export function serve(s: State, side: SportSide, random: Random) {
  for (const t of s.sides) {
    t.kick = t.out = t.lean = t.wait = 0;
    t.rod = -1;
    t.met = false;
  }
  const rod = LINEUP[side][1];
  const u = s.sides[side].u;
  const x = restX(rod);
  let y = MID;
  let top = -Infinity;
  for (let k = 0; k < RODS[rod].men.length; k++) {
    const spot = clampTo(manY(rod, k, u), 80, H - 80);
    const score =
      Math.min(60, room(s, side, x, spot, x + way(side) * 300, spot)) + random.next() * 20;
    if (score > top) {
      top = score;
      y = spot;
    }
  }
  const b = fresh(x + way(side) * 16, y);
  b.vx = -way(side) * 80;
  s.ball = b;
  s.banked = false;
  s.luck = drawLuck(random);
}

// Controls

const ANGLES = 15;

export interface Counts {
  taps: number;
  alts: number;
  aims: number;
  /** Slope and strength of the latest aimed kick. */
  slope?: number;
  power?: number;
}

/** The input that slides the rods to `u`, or pushes them. */
export function controls(move: { u: number } | { push: number }, c: Counts): PadInput {
  const a = Math.round(((clampTo(c.slope ?? 0, -STEEP, STEEP) / STEEP + 1) / 2) * (ANGLES - 1));
  const p = clampTo(Math.round(c.power ?? PLAIN), 0, SPEEDS.length - 1);
  const base = { taps: c.taps, altTaps: c.alts, swapTaps: c.aims, pick: p * ANGLES + a };
  return 'u' in move
    ? toPad({ ...base, x: W / 2, y: MID + clampTo(move.u, -1, 1) * 250, pointing: true })
    : toPad({ ...base, y: move.push });
}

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
  if (pad.pointing) t.u = approach(t.u, clampTo((pad.y - MID) / 250, -1, 1), SLIDE * DT);
  else t.u = clampTo(t.u + pad.y * KEYS * DT, -1, 1);
  t.u = roundTo(t.u, 4);
  const v = (t.u - was) * RATE;
  // Pointer updates come in bursts, so the slide's speed is evened out and lingers briefly.
  const k = Math.abs(v) > Math.abs(t.v) || v * t.v < 0 ? 0.4 : 0.12;
  t.v = roundTo(t.v + (v - t.v) * k, 3);
  if (Math.abs(t.v) < 0.02) t.v = 0;
}

// Reading the table

export const pace = (b: Body) => Math.sqrt(b.vx * b.vx + b.vy * b.vy);

/** The rod whose dip a slow ball at `x` rolls into. */
export function rodNear(x: number) {
  let best = 0;
  let least = Infinity;
  for (let i = 0; i < RODS.length; i++) {
    const a = ahead(i, x);
    // A ball just behind a rod belongs in front of it.
    const d = a < 0 ? REST * 0.5 - a : Math.abs(a - REST);
    if (d < least) {
      least = d;
      best = i;
    }
  }
  return best;
}

/** The rod of `side` nearest the ball. */
export function focusOf(s: State, side: SportSide) {
  let best = LINEUP[side][0];
  for (const i of LINEUP[side])
    if (Math.abs(ahead(i, s.ball.x) - 15) < Math.abs(ahead(best, s.ball.x) - 15)) best = i;
  return best;
}

/** Whether a kick by `rod` would meet the ball now. */
export function inReach(s: State, rod: number) {
  const b = s.ball;
  const a = ahead(rod, b.x);
  if (a < BACK || a > FRONT + D - 8) return false;
  const u = s.sides[RODS[rod].side].u;
  return Math.abs(manY(rod, nearest(rod, u, b.y), u) - b.y) < WIDE;
}

/** The next rod of the same side in front of `rod`, or -1. */
export const nextRod = (rod: number) => LINEUP[RODS[rod].side][RODS[rod].rank + 1] ?? -1;

/** Whether `rod` has its feet up to let its own side's kick through. */
export function lifted(s: State, rod: number) {
  const b = s.ball;
  const r = RODS[rod];
  if (b.flow === 3) return !(s.sides[r.side].kick && s.sides[r.side].rod === rod);
  if (!b.flow || r.side !== b.side || rod === b.by) return false;
  const t = s.sides[r.side];
  if (t.kick && t.kick < 3 && t.rod === rod) return false;
  return r.rank > RODS[b.by].rank;
}

/** Room beside the straight line from (x0, y0) to (x1, y1) past `side`'s opponents. */
export function room(s: State, side: SportSide, x0: number, y0: number, x1: number, y1: number) {
  let least = 200;
  const span = x1 - x0;
  if (Math.abs(span) < 1) return least;
  const u = s.sides[1 - side].u;
  for (const i of LINEUP[1 - side]) {
    const f = (RODS[i].x - x0) / span;
    if (f <= 0 || f > 1) continue;
    const y = y0 + (y1 - y0) * f;
    for (let k = 0; k < RODS[i].men.length; k++)
      least = Math.min(least, Math.abs(manY(i, k, u) - y) - D);
  }
  return least;
}

/** The slope of a kick that meets the ball `off` beside the middle of the foot. */
export function kickSlope(angle: number, off: number) {
  return clampTo(angle + clampTo(off / D, -1, 1) * CURVE, -1.4, 1.4);
}

// Kicking

function begin(t: Side, power: number, angle: number) {
  t.kick = 1;
  t.power = power;
  t.angle = roundTo(angle, 3);
  t.met = false;
  t.wait = BUFFER;
  t.rod = -1;
  t.lean = 0;
  t.kicks = (t.kicks + 1) % 1000;
}

/** Whether the ball will be in reach of `rod` within a few steps. */
function coming(s: State, rod: number, steps: number) {
  const b = s.ball;
  const v = b.vx * way(RODS[rod].side);
  const a = ahead(rod, b.x);
  const later = a + v * steps * DT;
  if (a > FRONT + D - 8) return later < FRONT + D - 8;
  if (a < BACK) return later > BACK;
  return false;
}

function swing(s: State, side: SportSide) {
  const t = s.sides[side];
  const b = s.ball;
  let rod = -1;
  for (const i of LINEUP[side]) {
    if (inReach(s, i)) {
      rod = i;
      break;
    }
  }
  if (rod < 0 && t.wait > 0) {
    for (const i of LINEUP[side])
      if (coming(s, i, t.wait)) {
        t.wait--;
        t.rod = i;
        t.out = approach(t.out, -14, 6);
        return;
      }
  }
  t.kick = 2;
  t.rod = rod;
  t.wait = 0;
  if (rod < 0) {
    t.out = Math.min(t.out, -10);
    return;
  }
  const off = b.y - manY(rod, nearest(rod, t.u, b.y), t.u);
  t.lean = roundTo(clampTo(off * 0.5, -LEAN, LEAN), 1);
  // The foot comes through from behind the ball.
  t.out = roundTo(Math.min(-6, ahead(rod, b.x) - D - 1), 1);
}

/** Moves a side's feet through one step of a kick. */
function stride(s: State, side: SportSide) {
  const t = s.sides[side];
  if (t.kick === 1) return;
  if (t.kick === 0) {
    if (t.wait > 0) t.wait--;
    return;
  }
  if (t.kick === 2) {
    const v = Math.max(900, SPEEDS[t.power]);
    t.out = roundTo(Math.min(FRONT, t.out + v * DT), 1);
    return;
  }
  if (t.wait > 0) {
    t.wait--;
    return;
  }
  t.out = roundTo(approach(t.out, 0, RETURN * DT), 1);
  t.lean = roundTo(approach(t.lean, 0, 2), 1);
  if (t.out === 0 && t.lean === 0) {
    t.kick = 0;
    t.rod = -1;
    t.wait = t.met ? 2 : COOL;
  }
}

/** Sends the ball off a swinging foot. */
function strike(s: State, rod: number, footY: number, vx: number, vy: number) {
  const b = s.ball;
  const side = RODS[rod].side;
  const t = s.sides[side];
  const w = way(side);
  const off = b.y - footY;
  const edge = Math.min(1, Math.abs(off) / D);
  // An incoming ball adds some of its pace, and a glancing touch loses some.
  const into = Math.max(0, -vx * w);
  const v = Math.min(table.fastest, SPEEDS[t.power] * (1 - 0.2 * edge * edge) + into * 0.2);
  const slope = kickSlope(t.angle, off) + clampTo(vy / 2500, -0.2, 0.2);
  const n = Math.sqrt(1 + slope * slope);
  b.vx = roundTo((w * v) / n, 1);
  b.vy = roundTo((slope * v) / n, 1);
  b.by = rod;
  b.side = side;
  b.flow = t.power === SOFT ? 1 : 2;
  b.age = b.idle = b.stale = 0;
  t.met = true;
  s.hit = Math.round((v / table.fastest) * 100);
  s.kicked = true;
  s.banked = false;
}

const still: Pad = { x: 0, y: 0, pointing: true, held: false, pressed: false };

/** Plays one step of the ball among the feet near it. Returns the goal it went into, or -1. */
function roll(s: State, was: number[], random: Random) {
  const b = s.ball;
  const feet: Mallet[] = [];
  const pads: Pad[] = [];
  const ids: number[] = [];
  const span = D + FRONT + 40 + pace(b) * DT;
  for (let i = 0; i < RODS.length; i++) {
    const r = RODS[i];
    if (Math.abs(b.x - r.x) > span || lifted(s, i)) continue;
    const t = s.sides[r.side];
    const w = way(r.side);
    const mine = t.rod === i;
    const striking = mine && t.kick === 2 && !t.met;
    if (mine && t.kick === 1) continue;
    if (mine && t.met && t.kick >= 2 && b.by === i) continue;
    const x1 = r.x + w * (mine ? t.out : 0);
    const x0 = striking ? r.x + w * was[2 + r.side] : x1;
    const lean = mine ? t.lean : 0;
    const near = nearest(i, t.u, b.y);
    for (let k = 0; k < r.men.length; k++) {
      const shift = k === near ? lean : 0;
      const y1 = roundTo(manY(i, k, t.u) + shift, 1);
      if (Math.abs(y1 - b.y) > D + 50) continue;
      const y0 = roundTo(manY(i, k, was[r.side]) + shift, 1);
      if (mine && t.kick === 3) {
        // A foot coming back lets a ball under it be.
        const dx = b.x - x1;
        const dy = b.y - y1;
        if (dx * dx + dy * dy < D * D) continue;
      }
      const m = table.place({ x: x0, y: y0 });
      m.tx = roundTo(x1, 1);
      m.ty = y1;
      m.idle = 0;
      m.pace = table.speed;
      m.vx = striking ? w * SPEEDS[t.power] * 0.75 : 0;
      m.vy = roundTo(t.v * r.travel * 0.6, 0);
      feet.push(m);
      pads.push({ ...still, x: m.tx, y: m.ty });
      ids.push(i);
    }
  }
  const { vx, vy } = b;
  const got = table.step(b, feet, pads);
  s.rail = Math.round(got.rail * 100);
  if (got.rail > 0 && vy * b.vy < 0 && Math.abs(b.y - MID) > MID - CORNER) s.banked = true;
  if (got.into >= 0) return got.into;
  if (got.by >= 0) {
    const i = ids[got.by];
    const side = RODS[i].side;
    const t = s.sides[side];
    if (t.rod === i && t.kick === 2 && !t.met) {
      strike(s, i, feet[got.by].y - t.lean, vx, vy);
      s.luck = drawLuck(random);
    } else if (got.force >= 0.06) {
      if (b.by !== i || b.age > 10) s.luck = drawLuck(random);
      s.hit = Math.max(1, Math.round(got.force * 100));
      const w = way(side);
      if (RODS[i].rank === 0 && ahead(i, b.x) > -6 && b.vx * w < 160) {
        // The keeper turns a save back out.
        b.vx = roundTo(w * Math.max(160, Math.abs(b.vx) * 0.6), 1);
      }
      b.by = i;
      b.side = side;
      b.flow = 0;
      b.age = 0;
      s.banked = false;
    }
  }
  // A ball squeezed between a foot and a wall squirts out along the table.
  for (let j = 0; j < feet.length; j++) {
    const i = ids[j];
    if (s.kicked && b.by === i) continue;
    const dx = b.x - pads[j].x;
    const dy = b.y - pads[j].y;
    if (dx * dx + dy * dy >= (D - 3) * (D - 3)) continue;
    const dir = Math.abs(dx) > 2 ? Math.sign(dx) : way(RODS[i].side);
    b.x = roundTo(pads[j].x + dir * (D + 1));
    b.vx = dir * 380;
    b.vy = roundTo((MID - b.y) * 0.8, 1);
    table.court.fence(b, R);
    b.flow = 0;
    break;
  }
  return -1;
}

/** Keeps a slowing ball rolling to where a player can reach it. */
function settle(s: State) {
  const b = s.ball;
  let v = pace(b);
  if (b.flow === 3) {
    b.vx *= 0.975;
    b.vy *= 0.975;
    v = pace(b);
    if (v > 200 && b.age < 90) {
      b.vx = roundTo(b.vx, 1);
      b.vy = roundTo(b.vy, 1);
      return;
    }
    b.flow = 0;
  }
  if (b.flow) {
    const w = way(b.side);
    if (b.vx * w < 150 || b.age > 150) b.flow = 0;
    else if (b.flow === 1) {
      // The next teammate cushions a soft pass as it rolls under.
      const to = nextRod(b.by);
      if (to >= 0 && ahead(to, b.x) > 0) {
        b.flow = 0;
        b.by = to;
        b.age = 0;
        const u = s.sides[b.side].u;
        if (Math.abs(manY(to, nearest(to, u, b.y), u) - b.y) < WIDE + 10) {
          b.vx *= 0.35;
          b.vy *= 0.35;
          v = pace(b);
          s.hit = 12;
        }
      }
    }
  }
  if (v > 320) {
    b.idle = 0;
    // A ball bouncing straight across drifts along the table.
    if (Math.abs(b.vx) < v * 0.15 && b.age > 15)
      b.vx = roundTo(b.vx + (b.vx < 0 ? -5 : b.vx > 0 ? 5 : way(table.court.half(b.x)) * 5), 1);
    return;
  }
  b.idle = Math.min(999, b.idle + 1);
  const i = rodNear(b.x);
  const r = RODS[i];
  const u = s.sides[r.side].u;
  const outer = r.men[r.men.length - 1] + r.travel - 6;
  let gy = clampTo(b.y, MID - outer, MID + outer);
  gy = clampTo(gy, 40, H - 40);
  if (b.idle > DRIFT) gy = manY(i, nearest(i, u, b.y), u);
  const dx = restX(i) - b.x;
  const dy = gy - b.y;
  // The dip pulls harder the slower the ball rolls.
  const grip = (1 - v / 320) * 0.1 + 0.03;
  const pull = b.idle > DRIFT ? 200 : 170;
  const tx = clampTo(dx * 4, -pull, pull);
  const ty = clampTo(dy * 4, -pull, pull);
  b.vx += (tx - b.vx) * grip;
  b.vy += (ty - b.vy) * grip;
  // Under a rod, a ball beside a player slips past rather than resting on them.
  const a = ahead(i, b.x);
  if (a < D && a > -D - 10) {
    const off = b.y - manY(i, nearest(i, u, b.y), u);
    if (Math.abs(off) < D + 2) {
      const out = off === 0 ? (b.y < MID ? 1 : -1) : Math.sign(off);
      b.vy += out * 14;
    }
  }
  b.vx = roundTo(b.vx, 1);
  b.vy = roundTo(b.vy, 1);
}

/** Rolls a ball nobody plays over to the nearest rod of the other side. */
function giveAway(s: State) {
  const b = s.ball;
  const from = rodNear(b.x);
  const to = focusOf(s, 1 - RODS[from].side);
  const u = s.sides[RODS[to].side].u;
  const dx = restX(to) - b.x;
  const dy = manY(to, nearest(to, u, b.y), u) - b.y;
  const d = Math.sqrt(dx * dx + dy * dy) || 1;
  const v = 220 + d * 2;
  b.vx = roundTo((dx / d) * v, 1);
  b.vy = roundTo((dy / d) * v, 1);
  b.by = from;
  b.side = RODS[from].side;
  b.flow = 3;
  b.age = b.idle = b.stale = 0;
}

/** Steps left before an unplayed ball rolls over, or -1 while that is far off. */
export function staleLeft(s: State) {
  const left = STALE - s.ball.stale;
  return s.phase === 'play' && !s.over && left <= WARN ? Math.max(0, left) : -1;
}

export function step(s: State, inputs: unknown[], random: Random) {
  if (s.over) return;
  const b = s.ball;
  s.hit = s.rail = 0;
  s.kicked = false;
  const phase = clock.tick(s, b.flow === 2 && b.age < 60);
  const pads = s.sides.map((t, i) => read(t, inputs[i]));
  if (phase === 'over') return;
  const was = [s.sides[0].u, s.sides[1].u, s.sides[0].out, s.sides[1].out];
  for (let i = 0; i < 2; i++) slide(s.sides[i], pads[i]);
  if (phase === 'restart') {
    serve(s, s.next, random);
    clock.ready(s, 0.5);
    return;
  }
  if (phase === 'pause') {
    if (b.vx !== 0 || b.vy !== 0) {
      table.coast(b);
      if (b.x < -R * 1.6 || b.x > W + R * 1.6) {
        b.x = clampTo(b.x, -R * 1.6, W + R * 1.6);
        b.vx = b.vy = 0;
      }
    }
    return;
  }
  if (phase !== 'play') return;

  for (let i = 0; i < 2; i++) {
    const t = s.sides[i];
    const pad = pads[i];
    const aimed = !!pad.swap && (pad.pick ?? -1) >= 0 && pad.pick! < ANGLES * SPEEDS.length;
    const free = (t.kick === 0 && t.wait === 0) || (t.kick === 3 && t.met);
    if (free && (pad.pressed || pad.alt || aimed)) {
      const push = pad.pointing ? clampTo(t.v / 3, -1, 1) : pad.y;
      const carry = push * CARRY;
      if (aimed) {
        const p = pad.pick!;
        const slope = (((p % ANGLES) / (ANGLES - 1)) * 2 - 1) * STEEP;
        begin(t, Math.floor(p / ANGLES), slope + carry * 0.3);
      } else begin(t, pad.pressed ? PLAIN : SOFT, carry);
    }
    if (t.kick === 1) {
      // Measure the stroke from where the wind-up leaves the foot.
      swing(s, i);
      was[2 + i] = t.out;
    }
    stride(s, i);
  }

  b.age = Math.min(b.age + 1, 999);
  b.stale++;
  const vy = b.vy;
  const into = roll(s, was, random);
  for (const t of s.sides)
    if (t.kick === 2 && t.out >= FRONT) {
      t.kick = 3;
      t.wait = FOLLOW;
    }
  if (into >= 0) {
    const scorer = 1 - into;
    const bank = s.banked && b.flow > 0 && b.side === scorer;
    b.vx = -way(into) * 300;
    b.vy = roundTo(vy * 0.3, 1);
    clock.score(s, scorer, 1, bank ? 'bank' : 'goal');
    s.next = into;
    return;
  }
  settle(s);
  if (b.stale > STALE) giveAway(s);
}
