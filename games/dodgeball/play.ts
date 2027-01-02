import {
  clampTo,
  gapBetween as gap,
  type Pad,
  type PlayBall,
  type PlayState,
  type Point,
  type Random,
  type Runner,
  roundTo,
  type Seat,
  type ShotMeterState,
  type ShotRelease,
  type SportBall,
  type SportSide,
  type SportSpot,
  type SquadStart,
  scoreOn,
  shotMeter,
  sportPlay,
  yieldsSeat,
} from 'zolvery';

export const W = 900;
export const H = 560;
export const CX = W / 2;
export const MID = H / 2;
export const R = 13;
export const SIZE = 21;
export const RUN = 270;
export const RATE = 60;
/** How far runners stay from the middle line. */
export const GAP = 40;
/** Furthest from their own end a runner can stand. */
export const FRONT = CX - GAP - SIZE;

export const FREEZE = 5;
export const HOLD = 5 * RATE;
/** Steps hands stay out for a catch. */
export const CATCH = 16;
/** Steps a fast throw takes off the end of that. */
const TIGHT = 5;
/** Steps to recover after a catch that missed. */
export const FUMBLE = 30;
export const DODGE = 12;
export const REST = 60;
/** Steps a runner just freed can't be hit. */
export const SAFE = 45;
export const HIT = 27;
export const GRAB = 44;
const PICKUP = 40;
export const FAST = 820;
export const SLOW = 580;
/** Steps a note stays over a runner. */
export const NOTE = 50;

export const GOAL = 10;
export const secondsFor = (goal: number) => (goal <= 6 ? 75 : goal <= GOAL ? 110 : 150);

/** Letting go sooner than `tap` waits for a second press, so every throw has a wind-up. */
export const meter = shotMeter({
  rate: RATE,
  peak: 0.42,
  most: 0.72,
  tap: 0.2,
  range: [180, 600],
  window: [0.115, 0.05],
  fresh: 0.03,
  bounds: [0.04, 0.14],
  calm: 0,
  fade: 0.15,
});
/** Steps of wind-up before a throw that ran out of time. */
export const FORCED = 16;

export interface Ball extends PlayBall {
  /** The throw meter of whoever holds it. */
  m: ShotMeterState;
  /** The runner aimed at, or -1. */
  at: number;
  /** Chance for computer players, drawn when taken and when thrown. */
  luck: number;
}

export interface State extends PlayState {
  ball: Ball;
  /** Per runner: steps left reaching for a catch, then below 0 while recovering. */
  grab: number[];
  /** Per runner: steps left safe after thawing. */
  safe: number[];
  /** The latest hit or catch, as [runner, points, steps left]. */
  pop: number[];
}

export const sport = sportPlay<State>({
  court: { width: W, height: H, halves: GAP },
  size: 3,
  rate: RATE,
  radius: SIZE,
  speed: RUN,
  grip: 0.3,
  ball: { r: R, ahead: 30, drag: 1.5, flightDrag: 0 },
  dash: { speed: 640, time: DODGE / RATE, rest: REST / RATE },
  steal: false,
  safe: { take: 0, start: 0 },
  switching: { auto: false, claim: false },
  freeze: FREEZE,
  // Each side has a ball in front of its first runner, and the third is up for grabs.
  balls: [
    { x: 300, y: MID },
    { x: W - 300, y: MID },
    { x: CX, y: MID + 170 },
  ],
  ready: 0.5,
  overtime: 40,
  lineup: () => [
    [150, 0],
    [150, -170],
    [150, 170],
  ],
});
const { way, at, depth } = sport.court;

export function start(goal: number, random: Random, seats = 2, squad?: SquadStart): State {
  const base = sport.start({ goal, seconds: secondsFor(goal), sides: seats, squad }, random);
  const s: State = {
    ...(base as State),
    grab: base.p.map(() => 0),
    safe: base.p.map(() => 0),
    pop: [-1, 0, 0],
  };
  for (const b of balls(s)) Object.assign(b, { m: meter.start(), at: -1, luck: 0 });
  if (random.next() < 0.5) balls(s)[2].y = MID - 170;
  for (const t of s.seats) t.to = -1;
  return s;
}

