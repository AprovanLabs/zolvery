import { clampTo, type Seat, type Strength } from 'zolvery';
import {
  controls,
  footX,
  goalX,
  H,
  LINEUP,
  MID,
  MOUTH,
  manY,
  nearest,
  openAim,
  R,
  RATE,
  RODS,
  receiver,
  rodNear,
  rodOf,
  room,
  type State,
  slideFor,
  slopeTo,
  way,
} from './table';

const SKILL = {
  easy: { speed: 0.45, lag: 12, miss: 40, hold: 80, smart: 0.3, pass: 0.35, quick: 0.05, err: 60 },
  medium: { speed: 0.65, lag: 7, miss: 24, hold: 55, smart: 0.6, pass: 0.55, quick: 0.25, err: 36 },
  hard: { speed: 0.9, lag: 4, miss: 12, hold: 36, smart: 0.9, pass: 0.7, quick: 0.55, err: 16 },
};

/** Where the ball crosses `x`, counting bounces off the side walls. */
function crossing(s: State, x: number) {
  const b = s.ball;
  if (!b.vx) return b.y;
  const span = H - 2 * R;
  const y = b.y - R + (b.vy * (x - b.x)) / b.vx;
  const m = ((y % (2 * span)) + 2 * span) % (2 * span);
  return R + (m > span ? 2 * span - m : m);
}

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

/** The first rod of `side` the loose ball will reach, or -1. */
function ahead(s: State, side: Seat) {
  const b = s.ball;
  let best = -1;
  for (const i of LINEUP[side]) {
    const gap = (RODS[i].x - b.x) * Math.sign(b.vx);
    if (gap > -10 && (best < 0 || gap < (RODS[best].x - b.x) * Math.sign(b.vx))) best = i;
  }
  return best;
}

export function choose(s: State, seat: Seat, strength: Strength) {
  const k = SKILL[strength] ?? SKILL.medium;
  const t = s.sides[seat];
  const b = s.ball;
  const c = { taps: t.taps, alts: t.alts, aims: t.aims, slope: undefined as number | undefined };
  const go = (u: number, most = k.speed) =>
    controls({ push: clampTo((u - t.u) * 8, -most, most) }, c);
  if (s.phase !== 'play' || s.over) return go(t.u);
  const [miss, roll, other] = s.luck;
  const smart = roll < k.smart;

  if (b.has >= 0 && b.side === seat) {
    const rod = rodOf(b.has);
    const man = b.has % 8;
    const rank = RODS[rod].rank;
    const x = footX(rod);
    const to = rank < 3 ? receiver(s, rod) : -1;
    const lane =
      to < 0 ? -99 : room(s, seat, x, b.y, RODS[rodOf(to)].x, manY(rodOf(to), to % 8, t.u));
    const oneTouch = b.fed && other < k.quick && rank >= 2;
    const wait = oneTouch ? 8 : k.hold * (0.6 + other * 0.8);
    const g = openAim(s, seat, x, b.y);
    const open = room(s, seat, x, b.y, goalX(seat), g);
    if (b.age >= wait) {
      const passing =
        to >= 0 &&
        !oneTouch &&
        (rank < 2 ? other < k.pass + 0.3 || open < 0 : other < k.pass && open < 15 && lane > 0);
      if (passing && (lane > -5 || rank < 2 || !smart)) c.alts++;
      else {
        const target = smart ? g : MID + miss * (MOUTH - 30);
        c.aims++;
        c.slope = slopeTo(seat, x, b.y, target + (other * 2 - 1) * k.err);
      }
      return go(t.u);
    }
    if (oneTouch) return go(t.u);
    // Slide to a spot chosen for this possession, or hunt for a lane.
    let spot = clampTo(miss * 0.9, -0.9, 0.9);
    if (smart && rank >= 2) {
      let top = -Infinity;
      for (let i = -3; i <= 3; i++) {
        const u = i * 0.3;
        const y = manY(rod, man, u);
        const score =
          Math.min(50, room(s, seat, x, y, goalX(seat), MID + (y - MID) * 0.5)) -
          Math.abs(u - miss * 0.6) * 20;
        if (score > top) {
          top = score;
          spot = u;
        }
      }
    }
    return go(spot, k.speed * 0.8);
  }

  if (b.has >= 0) {
    // Guard the way to goal with the next rod in front of the carrier.
    const from = RODS[rodOf(b.has)].x;
    let guard = LINEUP[seat][0];
    for (const i of LINEUP[seat]) {
      const gap = (RODS[i].x - from) * -way(seat);
      if (gap > 0 && gap < (RODS[guard].x - from) * -way(seat)) guard = i;
    }
    const f = (RODS[guard].x - from) / (goalX(b.side) - from);
    const y = b.y + (MID - b.y) * f + miss * k.miss;
    if (b.age < k.lag * 1.5) return go(t.u);
    return go(cover(guard, t.u, y), k.speed * 0.7);
  }

  const moving = Math.abs(b.vx) > 200;
  if (moving) {
    if (b.flight === 'pass' && b.side === seat) {
      if (b.to < 0) return go(t.u);
      return go(cover(b.to, t.u, crossing(s, footX(b.to))));
    }
    const i = ahead(s, seat);
    if (i < 0 || (b.age < k.lag && b.side !== seat)) return go(t.u);
    return go(cover(i, t.u, crossing(s, RODS[i].x) + miss * k.miss * 0.5));
  }
  // Chase a loose ball with whichever rod is near it.
  let rod = rodNear(b.x);
  if (RODS[rod].side !== seat) {
    rod = LINEUP[seat].reduce((p, i) =>
      Math.abs(RODS[i].x - b.x) < Math.abs(RODS[p].x - b.x) ? i : p,
    );
  }
  if (b.age > k.lag + 6 && Math.abs(RODS[rod].x - b.x) < 45 && t.swing === 0 && roll < 0.3) {
    const m = nearest(rod, t.u, b.y);
    if (Math.abs(manY(rod, m, t.u) - b.y) < 25 && s.t % RATE < 30) c.taps++;
  }
  return go(cover(rod, t.u, b.y + miss * k.miss * 0.3));
}
