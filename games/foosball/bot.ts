import { clampTo, type Seat, type Strength } from 'zolvery';
import {
  ahead,
  type Counts,
  controls,
  D,
  focusOf,
  inReach,
  kickSlope,
  LINEUP,
  MID,
  MOUTH,
  manY,
  nearest,
  nextRod,
  PLAIN,
  pace,
  R,
  RATE,
  RODS,
  restX,
  rodNear,
  room,
  SOFT,
  STEEP,
  type State,
  slideFor,
  table,
  way,
} from './table';

const SKILL = {
  easy: { speed: 0.45, lag: 14, miss: 40, wait: 30, smart: 0.25, err: 0.25, power: 2, first: 0.15 },
  medium: {
    speed: 0.62,
    lag: 10,
    miss: 30,
    wait: 16,
    smart: 0.7,
    err: 0.12,
    power: 3,
    first: 0.45,
  },
  hard: { speed: 0.8, lag: 7, miss: 22, wait: 10, smart: 0.9, err: 0.08, power: 3, first: 0.65 },
};

/** The slide that brings the nearest player of `rod` to `y`. */
function cover(rod: number, u: number, y: number) {
  let best = u;
  let cost = Infinity;
  for (let k = 0; k < RODS[rod].men.length; k++) {
    const to = slideFor(rod, k, y);
    const c = Math.abs(manY(rod, k, to) - y) * 4 + Math.abs(to - u) * RODS[rod].travel;
    if (c < cost) {
      cost = c;
      best = to;
    }
  }
  return best;
}

/** The first rod of `side` the moving ball will reach, or -1. */
function upcoming(s: State, side: Seat) {
  const b = s.ball;
  const dir = Math.sign(b.vx);
  let best = -1;
  for (const i of LINEUP[side]) {
    const gap = (RODS[i].x - b.x) * dir;
    if (gap > -10 && (best < 0 || gap < (RODS[best].x - b.x) * dir)) best = i;
  }
  return best;
}

const EDGE = MOUTH - R - 10;

/** Picks the slope and strength of a kick. */
function plan(s: State, rod: number, smart: boolean, power: number, lean: number) {
  const b = s.ball;
  const { side, rank } = RODS[rod];
  const gx = table.court.goal(side).x;
  const far = Math.abs(gx - b.x);
  const to = nextRod(rod);
  if (!smart) {
    const g = MID + lean * EDGE * 1.3;
    return { slope: clampTo((g - b.y) / far, -STEEP, STEEP), power: rank < 2 ? PLAIN : power };
  }
  let best = 0;
  let top = -Infinity;
  for (let i = -3; i <= 3; i++) {
    const g = MID + (i / 3) * EDGE;
    const slope = (g - b.y) / far;
    if (Math.abs(slope) > STEEP) continue;
    const score = Math.min(50, room(s, side, b.x, b.y, gx, g)) - Math.abs(i / 3 - lean) * 8;
    if (score > top) {
      top = score;
      best = slope;
    }
  }
  if (to < 0 || (rank >= 2 && top > 5) || top > 25) return { slope: best, power };
  // No way through to goal: find an open lane up the table.
  const tx = restX(to);
  const run = Math.abs(tx - b.x);
  let lane = best;
  let most = -Infinity;
  for (let i = -5; i <= 5; i++) {
    const slope = (i / 5) * STEEP * 0.9;
    const y = b.y + slope * run;
    if (y < 50 || y > 2 * MID - 50) continue;
    const score = Math.min(45, room(s, side, b.x, b.y, tx, y)) - Math.abs(y - MID) * 0.08;
    if (score > most) {
      most = score;
      lane = slope;
    }
  }
  return { slope: lane, power: rank < 2 && most > 10 ? SOFT : PLAIN };
}

export function choose(s: State, seat: Seat, strength: Strength) {
  const k = SKILL[strength] ?? SKILL.medium;
  const t = s.sides[seat];
  const b = s.ball;
  const c: Counts = { taps: t.taps, alts: t.alts, aims: t.aims };
  const go = (u: number, most = k.speed) =>
    controls({ push: clampTo((u - t.u) * 8, -most, most) }, c);
  if (s.phase !== 'play' || s.over) return go(t.u * 0.9, 0.3);
  const [l0, l1, l2] = s.luck;
  const miss = seat ? -l0 : l0;
  const roll = seat ? l2 : l1;
  const other = seat ? l1 : l2;
  const smart = roll < k.smart;
  const w = way(seat);
  const v = pace(b);
  const along = b.vx * w;

  const rod = focusOf(s, seat);
  const free = (t.kick === 0 && t.wait === 0) || (t.kick === 3 && t.met);
  if (t.kick === 1 || t.kick === 2) return go(t.u);

  const kick = (i: number) => {
    const off = b.y - manY(i, nearest(i, t.u, b.y), t.u);
    const p = plan(s, i, smart, k.power, miss);
    c.aims++;
    c.slope = p.slope - (smart ? kickSlope(0, off) : 0) + (other * 2 - 1) * k.err;
    c.power = p.power;
    return go(t.u);
  };

  if (free && inReach(s, rod)) {
    const off = Math.abs(b.y - manY(rod, nearest(rod, t.u, b.y), t.u));
    const a = ahead(rod, b.x);
    if (v < 320) {
      if (off < D * 0.8 && (b.idle > k.wait * (0.6 + other) || b.stale > RATE * 2.5))
        return kick(rod);
    } else if (other < k.first && off < D && a > -20 && a < 45 && b.by !== rod) return kick(rod);
  }

  if (Math.abs(along) > 220) {
    if (b.age < k.lag && b.side !== seat) return go(t.u);
    const i = upcoming(s, seat);
    if (i < 0) return go(t.u);
    // Let a hard kick of our own run on.
    if (b.flow === 2 && b.side === seat && along > 0) return go(t.u);
    const y = table.crossing(b, RODS[i].x) + miss * k.miss;
    return go(cover(i, t.u, y));
  }

  const home = rodNear(b.x);
  if (RODS[home].side === seat) {
    if (b.age < k.lag) return go(t.u);
    return go(cover(home, t.u, b.y + miss * k.miss * 0.25));
  }
  // Guard the way from their rod to our goal.
  let guard = LINEUP[seat][0];
  for (const i of LINEUP[seat]) {
    const gap = (RODS[i].x - b.x) * -w;
    if (gap > 0 && gap < (RODS[guard].x - b.x) * -w) guard = i;
  }
  // Give the side receiving a serve a moment before closing in.
  if (b.by < 0 && b.age < 40 + k.lag * 3) return go(t.u);
  const f = (RODS[guard].x - b.x) / (table.court.home(seat).x - b.x);
  const y = b.y + (MID - b.y) * f + miss * k.miss;
  if (b.age < k.lag) return go(t.u);
  return go(cover(guard, t.u, y), k.speed * 0.8);
}