export const balls = (s: State) => sport.balls(s) as Ball[];
export const frozen = (s: State, i: number) => sport.frozen(s, i);
export const thrown = (b: SportBall) => b.flight === 'shot' || b.flight === 'quick';
export const held = (s: State, i: number) => sport.held(s, i) as Ball | undefined;
/** Whether time ran out on this ball, so it is about to be thrown. */
export const forced = (b: Ball) => b.has >= 0 && b.age >= HOLD - FORCED;
/** Whether a person may be steering runner `i`. */
const led = (s: State, i: number) => {
  const k = sport.seatOf(s, i);
  return k >= 0 && k < (s.squad?.n ?? s.seats.length) && !yieldsSeat(s, k);
};
export const isLoose = (b: SportBall) => b.has < 0 && !b.flight;
const pace = (b: SportBall) => Math.sqrt(b.vx * b.vx + b.vy * b.vy);
const roll = (random: Random) => Math.floor(random.next() * 1000);
/** A number from 0 to 1 that stays put for one `luck` and `salt`. */
export const chance = (luck: number, salt: number) =>
  ((((luck * 7919 + salt * 104729) % 9973) * 31) % 1000) / 1000;

/** Whether runner `i` may pick up a loose ball. */
export function canTake(s: State, i: number, b: SportBall) {
  if (frozen(s, i) || held(s, i)) return false;
  return sport.court.depth(sport.sideOf(i), b.x) <= CX + 1;
}

/** Opponents of `side` worth throwing at. */
export const targets = (s: State, side: SportSide) =>
  sport.members(1 - side).filter((j) => !frozen(s, j));

/** Steps until thrown ball `b` passes runner `p`, or -1 when it misses by more than `room`. */
export function arrival(b: SportBall, p: SportSpot, room = HIT + 6) {
  const v2 = b.vx * b.vx + b.vy * b.vy;
  if (v2 < 100) return -1;
  const dx = p.x - b.x;
  const dy = p.y - b.y;
  const t = (dx * b.vx + dy * b.vy) / v2;
  if (t < -0.02) return -1;
  const ex = dx - b.vx * t;
  const ey = dy - b.vy * t;
  if (ex * ex + ey * ey > room * room) return -1;
  const back = Math.sqrt(Math.max(0, HIT * HIT - ex * ex - ey * ey) / v2);
  return Math.max(0, (t - back) * RATE);
}

/** The thrown ball that reaches runner `i` soonest. */
export function threat(s: State, i: number, room?: number) {
  const side = sport.sideOf(i);
  let ball: Ball | null = null;
  let soon = Infinity;
  for (const b of balls(s)) {
    if (!thrown(b) || b.side === side) continue;
    const n = arrival(b, s.p[i], room);
    if (n >= 0 && n < soon) {
      soon = n;
      ball = b;
    }
  }
  return ball ? { ball, soon } : null;
}

/** Half the green zone for a throw by runner `i` at runner `to`. */
export function windowOf(s: State, i: number, to: number, b: SportBall) {
  const far = to < 0 ? 600 : gap(s.p[i], s.p[to]);
  return meter.window({ far, fresh: b.fed && b.age < 90 });
}

function face(p: Runner, to: SportSpot, k = 1) {
  const d = gap(p, to);
  if (d < 1) return;
  const fx = p.fx + ((to.x - p.x) / d - p.fx) * k;
  const fy = p.fy + ((to.y - p.y) / d - p.fy) * k;
  const l = Math.sqrt(fx * fx + fy * fy);
  p.fx = l > 0.1 ? fx / l : (to.x - p.x) / d;
  p.fy = l > 0.1 ? fy / l : (to.y - p.y) / d;
}

function carry(s: State, b: Ball) {
  sport.hold(s, b);
  if (b.m.rise > 0) {
    // Draw the ball back over the shoulder.
    const p = s.p[b.has];
    const k = Math.min(1, b.m.rise / meter.peak);
    const ahead = 30 - 44 * k;
    const aside = 26 * k;
    b.x = p.x + p.fx * ahead - p.fy * aside;
    b.y = p.y + p.fy * ahead + p.fx * aside;
    sport.court.fence(b, R + 1);
    b.x = roundTo(b.x, 1);
    b.y = roundTo(b.y, 1);
  }
}

function take(s: State, i: number, b: Ball, random: Random) {
  sport.take(s, i, random, b);
  meter.reset(b.m);
  b.at = -1;
  b.m.rel = 2;
  b.luck = roll(random);
  s.grab[i] = 0;
  carry(s, b);
}

function loose(s: State, b: Ball) {
  sport.drop(s, b);
  meter.reset(b.m);
  b.at = -1;
  b.age = 0;
}

function score(s: State, side: SportSide, i: number, points: number, call: string) {
  s.pop = [i, points, NOTE];
  scoreOn(sport.clock, s, side, points, call, points > 1 ? 1 : 0.8);
}

/** How good a target runner `j` is for runner `i`. */
function worth(s: State, i: number, j: number) {
  return -gap(s.p[i], s.p[j]) * 0.6 - (s.safe[j] > 10 ? 200 : 0);
}

export function aimFor(s: State, i: number, b: Ball, push?: Point, point?: Point) {
  const p = s.p[i];
  const m = push ? Math.sqrt(push[0] * push[0] + push[1] * push[1]) : 0;
  return sport.pick(s, i, targets(s, sport.sideOf(i)), {
    point,
    was: b.at,
    worth(j) {
      if (point) return 0;
      if (!push || m < 0.3) return worth(s, i, j);
      const q = s.p[j];
      const along = ((q.x - p.x) * push[0] + (q.y - p.y) * push[1]) / ((gap(p, q) || 1) * m);
      return along * 900 + worth(s, i, j) * 0.3;
    },
  });
}

function windUp(s: State, b: Ball, down: boolean) {
  if (b.at < 0 || frozen(s, b.at)) b.at = aimFor(s, b.has, b);
  meter.begin(b.m, windowOf(s, b.has, b.at, b), down);
  s.p[b.has].dash = 0;
}

function fire(s: State, b: Ball, r: ShotRelease, random: Random) {
  const i = b.has;
  const p = s.p[i];
  const side = sport.sideOf(i);
  const grade = r.timing;
  const miss = 1 - r.quality;
  meter.reset(b.m);
  let v = grade === 0 ? FAST : SLOW - miss * 90;
  let to: SportSpot;
  if (b.at >= 0) {
    const q = s.p[b.at];
    // Even a throw from close by stays in the air long enough to answer.
    v = Math.min(v, Math.max(420, gap(p, q) / (grade === 0 ? 0.3 : 0.4)));
    // Lead a runner, but not one in the middle of a dodge.
    to = sport.lead(p, q, v, q.dash > 0 ? 0.2 : 0.85);
    sport.court.keep(to, SIZE, 1 - side);
    if (grade !== 0) {
      const d = gap(p, to) || 1;
      const off = (random.next() * 2 - 1) * (8 + miss * 34) * clampTo(d / 400, 0.5, 1.4);
      to = { x: to.x - ((to.y - p.y) / d) * off, y: to.y + ((to.x - p.x) / d) * off };
    }
  } else to = { x: at(1 - side, 120), y: p.y };
  const aimed = b.at;
  sport.send(s, to.x, to.y, v, grade === 0 ? 'quick' : 'shot', b);
  b.at = aimed;
  b.luck = roll(random);
}

/** Sidesteps the way pushed, or out of the path of the nearest throw. */
function dodge(s: State, i: number, dx: number, dy: number) {
  const p = s.p[i];
  if (p.rest > 0 || frozen(s, i) || s.grab[i] < 0) return false;
  let m = Math.sqrt(dx * dx + dy * dy);
  if (m < 0.3) {
    const t = threat(s, i, 90);
    if (t) {
      const v = pace(t.ball);
      const ux = t.ball.vx / v;
      const uy = t.ball.vy / v;
      const cross = ux * (p.y - t.ball.y) - uy * (p.x - t.ball.x);
      let turn = cross >= 0 ? 1 : -1;
      const y = p.y + ux * turn * 120;
      if (y < 30 || y > H - 30) turn = -turn;
      dx = -uy * turn;
      dy = ux * turn;
    } else {
      dx = 0;
      dy = p.y < MID ? 1 : -1;
    }
    m = 1;
  }
  const b = held(s, i);
  if (b) meter.reset(b.m);
  s.grab[i] = 0;
  return sport.dash(p, dx / m, dy / m);
}

function reach(s: State, i: number) {
  if (s.grab[i] !== 0 || frozen(s, i) || held(s, i) || s.p[i].dash > 0) return;
  s.grab[i] = CATCH;
}

function thaw(s: State, i: number) {
  sport.thaw(s, i);
  s.safe[i] = SAFE;
}

function strike(s: State, b: Ball, j: number, vx: number, vy: number, random: Random) {
  const q = s.p[j];
  const side = sport.sideOf(j);
  const open = b.flight === 'quick' ? s.grab[j] > TIGHT : s.grab[j] > 0;
  if (open && !held(s, j)) {
    take(s, j, b, random);
    b.fed = true;
    q.vx = vx * 0.25;
    q.vy = vy * 0.25;
    for (const k of sport.members(side)) if (frozen(s, k)) thaw(s, k);
    score(s, side, j, 2, 'catch');
    return;
  }
  const own = held(s, j);
  if (own) {
    loose(s, own);
    own.vx = roundTo(-way(side) * 260);
    own.vy = roundTo((q.y < MID ? 1 : -1) * (160 + random.next() * 120));
  }
  sport.freeze(s, j);
  s.grab[j] = 0;
  const from = b.side;
  loose(s, b);
  b.by = -1;
  // Bounce back off the runner, often across the line.
  b.vx = roundTo(-vx * 0.5);
  b.vy = roundTo(vy * 0.3 + (random.next() * 2 - 1) * 220);
  score(s, from, j, 1, 'hit');
}

/** How near runner `i` must be to pick up `b`. In the strip between the sides they reach further. */
function reachFor(i: number, b: SportBall) {
  return Math.max(PICKUP, sport.court.depth(sport.sideOf(i), b.x) - FRONT + 14);
}

/** Of those who can reach a loose ball at once, the nearest, with ties left to chance. */
function taker(s: State, b: Ball, got: number, random: Random) {
  if (Math.abs(b.x - CX) > GAP + SIZE) return got;
  let best = got;
  let near = gap(s.p[got], b);
  for (let i = 0; i < s.p.length; i++) {
    if (i === got || s.p[i].cool > 0 || !canTake(s, i, b)) continue;
    const d = gap(s.p[i], b);
    if (d > reachFor(i, b) + 6) continue;
    if (d < near - 4 || (d < near + 4 && random.next() < 0.5)) {
      best = i;
      near = d;
    }
  }
  return best;
}

function fly(s: State, b: Ball, random: Random) {
  const live = thrown(b);
  const { vx, vy } = b;
  let walled = false;
  const got = sport.fly(s, {
    ball: b,
    reach(i) {
      if (frozen(s, i) || held(s, i)) {
        if (!live || sport.sideOf(i) === b.side || frozen(s, i) || s.safe[i] > 0) return 0;
        return s.p[i].dash > 3 ? 0 : HIT;
      }
      if (live) {
        if (sport.sideOf(i) === b.side || s.p[i].dash > 3) return 0;
        if (s.grab[i] > (b.flight === 'quick' ? TIGHT : 0)) return GRAB;
        return s.safe[i] > 0 ? 0 : HIT;
      }
      return s.p[i].cool > 0 || !canTake(s, i, b) ? 0 : reachFor(i, b);
    },
    bump() {
      walled = true;
    },
  });
  if (got >= 0) {
    if (live) strike(s, b, got, vx, vy, random);
    else take(s, taker(s, b, got, random), b, random);
    return;
  }
  if (live && walled) {
    loose(s, b);
    b.vx *= 0.6;
    b.vy *= 0.6;
  }
  if (!b.flight) {
    // Balls roll out of the strip between the sides.
    const off = b.x - CX;
    if (Math.abs(off) < CX - FRONT && b.age > 0 && pace(b) < 200 && (b.by >= 0 || b.m.rel !== 2)) {
      const to = Math.abs(off) < 1 ? (b.luck % 2 ? 1 : -1) : off < 0 ? -1 : 1;
      b.vx = to * 200;
    } else if (pace(b) < 12) b.vx = b.vy = 0;
    // A ball left lying on a side where everyone is frozen rolls over the line.
    const side = sport.court.half(b.x);
    if (b.age > 60 && !targets(s, 1 - side).length) {
      b.vx = way(side) * 320;
      b.vy = 0;
    } else if (pace(b) < 150) {
      // Roll clear of a frozen runner so it can be seen and reached.
      for (const j of sport.members(side)) {
        const q = s.p[j];
        const d = gap(q, b);
        if (frozen(s, j) && d < 56) {
          const ux = d > 1 ? (b.x - q.x) / d : -way(side);
          const uy = d > 1 ? (b.y - q.y) / d : 0;
          b.vx = ux * 150;
          b.vy = uy * 150;
        }
      }
    }
  }
  b.x = roundTo(b.x, 1);
  b.y = roundTo(b.y, 1);
  b.vx = roundTo(b.vx, 0);
  b.vy = roundTo(b.vy, 0);
}

/** The runner Switch would take: one with a ball, then one near a ball, passing over frozen ones. */
export function nextFor(s: State, seat: Seat) {
  const t = s.seats[seat];
  const free = sport.free(s, seat);
  if (!free.length) return -1;
  if (t.cycle > 0) return sport.next(s, seat);
  let best = -1;
  let top = -Infinity;
  for (const i of free) {
    const v = pull(s, i);
    if (v > top) {
      top = v;
      best = i;
    }
  }
  return best;
}

/** How much a seat would want to steer runner `i`. */
export function pull(s: State, i: number) {
  if (frozen(s, i)) return -2000 - (s.p[i].stun ?? 0);
  if (held(s, i)) return 500;
  let near = 900;
  for (const b of balls(s))
    if (isLoose(b) && canTake(s, i, b)) near = Math.min(near, gap(s.p[i], b));
  return -near;
}

/** What one runner does in a step, whether a person or a computer steers. */
export interface Move {
  dx: number;
  dy: number;
  /** Share of full speed. */
  k: number;
  main?: boolean;
  down?: boolean;
  alt?: boolean;
  /** The runner a computer aims at. */
  aim?: number;
}

function drive(s: State, i: number, m: Move, random: Random, pad?: Pad) {
  const p = s.p[i];
  const side = sport.sideOf(i);
  if (frozen(s, i)) return;
  const b = held(s, i);
  if (m.alt) dodge(s, i, m.dx, m.dy);
  if (sport.dashing(p)) return;

  if (b) {
    const late = forced(b);
    if (m.aim !== undefined && m.aim >= 0) {
      if (!late) b.at = m.aim;
    } else if (pad && !late) {
      const point: Point | undefined =
        pad.pointing && sport.court.half(pad.x) !== side ? [pad.x, pad.y] : undefined;
      // While winding up the controls aim.
      const steer = (b.m.rise > 0 || m.main) && !pad.pointing;
      b.at = aimFor(s, i, b, steer ? [m.dx, m.dy] : undefined, point);
    } else if (b.at < 0 || frozen(s, b.at)) b.at = aimFor(s, i, b);

    if (b.m.rise > 0) {
      sport.move(p, m.dx, m.dy, RUN * 0.25, 0.3);
      if (b.at >= 0) face(p, s.p[b.at], 0.5);
      if (late && b.m.latch) {
        b.m.rise++;
        if (b.age >= HOLD) fire(s, b, meter.judge(b.m.win + 10, b.m.win, b.m, i), random);
        return;
      }
      const keys = { held: !!m.down, pressed: !!m.main && b.m.rise >= meter.tap } as Pad;
      const r = meter.step(b.m, keys, b.m.win, i);
      if (r) fire(s, b, r, random);
      return;
    }
    if (late) return windUp(s, b, false);
    if (m.main) return windUp(s, b, !!m.down);
    sport.move(p, m.dx, m.dy, RUN * 0.92 * m.k);
    if (b.at >= 0) face(p, s.p[b.at], 0.3);
    return;
  }

  if (m.main) reach(s, i);
  const g = s.grab[i];
  const slow = g > 0 ? 0.35 : g < 0 ? 0.6 : 1;
  sport.move(p, m.dx, m.dy, RUN * slow * m.k);
  const t = threat(s, i, 120);
  if (t) face(p, t.ball, 0.5);
  else {
    let foe: SportSpot | null = null;
    let near = Infinity;
    for (const o of balls(s))
      if (o.has >= 0 && o.side !== side) {
        const d = gap(p, o);
        if (d < near) {
          near = d;
          foe = s.p[o.has];
        }
      }
    face(p, foe ?? { x: p.x + way(side) * 200, y: p.y }, 0.2);
  }
}

function act(s: State, seat: Seat, pad: Pad, random: Random) {
  const t = s.seats[seat];
  const [dx, dy] = sport.push(s, seat, pad);
  if (pad.swap) {
    const to = (pad.pick ?? -1) >= 0 ? pad : { ...pad, pick: nextFor(s, seat) };
    if ((to.pick ?? -1) >= 0 && sport.switchFor(s, seat, to)) {
      const b = held(s, t.on);
      // A wind-up taken over carries on to a second press.
      if (b && b.m.rise > 0) b.m.latch = true;
      return;
    }
  }
  drive(s, t.on, { dx, dy, k: 1, main: pad.pressed, down: pad.held, alt: pad.alt }, random, pad);
}

// Computer play, shared by seated computers and teammates nobody steers.

export interface Brain {
  /** Share of full speed. */
  speed: number;
  /** Steps before acting on a new ball. */
  think: number;
  /** Steps a throw is in the air before it is noticed. */
  react: number;
  /** Chances of catching and of dodging a throw. */
  catch: number;
  dodge: number;
  /** Most seconds a release strays from the best moment. */
  err: number;
  /** Chance of choosing a target well. */
  smart: number;
  /** How near the line to go before throwing. */
  push: number;
}

const MATE: Brain = {
  speed: 0.84,
  think: 90,
  react: 12,
  catch: 0.1,
  dodge: 0.55,
  err: 0.3,
  smart: 0.4,
  push: 250,
};

function toward(p: SportSpot, x: number, y: number, k: number): Move {
  const dx = x - p.x;
  const dy = y - p.y;
  const d = Math.sqrt(dx * dx + dy * dy);
  if (d < 6) return { dx: 0, dy: 0, k };
  const f = Math.min(1, d / 40) / d;
  return { dx: dx * f, dy: dy * f, k };
}

/** The loose ball runner `i` should fetch, each ball going to the nearest free teammate. */
export function fetch(s: State, i: number): Ball | null {
  const side = sport.sideOf(i);
  const mates = sport.members(side).filter((j) => !frozen(s, j) && !held(s, j));
  const left = balls(s).filter((b) => isLoose(b) && canTake(s, i, b));
  while (left.length && mates.length) {
    let who = 0;
    let which = 0;
    let near = Infinity;
    for (let a = 0; a < mates.length; a++)
      for (let c = 0; c < left.length; c++) {
        // Leave a nearby ball to the person steering.
        const d = gap(s.p[mates[a]], left[c]) - (led(s, mates[a]) ? 40 : 0);
        if (d < near) {
          near = d;
          who = a;
          which = c;
        }
      }
    if (mates[who] === i) return left[which];
    mates.splice(who, 1);
    left.splice(which, 1);
  }
  return null;
}

function choose(s: State, i: number, b: Ball, k: Brain) {
  const side = sport.sideOf(i);
  const smart = chance(b.luck, 1) < k.smart;
  let best = -1;
  let top = -Infinity;
  for (const j of targets(s, side)) {
    const q = s.p[j];
    let v = -gap(s.p[i], q) * 0.5 + chance(b.luck, j + 3) * (smart ? 80 : 260);
    if (s.safe[j] > 15) v -= 300;
    if (smart) {
      if (held(s, j)) v += 110;
      if (q.rest > 20 || s.grab[j] < 0) v += 90;
      if (q.y < 70 || q.y > H - 70) v += 40;
      for (const o of balls(s))
        if (o !== b && o.side === side && o.at === j && (thrown(o) || o.m.rise)) v += 50;
    }
    if (v > top) {
      top = v;
      best = j;
    }
  }
  return best;
}

/** Where runner `i` waits without a ball. */
function station(s: State, i: number): SportSpot {
  const side = sport.sideOf(i);
  const mates = sport.members(side).sort((a, c) => s.p[a].y - s.p[c].y || a - c);
  const lane = mates.indexOf(i);
  let armed = 0;
  for (const b of balls(s)) if (b.has >= 0 && b.side !== side) armed++;
  // Drift about so throws have to lead.
  const beat = Math.floor((s.t + i * 37) / 70);
  const sway = (chance(beat, i) - 0.5) * 110;
  const back = armed ? 100 + (lane === 1 ? 30 : 60) : 220;
  return {
    x: at(side, back + (chance(beat, i + 9) - 0.5) * 70),
    y: clampTo(MID + (lane - 1) * 175 + sway, 60, H - 60),
  };
}

export function think(s: State, i: number, k: Brain): Move {
  const p = s.p[i];
  const side = sport.sideOf(i);
  const b = held(s, i);
  const still: Move = { dx: 0, dy: 0, k: k.speed };
  if (frozen(s, i)) return still;

  const t = s.safe[i] > 0 ? null : threat(s, i);
  // The wind-up gives some warning, so a throw seen coming is answered sooner.
  if (t && t.ball.age >= k.react - (t.ball.at === i ? 5 : 0)) {
    const fast = t.ball.flight === 'quick';
    const r = chance(t.ball.luck, i);
    const c = b ? 0 : k.catch * (fast ? 0.6 : 1.3);
    const d = k.dodge * (fast ? 0.8 : 1.1);
    if (r < c) {
      const lead = 4 + Math.floor(chance(t.ball.luck, i + 20) * 7);
      return t.soon <= lead ? { ...still, main: s.grab[i] === 0 } : still;
    }
    if (r < c + d) {
      if (p.rest === 0 && s.grab[i] >= 0) {
        if (t.soon <= 11) return { ...still, alt: true };
      } else {
        const v = pace(t.ball) || 1;
        const ux = t.ball.vx / v;
        const uy = t.ball.vy / v;
        const turn = ux * (p.y - t.ball.y) - uy * (p.x - t.ball.x) >= 0 ? 1 : -1;
        return { dx: -uy * turn, dy: ux * turn, k: k.speed };
      }
    }
  }

  if (b) {
    const aim = b.m.rise > 0 && b.at >= 0 && !frozen(s, b.at) ? b.at : choose(s, i, b, k);
    if (b.m.rise > 0) {
      return { ...still, aim, down: meter.holds(b.m, chance(b.luck, 2) * 2 - 1, k.err) };
    }
    if (aim < 0) return toward(p, at(side, 260), p.y, k.speed * 0.6);
    const q = s.p[aim];
    const far = gap(p, q);
    const wait = k.think + chance(b.luck, 5) * 60;
    const exposed = q.rest > 20 || s.grab[aim] < 0;
    // Keep some distance from an opponent holding a ball.
    const armed = balls(s).some((o) => o.has >= 0 && o.side !== side && gap(o, p) < 420);
    const go = Math.min(FRONT, k.push - (armed && chance(b.luck, 1) < k.smart ? 50 : 0));
    let y = p.y + (q.y - p.y) * 0.5;
    // Keep apart from teammates.
    for (const j of sport.members(side)) {
      const o = s.p[j];
      if (j !== i && Math.abs(o.y - y) < 120 && Math.abs(o.x - p.x) < 240) {
        let turn = p.y < o.y || (p.y === o.y && i < j) ? -1 : 1;
        if (o.y + turn * 120 < 70 || o.y + turn * 120 > H - 70) turn = -turn;
        y = o.y + turn * 120;
      }
    }
    const spot = { x: at(side, go), y: clampTo(y, 70, H - 70) };
    const there = depth(side, p.x) > go - 30;
    // Teammates nobody steers hold on a little, leaving the ball for whoever switches in.
    if (sport.seatOf(s, i) < 0 && b.age < Math.min(HOLD - 70, wait + 50))
      return { ...toward(p, spot.x, spot.y, k.speed * 0.7), aim };
    if (
      b.age >= wait &&
      (there || far < 360 || b.age > HOLD - 60 || (exposed && chance(b.luck, 1) < k.smart))
    )
      return { ...still, aim, main: true, down: true };
    return { ...toward(p, spot.x, spot.y, k.speed), aim };
  }

  const ball = fetch(s, i);
  if (ball) {
    const [x, y] = sport.meet(p, ball);
    return toward(p, x, y, k.speed);
  }
  const spot = station(s, i);
  return toward(p, spot.x, spot.y, k.speed * 0.7);
}

/** Its own loop on the kit's pieces, because a runner holding a ball can still be hit. */
export function step(s: State, inputs: readonly unknown[], random: Random) {
  if (s.over) return;
  const pads = sport.read(s, inputs);
  const all = balls(s);
  const extra = s.extra;
  const phase = sport.clock.tick(
    s,
    all.some((b) => thrown(b)),
  );
  if (s.extra && !extra) s.kit.full = s.clock;
  if (phase !== 'play') return;
  sport.count(s);
  for (let i = 0; i < s.p.length; i++) {
    if (s.safe[i] > 0) s.safe[i]--;
    if (frozen(s, i) && !s.p[i].stun) thaw(s, i);
    const g = s.grab[i];
    if (g > 0) s.grab[i] = g === 1 ? -FUMBLE : g - 1;
    else if (g < 0) s.grab[i] = g + 1;
  }
  if (s.pop[2] > 0) s.pop[2]--;
  for (const b of all) {
    if (b.has >= 0 || b.flight || b.age < 999) b.age++;
    if (b.m.since < 99) b.m.since++;
  }
  for (let k = 0; k < s.seats.length; k++) act(s, k, pads[k], random);
  for (let i = 0; i < s.p.length; i++)
    if (sport.seatOf(s, i) < 0 && !frozen(s, i)) drive(s, i, think(s, i, MATE), random);
  sport.separate(s);
  sport.tidy(s);
  for (const b of all) {
    if (b.has >= 0) carry(s, b);
    else fly(s, b, random);
    if (s.over) return;
  }
}
