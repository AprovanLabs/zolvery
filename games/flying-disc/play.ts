import {
  clampTo,
  drawLuck,
  gapBetween as gap,
  type Pad,
  type Point,
  type Random,
  type Runner,
  roundTo,
  type Seat,
  type SportSide,
  type SportSpot,
  type SportState,
  type SquadStart,
  squadLeaders,
  teamSport,
  yieldsSeat,
} from 'zolvery';
import {
  along,
  bowFor,
  discAt,
  type Flight,
  flightTime,
  H,
  HAND,
  HIGH,
  len,
  NEAR,
  plan,
  RANGE,
  RATE,
  reachable,
  tail,
  W,
} from './flight';

export { H, RANGE, RATE, W };
export const CX = W / 2;
export const MID = H / 2;
/** Depth of each end zone. */
export const ZONE = 150;
export const SIZE = 20;
export const R = 13;
const RUN = 235;
/** Steps a holder has to throw. */
export const STALL = 5 * RATE;
/** Steps a dive lasts. */
export const DIVE = 16;
const DIVE_SPEED = 440;
/** Seconds on the ground after a dive. */
const DOWN = 0.6;
/** How near the disc must come to be caught. */
const CATCH = 38;
const MATE = 30;
const PICK = 30;
const LAY_CATCH = 54;
const LAY_BLOCK = 44;
/** Extra reach defenders have against a curve, which hangs. */
const HANG = 8;
/** The edge a receiver has in a contest. */
const EDGE_IN = 12;
/** Distance from the thrower inside which nobody can block. */
const CLEAR = 65;
/** Share of a defender's reach this far from the thrower, who pivots to find a way out. */
const ramp = (gone: number) => clampTo(0.4 + ((gone - CLEAR) / 90) * 0.6, 0.4, 1);
/** How near a teammate the mark must come to settle on them. */
const SNAP = 62;
const EDGE = 44;

export const GOAL = 3;
export const secondsFor = (goal: number) => (goal <= 3 ? 150 : goal <= 5 ? 210 : 240);

const THEN_DIVE = 1;
const THEN_CURVE = 2;

// What an attacker off the disc is doing.
const SET = 0;
const FAKE = 1;
export const CUT = 2;
const CLEAR_OUT = 3;
/** A defender wrong-footed by a cut. */
export const WRONG = 5;

/** [what, x, y, steps left, opponent guarded or -1]. */
export type Plan = [number, number, number, number, number];

export interface State extends SportState {
  /** Steps left to throw. */
  stall: number;
  /** Where the holder aims. */
  mark: SportSpot;
  /** 0 while the mark follows a teammate by itself, 1 once steered. */
  free: number;
  /** The teammate the mark rests on, or -1. */
  lock: number;
  /** How far from that teammate's path the mark sits, in open space. */
  off: Point;
  /** Which way a curve would bow, 1 or -1. */
  bend: number;
  /** Steps the controls have pushed the mark. */
  push: number;
  /** Controls still held from before a change of hands, ignored until they change. */
  held: Point | null;
  /** The throw in the air, or the last one. */
  air: Flight;
  /** Whether the throw in the air was let go right after a catch. */
  flow: boolean;
  /** Whether the thrower now steers the receiver. */
  handed: boolean;
  /** Steps each runner has left in a dive. */
  dive: number[];
  /** Steps until the disc on the ground is picked up, or 0. */
  dead: number;
  /** Who picks up a disc on the ground. */
  up: number;
  /** The defender going for the disc in the air, or -1. */
  who: number;
  /** Steps since the last catch, for showing it. */
  got: number;
  plans: Plan[];
  /** Which side of the holder the marker takes away. */
  force: number;
  /** What the receiver has asked for: a dive, a curve on catching, or 0. */
  next: number;
}

export const sport = teamSport<State>({
  court: { width: W, height: H, line: ZONE },
  size: 3,
  rate: RATE,
  radius: SIZE,
  speed: RUN,
  grip: 0.2,
  carry: 0,
  ball: { r: R, ahead: 24 },
  quick: 0.9,
  dash: { speed: 430, time: 0.3, rest: 1.6, tired: 0 },
  steal: false,
  switching: { auto: false },
  squad: {
    about: {
      switch:
        'You follow each throw to the receiver and can switch to any computer teammate on defense.',
      fixed:
        'You keep one player all game. Cut to get open and Call for the disc from computer teammates.',
    },
  },
  ready: 0.8,
  pause: 1.8,
  overtime: 45,
  lineup: (_side, attacking) =>
    attacking
      ? [
          [ZONE + 30, 0],
          [ZONE + 250, -150],
          [ZONE + 290, 140],
        ]
      : [
          [W - ZONE - 150, 20],
          [W - ZONE - 350, 120],
          [W - ZONE - 390, -110],
        ],
});
const { way, at, depth } = sport.court;
const sideOf = sport.sideOf;
const SIDES = [sport.members(0), sport.members(1)];
export const members = (side: SportSide) => SIDES[side];
/** The seat that keeps runner `i`, or -1 when control may pass to them. */
const keeper = (s: State, i: number) => {
  const k = sport.seatOf(s, i);
  return k >= 0 && yieldsSeat(s, k) ? -1 : k;
};
/** Whether several seats share a side, so teammates off the disc play for themselves. */
export const shared = (s: State) => s.seats.length > 2;

/** Whether `x` lies in the end zone `side` attacks. */
export const inZone = (side: SportSide, x: number) => depth(side, x) >= W - ZONE;
export const flying = (s: State) => s.ball.flight === 'pass';
export const target = (s: State): SportSpot => ({ x: s.air[2], y: s.air[3] });
export const heightOf = (s: State) =>
  s.ball.has >= 0 ? HAND : flying(s) ? discAt(s.air, s.ball.age).z : s.phase === 'pause' ? HAND : 0;

function face(p: Runner, to: SportSpot, k = 1) {
  const d = gap(p, to);
  if (d < 1) return;
  const fx = p.fx + ((to.x - p.x) / d - p.fx) * k;
  const fy = p.fy + ((to.y - p.y) / d - p.fy) * k;
  const l = len(fx, fy);
  if (l < 0.2) {
    p.fx = (to.x - p.x) / d;
    p.fy = (to.y - p.y) / d;
  } else {
    p.fx = fx / l;
    p.fy = fy / l;
  }
}

function inside(x: number, y: number, edge = EDGE): SportSpot {
  return { x: clampTo(x, edge, W - edge), y: clampTo(y, edge, H - edge) };
}

/** Holds a mark within throwing range of `from` and on the field. */
export function inRange(from: SportSpot, x: number, y: number): SportSpot {
  let dx = x - from.x;
  let dy = y - from.y;
  let d = len(dx, dy);
  if (d < 1) {
    dx = from.x < CX ? 1 : -1;
    dy = 0;
    d = 1;
  }
  const k = clampTo(d, NEAR, RANGE) / d;
  const spot = inside(from.x + dx * k, from.y + dy * k, 30);
  // Pushed off an edge, keep some distance from the thrower.
  if (gap(spot, from) < NEAR * 0.8) spot.x = from.x + (from.x < CX ? NEAR : -NEAR);
  return spot;
}

/** Runs flat out to (x, y), braking only at the end. */
export function run(p: Runner, x: number, y: number, v = RUN, grip?: number) {
  const dx = x - p.x;
  const dy = y - p.y;
  const d = len(dx, dy);
  if (d < 3) return sport.move(p, 0, 0, 0, grip);
  const k = Math.min(1, d / 22) / d;
  sport.move(p, dx * k, dy * k, v, grip);
}

// Reading a throw

/** Seconds runner `p` needs to come within `reach` of `to`. */
function eta(p: Runner, to: SportSpot, reach = 0, v = RUN) {
  const dx = to.x - p.x;
  const dy = to.y - p.y;
  const d = len(dx, dy);
  const left = d - reach;
  if (left <= 0) return 0;
  const toward = (p.vx * dx + p.vy * dy) / d;
  // Turning round costs time.
  const turn = 0.16 * (1 - clampTo(toward / v, -1, 1));
  return left / v + turn + (p.stun ? p.stun / RATE : 0);
}

/** Where a throw to teammate `i` should go to meet them in stride, on the side away from their defender. */
function leadFor(s: State, i: number, from: SportSpot = s.p[s.ball.has]): SportSpot {
  const q = s.p[i];
  const pl = s.plans[i];
  const side = sideOf(i);
  const cd = len(pl[1] - q.x, pl[2] - q.y) || 1;
  const onCut =
    pl[0] === CUT &&
    (sport.seatOf(s, i) < 0 || ((pl[1] - q.x) * q.vx + (pl[2] - q.y) * q.vy) / cd > 80);
  const g = s.p[sport.nearest(s, 1 - side, q)];
  const gd = gap(g, q) || 1;
  // Put the disc where the receiver's body shields it.
  const away = clampTo((120 - gd) / 70, 0, 1) * (onCut ? 22 : 38);
  const ox = ((q.x - g.x) / gd) * away;
  const oy = ((q.y - g.y) / gd) * away;
  let t = flightTime(gap(from, q), false);
  let spot: SportSpot = q;
  for (let n = 0; n < 2; n++) {
    if (onCut) {
      const go = Math.min(cd, RUN * t * 0.8);
      spot = { x: q.x + ((pl[1] - q.x) / cd) * go + ox, y: q.y + ((pl[2] - q.y) / cd) * go + oy };
    } else spot = { x: q.x + q.vx * t * 0.75 + ox, y: q.y + q.vy * t * 0.75 + oy };
    // A receiver near the line is led over it.
    const d = depth(side, spot.x);
    if (d > W - ZONE - 30 && d < W - ZONE + 25 && (spot.x - q.x) * way(side) > -10)
      spot.x = at(side, W - ZONE + 25);
    spot = inRange(from, spot.x, spot.y);
    t = flightTime(gap(from, spot), false);
  }
  return spot;
}

/** Where holder `i` lets go of a throw to `to`: out to the side, away from the nearest marker. */
function handFor(s: State, i: number, to: SportSpot, bow = 0): SportSpot {
  const p = s.p[i];
  const d = gap(p, to) || 1;
  const ux = (to.x - p.x) / d;
  const uy = (to.y - p.y) / d;
  let k = bow > 0 ? 1 : bow < 0 ? -1 : 0;
  if (!k) {
    const q = s.p[sport.nearest(s, 1 - sideOf(i), p)];
    const cross = ux * (q.y - p.y) - uy * (q.x - p.x);
    k = gap(p, q) < 130 ? (cross > 0 ? -1 : 1) : way(sideOf(i));
  }
  return { x: p.x + ux * 14 - uy * k * 26, y: p.y + uy * 14 + ux * k * 26 };
}

/** The throw holder `i` would make to `to`. */
export function throwFor(s: State, i: number, to: SportSpot, bow = 0, quick = sport.quick(s)) {
  return plan(handFor(s, i, to, bow), to, bow, quick);
}

/**
 * How safe a throw is, in seconds: how long before any defender the receiver
 * can have it. Below 0 a defender is likely to get there first.
 */
export function safety(s: State, side: SportSide, f: Flight, recv: number) {
  const foes = SIDES[1 - side];
  const q = recv >= 0 ? s.p[recv] : null;
  const zone = inZone(side, f[2]);
  const to = { x: f[2], y: f[3] };
  const reach = f[4] ? PICK + HANG : PICK;
  let near = foes[0];
  const theirs = (spot: SportSpot) => {
    let least = 9;
    for (const j of foes) {
      const pl = s.plans[j];
      const t = eta(s.p[j], spot, reach) + 0.15 + (pl[0] === WRONG ? pl[3] / RATE : 0);
      if (t < least) {
        least = t;
        near = j;
      }
    }
    return least;
  };
  let lane = 1;
  let race = 9;
  let met: SportSpot = to;
  let when = f[5];
  for (let n = 2; n <= 12; n++) {
    const st = (f[5] * n) / 12;
    if (!reachable(f, st)) continue;
    const spot = discAt(f, st);
    if (n < 12 && len(spot.x - f[0], spot.y - f[1]) < CLEAR + 10) continue;
    const t = st / RATE;
    const slack = theirs(spot) - t;
    if (slack < lane) lane = slack;
    // The receiver takes it as soon as they can.
    if (q && n >= 5 && (!zone || inZone(side, spot.x)) && eta(q, spot, CATCH * 0.6) <= t) {
      race = slack;
      met = spot;
      when = st;
      break;
    }
  }
  if (race === 9) race = theirs(to) - f[5] / RATE;
  const g = s.p[near];
  const late = q ? eta(q, to, CATCH * 0.6) - f[5] / RATE : -0.3;
  const pre = discAt(f, Math.max(0, when - 10));
  const al = gap(met, pre) || 1;
  const gd = gap(g, met) || 1;
  // A defender between the disc and the catch has the inside.
  const under =
    (((g.x - met.x) * (pre.x - met.x) + (g.y - met.y) * (pre.y - met.y)) / (gd * al)) *
    Math.max(0, 1 - gd / 250);
  const front = q ? clampTo(eta(g, pre) - eta(q, pre), -0.6, 0.6) : 0;
  const d = len(f[2] - f[0], f[3] - f[1]);
  // Log odds of a catch, fitted to many simulated throws.
  const odds =
    0.95 +
    2.6 * clampTo(lane, -0.25, 0.5) +
    4 * clampTo(race, -0.25, 0.5) -
    3.9 * clampTo(late, -0.3, 0.5) -
    (1.5 * d) / 300 +
    (f[4] ? 0.38 : 0) -
    (zone ? 0.25 : 0) -
    0.95 * under +
    1.1 * front;
  return clampTo((odds - 0.8) / 6, -1, 1);
}

/** The teammate best placed to catch a throw to `to`. */
function receiverFor(s: State, from: number, to: SportSpot, was = -1) {
  let best = -1;
  let top = Infinity;
  for (const i of SIDES[sideOf(from)]) {
    if (i === from || s.p[i].out) continue;
    const t = eta(s.p[i], to) - (i === was ? 0.12 : 0);
    if (t < top) {
      top = t;
      best = i;
    }
  }
  return best;
}

/** Which way a curve from `a` to `b` should bow to miss defenders. */
function bendFor(s: State, side: SportSide, a: SportSpot, b: SportSpot, recv: number, was = 0) {
  const bow = bowFor(gap(a, b));
  const worth = (k: number) => {
    const f = s.ball.has >= 0 ? throwFor(s, s.ball.has, b, bow * k) : plan(a, b, bow * k);
    const mid = along(f, 0.5);
    const out = mid.x < 0 || mid.x > W || mid.y < 0 || mid.y > H ? 0.4 : 0;
    return safety(s, side, f, recv) - out + (k === was ? 0.08 : 0);
  };
  return worth(1) >= worth(-1) ? 1 : -1;
}

export interface Option {
  to: number;
  at: SportSpot;
  curved: boolean;
  safe: number;
  worth: number;
}

/** What catching at `spot` is worth to `side`, in units of ground gained. */
export function value(side: SportSide, from: SportSpot, spot: SportSpot) {
  const gain = (spot.x - from.x) * way(side);
  const wall = Math.min(spot.y, H - spot.y);
  return (
    (gain < 60 ? 60 + (gain - 60) * 1.6 : gain) * 1.3 +
    (inZone(side, spot.x) ? 300 : 0) -
    (wall < 70 ? (70 - wall) * 0.8 : 0)
  );
}

/** Places around a receiver's path to try, as [ahead, across]. */
const AROUND: Point[] = [
  [55, 0],
  [40, 50],
  [40, -50],
  [-10, 65],
  [-10, -65],
  [-55, 35],
  [-55, -35],
];

/** The best place near teammate `j` to throw to, with its safety. */
function spaceFor(s: State, j: number, reach = 1): { at: SportSpot; safe: number } {
  const i = s.ball.has;
  const side = sideOf(i);
  const p = s.p[i];
  const lead = leadFor(s, j, p);
  const worth = (spot: SportSpot, safe: number) =>
    value(side, p, spot) -
    Math.max(0, gap(p, spot) - 280) * 0.8 +
    clampTo(safe, -0.6, 0.3) * 700 -
    gap(spot, lead) * 1.2;
  let best = { at: lead, safe: safety(s, side, throwFor(s, i, lead), j) };
  let top = worth(lead, best.safe);
  if (best.safe > 0.2) return best;
  for (const [ahead, across] of AROUND) {
    let x = lead.x + ahead * reach * way(side);
    const d = depth(side, x);
    if (d > W - ZONE - 30 && d < W - ZONE + 25) x = at(side, W - ZONE + 25);
    const spot = inRange(p, x, lead.y + across * reach * way(side));
    const safe = safety(s, side, throwFor(s, i, spot), j);
    const v = worth(spot, safe);
    if (v > top) {
      top = v;
      best = { at: spot, safe };
    }
  }
  return best;
}

/** The throws open to the holder, one straight and one curved for each teammate. */
export function options(s: State, curves = true, reach = 1): Option[] {
  const i = s.ball.has;
  const side = sideOf(i);
  const p = s.p[i];
  const out: Option[] = [];
  for (const j of SIDES[side]) {
    if (j === i || s.p[j].out) continue;
    const found = spaceFor(s, j, reach);
    const spot = found.at;
    const d = gap(p, spot);
    const asked = shared(s) && s.seats[sport.seatOf(s, j)]?.ask ? 220 : 0;
    const cost = Math.max(0, d - 280) * 0.8 + Math.max(0, 170 - d) * 1.5;
    const base = value(side, p, spot) + asked - cost;
    out.push({
      to: j,
      at: spot,
      curved: false,
      safe: found.safe,
      worth: base + clampTo(found.safe, -0.6, 0.3) * 700,
    });
    if (curves) {
      // A curve is for reaching a teammate the straight way can't.
      const lead = leadFor(s, j, p);
      const ld = gap(p, lead);
      const f = throwFor(s, i, lead, bowFor(ld) * bendFor(s, side, p, lead, j));
      const safe = safety(s, side, f, j);
      const worth =
        value(side, p, lead) +
        asked -
        Math.max(0, ld - 280) * 0.8 -
        Math.max(0, 170 - ld) * 1.5 +
        clampTo(safe, -0.6, 0.3) * 700 -
        30;
      out.push({ to: j, at: lead, curved: true, safe, worth });
    }
  }
  return out;
}

/** How far from a teammate's path the mark looks by itself. Steering finds more. */
const AUTO = 0.8;

function bestOption(s: State, curves = true, was = -1, reach = 1) {
  let best: Option | null = null;
  let top = -Infinity;
  for (const o of options(s, curves, reach)) {
    const v = o.worth + (o.to === was ? 100 : 0);
    if (v > top) {
      top = v;
      best = o;
    }
  }
  return best;
}

/**
 * Where the disc in the air can first be met by runner `i`. `t` is 9 when
 * they can't get there in time.
 */
export function meetAt(
  s: State,
  i: number,
  reach = CATCH * 0.6,
): { x: number; y: number; t: number } {
  const f = s.air;
  const p = s.p[i];
  const end = f[5] + tail(f);
  const now = s.ball.age;
  const mine = sideOf(i) === s.ball.side;
  // A receiver runs on to the mark, and attacks the disc early when pressed.
  let from = Math.max(now, 6);
  let until = end;
  if (mine) {
    const to = target(s);
    const pressed = s.who >= 0 && gap(s.p[s.who], to) < 170;
    const back = (to.x - p.x) * (f[2] - f[0]) + (to.y - p.y) * (f[3] - f[1]) < 0;
    from = Math.max(now, f[5] * (pressed ? 0.4 : back ? 0.5 : 0.7));
    if (inZone(s.ball.side, f[2])) {
      while (from < f[5] && !inZone(s.ball.side, discAt(f, from).x + way(s.ball.side) * -15))
        from += 3;
    }
  } else if (s.ball.recv >= 0) {
    // A defender has to get there before the receiver takes it.
    const m = meetAt(s, s.ball.recv);
    if (m.t < 9) until = Math.min(end, now + m.t * RATE + 4);
  }
  let short: SportSpot | null = null;
  let least = Infinity;
  for (let st = Math.ceil(from / 4) * 4; st <= until; st += 4) {
    if (!reachable(f, st)) continue;
    const spot = discAt(f, st);
    const t = (st - now) / RATE;
    const need = eta(p, spot, reach);
    if (need <= t) {
      if (mine || until >= end || st < until - 8) return { x: spot.x, y: spot.y, t };
      // Contesting a catch, step in front of the receiver.
      const ahead = discAt(f, Math.max(now, st - 3));
      return { x: ahead.x, y: ahead.y, t };
    }
    if (!mine && need - t < least) {
      least = need - t;
      short = spot;
    }
  }
  if (short && until < end) return { x: short.x, y: short.y, t: 9 };
  const spot = discAt(f, mine ? Math.max(now, f[5]) : end);
  return { x: spot.x, y: spot.y, t: 9 };
}

// Team play

const PAIRS = [
  [0, 1, 2],
  [0, 2, 1],
  [1, 0, 2],
  [1, 2, 0],
  [2, 0, 1],
  [2, 1, 0],
];

/** Gives each defender of `side` one attacker to guard. */
function match(s: State, side: SportSide) {
  const guards = SIDES[side];
  const foes = SIDES[1 - side];
  let best = PAIRS[0];
  let top = Infinity;
  for (const pair of PAIRS) {
    let c = 0;
    for (let k = 0; k < 3; k++) {
      const g = guards[k];
      const o = foes[pair[k]];
      c += gap(s.p[g], s.p[o]) - (s.plans[g][4] === o ? 90 : 0);
    }
    if (c < top) {
      top = c;
      best = pair;
    }
  }
  for (let k = 0; k < 3; k++) {
    const pl = s.plans[guards[k]];
    pl[0] = SET;
    pl[3] = 0;
    pl[4] = foes[best[k]];
  }
  for (const o of foes) s.plans[o][4] = -1;
}

/** The defender guarding attacker `i`. */
function guardOf(s: State, i: number) {
  for (const j of SIDES[1 - sideOf(i)]) if (s.plans[j][4] === i) return j;
  return sport.nearest(s, 1 - sideOf(i), s.p[i]);
}

function setPlan(s: State, i: number, what: number, spot: SportSpot, steps: number) {
  const pl = s.plans[i];
  pl[0] = what;
  pl[1] = Math.round(spot.x);
  pl[2] = Math.round(spot.y);
  pl[3] = Math.round(steps);
}

/** Where the attack is built from: the holder, or where the throw is going. */
const hub = (s: State): SportSpot => (s.ball.has >= 0 ? s.p[s.ball.has] : target(s));
const hubOf = (s: State) => (s.ball.has >= 0 ? s.ball.has : s.ball.recv);

/** Which of the two cutters `i` is, -1 for the upper and 1 for the lower. */
function laneOf(s: State, i: number) {
  const lead = hubOf(s);
  for (const j of SIDES[sideOf(i)]) {
    if (j === i || j === lead) continue;
    const a = s.plans[i][0] === FAKE ? s.p[i].y : s.plans[i][2];
    const b = s.plans[j][0] === FAKE ? s.p[j].y : s.plans[j][2];
    return a < b || (a === b && i < j) ? -1 : 1;
  }
  return 1;
}

/** Where cutter `i` waits between cuts. */
function homeFor(s: State, i: number, lane = laneOf(s, i)): SportSpot {
  const side = sideOf(i);
  const h = hub(s);
  const hd = depth(side, h.x);
  const room = W - ZONE - hd;
  // Spread across the width, using the side the holder isn't on.
  const off = h.y - MID;
  let y = MID + lane * 150;
  if (Math.abs(off) > 90) y = lane * off > 0 ? MID + lane * 40 : MID + lane * 170;
  const ahead = room < 200 ? room + 60 : lane * s.force > 0 ? 230 : 150;
  return inside(at(side, Math.min(W - 60, hd + ahead)), y, 70);
}

/** Candidate cuts as [ahead, across] from the holder. */
const CUTS: Point[] = [
  [160, 40],
  [170, 150],
  [170, -150],
  [290, 100],
  [290, -100],
  [250, 200],
  [250, -200],
  [350, -30],
  [100, 200],
  [100, -200],
  [-20, 190],
  [-20, -190],
];

/** Picks open space for cutter `i` to break into. */
function cutFor(s: State, i: number, random: Random): SportSpot {
  const side = sideOf(i);
  const p = s.p[i];
  const h = hub(s);
  const lead = hubOf(s);
  const g = s.p[guardOf(s, i)];
  const hd = depth(side, h.x);
  const late = s.stall < 2.2 * RATE;
  const other = SIDES[side].find((j) => j !== i && j !== lead) ?? -1;
  const busy = other >= 0 ? { x: s.plans[other][1], y: s.plans[other][2] } : h;
  const lane = laneOf(s, i);
  let best: SportSpot = homeFor(s, i, lane);
  let top = -Infinity;
  for (const [ahead, across] of CUTS) {
    let d = hd + ahead;
    // Near the end zone, cuts finish inside it.
    if (ahead > 100 && d > W - ZONE - 90) d = Math.max(d, W - ZONE + 55);
    d = Math.min(d, W - 55);
    const spot = inside(at(side, d), (ahead > 200 ? MID * 0.6 + h.y * 0.4 : h.y) + across, 60);
    const far = gap(p, spot);
    const throwD = gap(h, spot);
    if (throwD > RANGE - 20 || throwD < 130 || far < 70) continue;
    const mine = eta(p, spot, 20);
    let theirs = 9;
    for (const j of SIDES[1 - side]) theirs = Math.min(theirs, eta(s.p[j], spot, 10));
    // Breaking away from where the defender leans pays.
    const away =
      -((g.x - p.x) * (spot.x - p.x) + (g.y - p.y) * (spot.y - p.y)) / ((gap(g, p) || 1) * far);
    const open = Math.min(110, sport.lane(s, side, h, spot));
    let v =
      clampTo(theirs - mine, -0.8, 0.8) * 260 +
      away * 50 +
      open * 1.1 +
      value(side, h, spot) * (late ? 0.25 : 0.55) -
      far * (late ? 0.9 : 0.35) +
      random.next() * 90;
    const crowd = gap(spot, busy);
    if (crowd < 200) v -= (200 - crowd) * 1.8;
    // Each cutter keeps mostly to their own side.
    if ((spot.y - busy.y) * lane < 0) v -= 90;
    if (v > top) {
      top = v;
      best = spot;
    }
  }
  return best;
}

function startCut(s: State, i: number, random: Random, to = cutFor(s, i, random), fake = true) {
  const p = s.p[i];
  const d = gap(p, to) || 1;
  const g = s.p[guardOf(s, i)];
  if (fake && gap(p, g) < 110 && s.stall > 2.5 * RATE) {
    // Sell one way, then go the other.
    const ux = (to.x - p.x) / d;
    const uy = (to.y - p.y) / d;
    const k = 30 * way(sideOf(i));
    const jab = inside(p.x - ux * 70 - uy * k, p.y - uy * 70 + ux * k, 40);
    setPlan(s, i, FAKE, jab, 20 + random.next() * 10);
    return;
  }
  breakTo(s, i, to);
}

function breakTo(s: State, i: number, to: SportSpot) {
  const p = s.p[i];
  const d = gap(p, to) || 1;
  setPlan(s, i, CUT, to, (d / RUN) * RATE + 24);
  // A defender carried the other way loses a step.
  const j = guardOf(s, i);
  const g = s.p[j];
  const lean = (g.vx * (to.x - p.x) + g.vy * (to.y - p.y)) / d;
  if (gap(p, g) < 130 && s.plans[j][0] !== WRONG) {
    s.plans[j][0] = WRONG;
    s.plans[j][3] = Math.round(clampTo(7 - lean * 0.07, 4, 18));
  }
}

const cutting = (s: State, i: number) => s.plans[i][0] === CUT || s.plans[i][0] === FAKE;

/** Sets both cutters going after a change of hands. */
function arrange(s: State, random: Random, giver = -1) {
  const i = s.ball.has;
  const side = sideOf(i);
  const rest = SIDES[side].filter((j) => j !== i);
  const [a, b] = s.p[rest[0]].y <= s.p[rest[1]].y ? rest : [rest[1], rest[0]];
  setPlan(s, a, SET, homeFor(s, a, -1), 0);
  setPlan(s, b, SET, homeFor(s, b, 1), 0);
  const first = random.next() < 0.5 ? a : b;
  const second = first === a ? b : a;
  s.plans[first][3] = Math.round(4 + random.next() * 14);
  s.plans[second][3] = Math.round(60 + random.next() * 30);
  // Give and go: the thrower follows the throw into space.
  if (giver >= 0 && giver !== i && random.next() < 0.25) {
    s.plans[giver][3] = 6;
    s.plans[giver === a ? b : a][3] = 70;
  }
}

const still = () => {};
const sprint = run;

/** Moves cutter `i` on through their plan. With `think`, only the plan moves on. */
function attack(s: State, i: number, random: Random, think = false) {
  const p = s.p[i];
  const run = think ? still : sprint;
  const pl = s.plans[i];
  const side = sideOf(i);
  const h = hub(s);
  const spot = { x: pl[1], y: pl[2] };
  const d = gap(p, spot);
  if (pl[3] > 0) pl[3]--;

  if (pl[0] === FAKE) {
    run(p, spot.x, spot.y, RUN * 0.8);
    if (pl[3] === 0) breakTo(s, i, cutFor(s, i, random));
    return;
  }
  if (pl[0] === CUT) {
    run(p, spot.x, spot.y, RUN);
    // Follow a mark that moves on.
    if (
      !think &&
      s.free &&
      s.lock < 0 &&
      s.ball.has >= 0 &&
      s.ball.age % 8 === 0 &&
      gap(spot, s.mark) > 70 &&
      gap(p, s.mark) > 60 &&
      receiverFor(s, s.ball.has, s.mark) === i
    )
      return setPlan(s, i, CUT, s.mark, (gap(p, s.mark) / RUN) * RATE + 24);
    if (pl[3] === 0 || (d < 16 && pl[3] < 8)) {
      if (flying(s)) return setPlan(s, i, SET, homeFor(s, i), 20);
      setPlan(s, i, CLEAR_OUT, homeFor(s, i), 50);
    }
    return;
  }
  if (flying(s)) return run(p, spot.x, spot.y, RUN * 0.7);

  // A mark held in open space calls the nearest cutter to it.
  if (
    s.free &&
    s.lock < 0 &&
    s.push < 6 &&
    s.ball.age % 8 === 0 &&
    gap(p, s.mark) > 60 &&
    receiverFor(s, s.ball.has, s.mark) === i
  )
    return breakTo(s, i, s.mark);

  const other = SIDES[side].find((j) => j !== i && j !== s.ball.has) ?? -1;
  const otherCuts = other >= 0 && cutting(s, other) && s.plans[other][3] > 25;
  // Late in the count, someone comes back for a safe throw.
  if (s.stall === Math.round(2.2 * RATE) && !otherCuts) {
    const near = sport.nearest(s, side, h, (j) => j !== s.ball.has);
    if (near === i) {
      const k = p.y < h.y ? -1 : 1;
      const y = h.y + k * 170;
      const back = inside(h.x - way(side) * 40, y < 60 || y > H - 60 ? h.y - k * 170 : y, 50);
      return breakTo(s, i, back);
    }
  }
  if (pl[3] === 0) {
    if (pl[0] === CLEAR_OUT) return setPlan(s, i, SET, homeFor(s, i), 10 + random.next() * 25);
    if (!otherCuts || s.stall < 3 * RATE) return startCut(s, i, random);
    pl[3] = 12;
  }
  run(p, spot.x, spot.y, RUN * (pl[0] === CLEAR_OUT ? 0.6 : 0.7));
  if (d < 20) face(p, h, 0.15);
}

/** Where defender `i` should stand while the other side holds the disc. */
export function guardSpot(s: State, i: number, loose = 0): SportSpot {
  const side = sideOf(i);
  const b = s.ball;
  const o = s.plans[i][4] >= 0 ? s.plans[i][4] : sport.nearest(s, 1 - side, s.p[i]);
  const q = s.p[o];
  const h = hub(s);
  const fwd = way(1 - side);
  if (o === b.has) {
    // Mark the holder from one side, taking that side away.
    return inside(q.x + fwd * 58, q.y + s.force * (44 + loose * 0.3), SIZE);
  }
  const d = gap(q, h) || 1;
  const ux = (h.x - q.x) / d;
  const uy = (h.y - q.y) / d;
  const deep = (q.x - h.x) * fwd;
  // Sit between cutter and disc when they are deep, and behind them when they are close.
  const under = clampTo((deep - 130) / 130, -0.6, 1);
  const off = 48 + loose;
  const lead = 0.18;
  // Left behind the play, a defender sags into the lane to help.
  if (deep < -60 && b.has >= 0) {
    const k = clampTo((-deep - 60) / 160, 0, 0.45);
    const lane = { x: h.x + fwd * 170, y: MID + (h.y - MID) * 0.4 };
    return inside(q.x + (lane.x - q.x) * k, q.y + (lane.y - q.y) * k, SIZE);
  }
  return inside(
    q.x + q.vx * lead + ux * off * under - uy * s.force * 18 + fwd * (under < 0 ? 20 : 6),
    q.y + q.vy * lead + uy * off * under + ux * s.force * 18,
    SIZE,
  );
}

function pickChaser(s: State) {
  const side = 1 - s.ball.side;
  let best = -1;
  let top = Infinity;
  for (const j of SIDES[side]) {
    const m = meetAt(s, j, PICK);
    const t = m.t < 9 ? m.t : 9 + eta(s.p[j], m);
    if (t < top) {
      top = t;
      best = j;
    }
  }
  return best;
}

function dive(s: State, i: number, dx = 0, dy = 0) {
  const p = s.p[i];
  if (p.rest > 0 || p.stun || s.dive[i] > 0) return false;
  let tx = dx;
  let ty = dy;
  const m = len(dx, dy);
  if (flying(s)) {
    // Lay out toward where the disc will be.
    const f = s.air;
    const end = f[5] + tail(f);
    let best: SportSpot | null = null;
    let near = 190;
    for (let k = 4; k <= DIVE + 6; k += 3) {
      const st = Math.min(end, s.ball.age + k);
      const spot = discAt(f, st);
      const d = gap(p, spot);
      const agree = m < 0.3 ? 1 : ((spot.x - p.x) * dx + (spot.y - p.y) * dy) / ((d || 1) * m);
      const cost = d + Math.abs(k - DIVE * 0.7) * 2 + (1 - agree) * 50;
      if (d < 175 && agree > -0.2 && cost < near) {
        near = cost;
        best = spot;
      }
    }
    if (best) {
      tx = best.x - p.x;
      ty = best.y - p.y;
    } else if (m < 0.3) {
      const to = meetAt(s, i);
      tx = to.x - p.x;
      ty = to.y - p.y;
    }
  }
  let l = len(tx, ty);
  if (l < 0.01) {
    tx = p.fx;
    ty = p.fy;
    l = 1;
  }
  p.fx = tx / l;
  p.fy = ty / l;
  p.vx = p.fx * DIVE_SPEED;
  p.vy = p.fy * DIVE_SPEED;
  p.dash = 0;
  p.rest = 80;
  s.dive[i] = DIVE;
  return true;
}

/** Carries on a dive. True while one is under way. */
function diving(s: State, i: number) {
  if (s.dive[i] <= 0) return false;
  const p = s.p[i];
  const k = 0.55 + 0.6 * (s.dive[i] / DIVE);
  p.vx = p.fx * DIVE_SPEED * k;
  p.vy = p.fy * DIVE_SPEED * k;
  p.x += p.vx / RATE;
  p.y += p.vy / RATE;
  if (--s.dive[i] === 0) {
    sport.stun(p, DOWN);
  }
  return true;
}

function chase(s: State, i: number, v = RUN) {
  const p = s.p[i];
  const m = meetAt(s, i);
  const d = gap(p, m);
  // Arrive with the disc, in stride.
  const pressed = s.who >= 0 && gap(s.p[s.who], m) < 170;
  const pace = m.t < 9 && m.t > 0.05 && !pressed ? clampTo((d / m.t) * 1.15, v * 0.45, v) : v;
  run(p, m.x, m.y, pace);
}

/** Whether a computer player should lay out now. */
export function wantsDive(s: State, i: number) {
  const p = s.p[i];
  if (p.rest > 0 || !flying(s)) return false;
  const f = s.air;
  const left = f[5] - s.ball.age;
  if (left > 20) return false;
  const spot = discAt(f, Math.min(f[5] + tail(f), s.ball.age + 12));
  const d = gap(p, spot);
  return d > PICK + 15 && d < 120;
}

function defend(s: State, i: number, random: Random) {
  const p = s.p[i];
  const pl = s.plans[i];
  const b = s.ball;
  if (pl[0] === WRONG) {
    // Carried on by the fake.
    sport.move(p, p.vx / RUN, p.vy / RUN, RUN * 0.8, 0.05);
    if (--pl[3] <= 0) pl[0] = SET;
    return;
  }
  if (flying(s)) {
    if (b.age < 11) return sport.move(p, p.vx / RUN, p.vy / RUN, RUN, 0.05);
    if (s.who === i || gap(p, target(s)) < 120) {
      if (b.age % 4 === 0 && wantsDive(s, i) && random.next() < 0.4 && dive(s, i)) return;
      const m = meetAt(s, i, 20);
      return run(p, m.x, m.y, RUN * 0.93);
    }
  }
  const spot = guardSpot(s, i);
  run(p, spot.x, spot.y, RUN * 0.95, 0.14);
  if (gap(p, spot) < 24) face(p, b, 0.15);
}

// Possession

function carry(s: State) {
  const b = s.ball;
  const p = s.p[b.has];
  b.x = roundTo(clampTo(p.x + p.fx * 22 - p.fy * 12, R, W - R), 1);
  b.y = roundTo(clampTo(p.y + p.fy * 22 + p.fx * 12, R, H - R), 1);
  b.vx = b.vy = 0;
}

function aimAt(s: State, spot: SportSpot) {
  s.mark.x = Math.round(spot.x);
  s.mark.y = Math.round(spot.y);
}

function refresh(s: State) {
  const i = s.ball.has;
  const t = s.seats[sport.seatOf(s, i)];
  if (t) t.to = s.lock >= 0 ? s.lock : receiverFor(s, i, s.mark, t.to);
  s.bend = bendFor(s, sideOf(i), s.p[i], s.mark, receiverNow(s), s.bend);
}

/** Who would go for a throw to the mark. */
export function receiverNow(s: State) {
  if (s.ball.has < 0) return -1;
  return s.lock >= 0 ? s.lock : receiverFor(s, s.ball.has, s.mark);
}

function reset(s: State) {
  s.stall = STALL;
  s.free = 0;
  s.push = 0;
  s.held = [9, 9];
  s.dead = 0;
  s.up = -1;
  s.handed = false;
  s.flow = false;
  s.next = 0;
  const o = bestOption(s, false, -1, AUTO);
  s.lock = -1;
  s.off = [0, 0];
  if (o) {
    lockOn(s, o);
    aimAt(s, o.at);
  }
  refresh(s);
}

function give(s: State, i: number, random: Random, giver = -1) {
  const side = sideOf(i);
  const p = s.p[i];
  const seat = giver >= 0 ? sport.seatOf(s, giver) : -1;
  sport.take(s, i, random);
  if (seat >= 0) sport.claim(s, i, seat);
  sport.stun(p, 0);
  s.dive[i] = 0;
  p.vx = p.vy = 0;
  p.dash = 0;
  s.got = 0;
  s.who = -1;
  // Take away the middle of the field more often than not.
  const middle = p.y < MID ? 1 : -1;
  s.force = random.next() < 0.65 ? middle : -middle;
  match(s, 1 - side);
  arrange(s, random, giver);
  reset(s);
  carry(s);
}

function lineUp(s: State, side: SportSide, random: Random) {
  sport.restart(s, side, random);
  s.dive = s.p.map(() => 0);
  s.plans = s.p.map(() => [SET, 0, 0, 0, -1]);
  s.ball.flight = '';
  give(s, side * 3, random);
  s.got = 99;
}

export function start(goal: number, random: Random, seats = 2, squad?: SquadStart): State {
  const base = sport.start({ goal, seconds: secondsFor(goal), sides: seats, squad }, random);
  const s: State = {
    ...base,
    stall: STALL,
    mark: { x: CX, y: MID },
    free: 0,
    lock: -1,
    off: [0, 0],
    bend: 1,
    push: 0,
    held: null,
    air: [0, 0, 0, 0, 0, 60, HAND],
    flow: false,
    handed: false,
    dive: base.p.map(() => 0),
    dead: 0,
    up: -1,
    who: -1,
    got: 99,
    plans: base.p.map(() => [SET, 0, 0, 0, -1]),
    force: 1,
    next: 0,
  };
  give(s, 0, random);
  s.got = 99;
  return s;
}

/** Throws to `to`, for teammate `recv`. */
export function toss(
  s: State,
  to: SportSpot,
  recv: number,
  curved: boolean,
  random: Random,
  pad?: Pad,
) {
  const b = s.ball;
  const i = b.has;
  if (i < 0 || recv < 0) return;
  const side = sideOf(i);
  const p = s.p[i];
  const seat = sport.seatOf(s, i);
  const spot = inRange(p, to.x, to.y);
  const quick = sport.quick(s);
  const bow = curved ? bowFor(gap(p, spot)) * (s.bend || 1) : 0;
  const f = throwFor(s, i, spot, bow, quick);
  const out = along(f, 0.1);
  sport.send(s, out.x, out.y, 500, 'pass');
  s.air = f;
  b.x = f[0];
  b.y = f[1];
  face(p, out);
  b.recv = recv;
  p.cool = 999;
  s.flow = quick;
  s.lock = -1;
  s.free = 0;
  s.push = 0;
  s.luck = drawLuck(random);
  s.handed = false;
  s.held = null;
  s.next = 0;
  if (keeper(s, recv) < 0 && seat >= 0) {
    sport.claim(s, recv, seat, pad);
    if (s.seats[seat].on === recv) {
      s.handed = true;
      s.held = [9, 9];
    }
  }
  for (const j of SIDES[side]) {
    if (j === recv) continue;
    if (j === i || !cutting(s, j)) setPlan(s, j, SET, homeFor(s, j), 20);
  }
  s.who = pickChaser(s);
  for (const t of s.seats) {
    t.queued = false;
    if (t.side !== side) t.cycle = 0;
  }
}

/** Where a disc on the ground at `spot` is put back in play by `side`. */
function restartSpot(side: SportSide, spot: SportSpot): SportSpot {
  const d = clampTo(depth(side, spot.x), ZONE + 20, W - ZONE - 20);
  return inside(at(side, d), spot.y, 50);
}

function turnover(s: State, call: string, by: number, random: Random) {
  const b = s.ball;
  const next = 1 - b.side;
  sport.drop(s);
  b.vx = b.vy = 0;
  b.age = 0;
  b.side = next;
  b.by = by;
  s.next = 0;
  s.handed = false;
  s.held = null;
  s.free = 0;
  s.lock = -1;
  s.luck = drawLuck(random);
  for (const p of s.p) p.cool = 0;
  const spot = restartSpot(next, b);
  s.mark = { x: Math.round(spot.x), y: Math.round(spot.y) };
  // Whoever made the play, or a steered player close by, picks it up.
  let up = by >= 0 && sideOf(by) === next ? by : -1;
  if (up < 0) {
    const lead = squadLeaders(s, next);
    const led = sport.nearest(s, next, spot, (j) => lead.includes(sport.seatOf(s, j)));
    const any = sport.nearest(s, next, spot);
    up = led >= 0 && gap(s.p[led], spot) < gap(s.p[any], spot) + 120 ? led : any;
  }
  s.up = up;
  s.who = -1;
  s.dead = 50;
  sport.clock.say(s, call, next, 1.1);
}

function caught(s: State, i: number, random: Random) {
  const b = s.ball;
  const side = sideOf(i);
  const p = s.p[i];
  const laid = s.dive[i] > 0;
  const giver = b.by;
  for (const q of s.p) q.cool = 0;
  if (side !== b.side) {
    if (laid) {
      // A diving defender knocks it down.
      b.x = roundTo(clampTo(b.x + b.vx * 0.05, R, W - R), 1);
      b.y = roundTo(clampTo(b.y + b.vy * 0.05, R, H - R), 1);
      return turnover(s, 'block', i, random);
    }
    if (inZone(side, p.x) || depth(side, p.x) < ZONE) Object.assign(p, restartSpot(side, p));
    give(s, i, random);
    sport.clock.say(s, 'pick', side, 1.1);
    return;
  }
  if (inZone(side, p.x)) {
    const long = len(s.air[2] - s.air[0], s.air[3] - s.air[1]) > 340;
    s.dive[i] = 0;
    s.who = -1;
    s.got = 0;
    b.by = i;
    b.vx = b.vy = 0;
    p.vx = p.vy = 0;
    face(p, { x: p.x - way(side) * 10, y: p.y + (p.y - MID) * 0.02 });
    b.x = roundTo(clampTo(p.x + p.fx * 24, R, W - R), 1);
    b.y = roundTo(clampTo(p.y + p.fy * 24, R, H - R), 1);
    sport.score(s, side, 1, laid ? 'layout' : long ? 'huck' : 'goal');
    return;
  }
  const then = i === b.recv ? s.next : 0;
  give(s, i, random, giver);
  if (then === THEN_CURVE) s.next = THEN_CURVE;
  if (laid) sport.clock.say(s, 'grab', side, 0.9);
}

function reachOf(s: State, i: number) {
  const b = s.ball;
  const laid = s.dive[i] > 0;
  if (i === b.recv) return laid ? LAY_CATCH : CATCH;
  if (sideOf(i) === b.side) return laid ? LAY_CATCH : MATE;
  return (
    ((laid ? LAY_BLOCK : PICK) + (s.air[4] ? HANG : 0)) * ramp(len(b.x - s.air[0], b.y - s.air[1]))
  );
}

function fly(s: State, random: Random) {
  const b = s.ball;
  const f = s.air;
  const now = discAt(f, b.age);
  const next = discAt(f, b.age + 1);
  b.vx = roundTo((now.x - b.x) * RATE, 0);
  b.vy = roundTo((now.y - b.y) * RATE, 0);
  b.x = roundTo(now.x, 1);
  b.y = roundTo(now.y, 1);
  const end = f[5] + tail(f);
  const gone = len(b.x - f[0], b.y - f[1]);

  let best = -1;
  let top = Infinity;
  const close = s.who >= 0 && b.recv >= 0 && gap(s.p[s.who], s.p[b.recv]) < 110;
  const early = gone < CLEAR && b.age < f[5];
  const can = (i: number) => {
    const p = s.p[i];
    if (p.cool > 0 || p.stun || p.out || early) return false;
    const laid = s.dive[i] > 0;
    if (now.z > HIGH + (laid ? 8 : 0)) return false;
    if (sideOf(i) === b.side && i !== b.recv && b.age < f[5] * 0.6) return false;
    // Take a throw into the end zone inside it.
    return !(i === b.recv && !laid && inZone(b.side, f[2]) && !inZone(b.side, p.x) && b.age < f[5]);
  };
  for (let i = 0; i < s.p.length; i++) {
    const p = s.p[i];
    const d = gap(p, b);
    if (d > LAY_CATCH || !can(i)) continue;
    const r = reachOf(s, i);
    if (d > r) continue;
    const closing = gap(p, next) < d - 0.5;
    // Let it come into the hands while it is still on its way.
    if (s.dive[i] === 0 && closing && d > r * (close ? 0.75 : 0.55) && b.age < end) continue;
    if (d < top) {
      top = d;
      best = i;
    }
  }
  if (best >= 0) {
    // Everyone near enough goes up for it. Whoever stands on the side the
    // disc comes from has the inside.
    const front = discAt(f, Math.max(0, b.age - 6));
    const worth = (i: number) => {
      const p = s.p[i];
      return (
        (gap(p, b) + gap(p, front)) / 2 -
        (sideOf(i) === b.side ? EDGE_IN : sport.seatOf(s, i) >= 0 ? 6 : 0) -
        (s.dive[i] > 0 ? 10 : 0)
      );
    };
    const first = best;
    top = worth(first);
    for (let i = 0; i < s.p.length; i++) {
      if (i === first || sideOf(i) === sideOf(first)) continue;
      const r = Math.max(reachOf(s, i), CATCH * ramp(gone)) + 8;
      if (gap(s.p[i], b) > r || !can(i)) continue;
      const v = worth(i);
      if (v < top) {
        top = v;
        best = i;
      }
    }
  }
  if (best >= 0) return caught(s, best, random);
  if (b.age >= end) turnover(s, 'drop', -1, random);
}

// Controls

/** Whether controls held over from before should still be ignored. */
function stale(s: State, pad: Pad) {
  if (!s.held) return false;
  const idle = !pad.pointing && len(pad.x, pad.y) < 0.2;
  if (idle) {
    s.held = null;
    return false;
  }
  if (s.held[0] === 9 && s.held[1] === 9) {
    // A click in the very step of the catch still aims there.
    if (pad.pointing && (pad.pressed || pad.alt)) {
      s.held = null;
      return false;
    }
    s.held = [roundTo(pad.x), roundTo(pad.y)];
    return true;
  }
  const [hx, hy] = s.held;
  const moved = pad.pointing
    ? len(pad.x - hx, pad.y - hy) > 24
    : (pad.x * hx + pad.y * hy) / (len(pad.x, pad.y) * len(hx, hy) || 1) < 0.8;
  if (moved) {
    s.held = null;
    return false;
  }
  return true;
}

/** The teammate whose path the mark at `spot` rests on, or -1. */
function snapTo(s: State, spot: SportSpot) {
  const i = s.ball.has;
  let best = -1;
  let near = SNAP;
  for (const j of SIDES[sideOf(i)]) {
    if (j === i) continue;
    const d = Math.min(gap(spot, s.p[j]), gap(spot, leadFor(s, j))) - (j === s.lock ? 18 : 0);
    if (d < near) {
      near = d;
      best = j;
    }
  }
  return best;
}

/** Where a throw to the teammate the mark rests on goes. */
function locked(s: State): SportSpot {
  const l = leadFor(s, s.lock);
  return s.off[0] || s.off[1] ? inRange(s.p[s.ball.has], l.x + s.off[0], l.y + s.off[1]) : l;
}

function lockOn(s: State, o: Option) {
  const l = leadFor(s, o.to);
  s.lock = o.to;
  s.off = [Math.round(o.at.x - l.x), Math.round(o.at.y - l.y)];
}

/** Where a throw would go now. */
export const aimOf = (s: State): SportSpot => (s.lock >= 0 && s.ball.has >= 0 ? locked(s) : s.mark);

function steer(s: State, pad: Pad) {
  const b = s.ball;
  const p = s.p[b.has];
  const old = stale(s, pad);
  if (pad.pointing) {
    if (!old) {
      s.free = 1;
      s.off = [0, 0];
      aimAt(s, inRange(p, pad.x, pad.y));
      s.lock = snapTo(s, s.mark);
    }
  } else {
    const m = len(pad.x, pad.y);
    if (!old && m > 0.2) {
      if (!s.free) {
        s.free = 1;
        s.push = 0;
        s.off = [0, 0];
      }
      s.push = Math.min(60, s.push + 1);
      // Fine at first, then quick across the field.
      const v = (320 + Math.min(1, s.push / 24) * 340) / RATE / Math.max(1, m);
      aimAt(s, inRange(p, s.mark.x + pad.x * v, s.mark.y + pad.y * v));
      s.lock = snapTo(s, s.mark);
    } else {
      s.push = 0;
      if (s.free && s.lock >= 0) aimAt(s, locked(s));
    }
  }
  if (!s.free) {
    if (b.age % 10 === 0 || s.lock < 0) {
      const o = bestOption(s, false, s.lock, AUTO);
      if (o) lockOn(s, o);
    }
    if (s.lock >= 0) {
      const to = locked(s);
      aimAt(s, { x: s.mark.x + (to.x - s.mark.x) * 0.3, y: s.mark.y + (to.y - s.mark.y) * 0.3 });
    }
  }
  if (b.age % 6 === 0) refresh(s);
}

/** Brings a throw into space a little back toward a receiver who couldn't reach it. */
function soften(s: State, recv: number, to: SportSpot, curved: boolean): SportSpot {
  const p = s.p[s.ball.has];
  const q = s.p[recv];
  const d = gap(q, to);
  const can = CATCH + (flightTime(gap(p, to), curved) + 0.25) * RUN * 0.9;
  if (d <= can) return to;
  const k = Math.min(70, d - can) / d;
  return inRange(p, to.x + (q.x - to.x) * k, to.y + (q.y - to.y) * k);
}

function release(s: State, curved: boolean, random: Random, pad?: Pad, to = -1) {
  const i = s.ball.has;
  const side = sideOf(i);
  const recv = to >= 0 ? to : receiverNow(s);
  if (recv < 0) return;
  const spot =
    to >= 0
      ? to === s.lock
        ? locked(s)
        : spaceFor(s, to, AUTO).at
      : s.lock >= 0
        ? locked(s)
        : soften(s, recv, s.mark, curved);
  if (curved && (to >= 0 || pad?.pointing)) s.bend = bendFor(s, side, s.p[i], spot, recv, s.bend);
  toss(s, spot, recv, curved, random, pad);
}

/** What the main button does for `seat`. */
export function action(s: State, seat: Seat) {
  const t = s.seats[seat];
  const b = s.ball;
  if (b.has === t.on) return 'Throw';
  if (s.dead > 0) {
    if (b.side !== t.side) return 'Dash';
    return s.up === t.on || keeper(s, s.up) < 0 ? 'Throw' : 'Cut';
  }
  if (s.phase === 'pause') return 'Throw';
  if (sport.attacking(s, t.side)) return b.recv === t.on ? 'Dive' : 'Cut';
  return b.has >= 0 ? 'Dash' : 'Dive';
}

/** What the second button does for `seat`. */
export function second(s: State, seat: Seat) {
  const t = s.seats[seat];
  const b = s.ball;
  if (b.has === t.on || s.phase === 'pause') return 'Curve';
  const ours = s.dead > 0 ? b.side === t.side : sport.attacking(s, t.side);
  if (ours) {
    if (s.dead > 0) return action(s, seat) === 'Throw' ? 'Curve' : 'Call';
    return b.recv === t.on ? 'Curve' : 'Call';
  }
  if (sport.free(s, seat).length > 0) return 'Switch';
  return flying(s) ? 'Dash' : 'Dive';
}

/** Where Switch looks for the next defender. */
export const focus = (s: State): SportSpot => (flying(s) ? target(s) : s.ball);

function act(s: State, seat: Seat, pad: Pad, random: Random) {
  const t = s.seats[seat];
  const b = s.ball;
  const i = t.on;
  const p = s.p[i];

  if (b.has === i) {
    steer(s, pad);
    face(p, aimOf(s), 0.25);
    const pick = pad.swap ? (pad.pick ?? -1) : -1;
    if (pick >= 0 && pick < s.p.length && pick !== i && sideOf(pick) === t.side) {
      // Computer players name the place and the receiver together.
      if (pad.pointing && (pad.pressed || pad.alt)) {
        const to = inRange(p, pad.x, pad.y);
        if (pad.alt) s.bend = bendFor(s, t.side, p, to, pick);
        return toss(s, to, pick, !!pad.alt, random, pad);
      }
      return release(s, false, random, pad, pick);
    }
    if (pad.pressed) return release(s, false, random, pad);
    if (pad.alt) return release(s, true, random, pad);
    if (s.next === THEN_CURVE && b.age >= 8) return release(s, true, random, pad);
    return;
  }

  if (flying(s) && b.recv === i) {
    if (pad.alt && b.age > 6) s.next = THEN_CURVE;
    if (diving(s, i) || p.stun) return;
    // An early press waits until the disc is near enough to dive for.
    if (pad.pressed && b.age > 10) s.next = THEN_DIVE;
    if (s.next === THEN_DIVE) {
      const soon = discAt(s.air, Math.min(s.air[5] + tail(s.air), b.age + 12));
      if ((gap(p, soon) < 150 || b.age > s.air[5] - 12) && dive(s, i)) {
        s.next = 0;
        return;
      }
    }
    const [dx, dy] = sport.push(s, seat, pad);
    if ((s.handed && stale(s, pad)) || (!dx && !dy)) return chase(s, i);
    // Steering leans the run, and the receiver still finds the disc.
    const m = meetAt(s, i);
    const d = gap(p, m) || 1;
    if (d < 12) return chase(s, i);
    const help = s.handed ? 1.3 : 0.8;
    const ax = ((m.x - p.x) / d) * help + dx * 0.6;
    const ay = ((m.y - p.y) / d) * help + dy * 0.6;
    const l = len(ax, ay) || 1;
    return sport.move(p, ax / l, ay / l, RUN);
  }

  const dir = sport.push(s, seat, pad);
  const [dx, dy] = dir;
  const ours = sport.attacking(s, t.side);
  if (ours) {
    if (pad.alt && shared(s)) t.ask = sport.steps(1.5);
  } else {
    const own = !!pad.alt && sport.crowded(s, t.side);
    if (own && !p.stun && s.dive[i] === 0) {
      // With nobody to switch to, the second button offers the other move.
      if (flying(s)) sport.dash(p, dx, dy);
      else if (dive(s, i, dx, dy)) return;
    }
    if ((pad.swap || (pad.alt && !own)) && sport.switchFor(s, seat, pad, focus(s), true)) return;
  }
  if (diving(s, i) || p.stun) return;
  if (sport.dashing(p)) return;
  if (pad.pressed) {
    if (flying(s) && !ours) {
      if (dive(s, i, dx, dy)) return;
    } else if (ours) {
      // Cut the way the controls push, or into open space.
      const to = dx || dy ? { x: p.x + dx * 200, y: p.y + dy * 200 } : cutFor(s, i, random);
      if (sport.dash(p, to.x - p.x, to.y - p.y)) breakTo(s, i, inside(to.x, to.y));
    } else if (dx || dy) sport.dash(p, dx, dy);
    else {
      const to = guardSpot(s, i);
      if (gap(p, to) > 60) sport.dash(p, to.x - p.x, to.y - p.y);
      else sport.dash(p, b.x - p.x, b.y - p.y);
    }
  }
  if (flying(s) && !ours && (dx || dy)) {
    // Running at the disc, a defender is drawn a little toward it.
    const m = meetAt(s, i, 20);
    const d = gap(p, m);
    const push = len(dx, dy);
    if (d > 15 && d < 260) {
      const ux = (m.x - p.x) / d;
      const uy = (m.y - p.y) / d;
      if ((ux * dx + uy * dy) / push > 0.6) {
        const ax = dx / push + ux * 0.5;
        const ay = dy / push + uy * 0.5;
        const l = len(ax, ay) / push;
        return sport.move(p, ax / l, ay / l, RUN);
      }
    }
  }
  sport.move(p, dx, dy, RUN);
}

/** A holder nobody steers throws by themselves. */
function selfThrow(s: State, random: Random) {
  const b = s.ball;
  if (b.age < 40 || b.age % 10 !== 0) return;
  const o = bestOption(s);
  if (!o) return;
  lockOn(s, o);
  aimAt(s, o.at);
  if (o.safe > 0.15 - b.age / 600 || s.stall < RATE) {
    if (o.curved) s.bend = bendFor(s, b.side, s.p[b.has], o.at, o.to);
    toss(s, o.at, o.to, o.curved, random);
  }
}

/** Keeps the holder planted and gives them room. */
function plant(s: State, x: number, y: number) {
  const b = s.ball;
  sport.separate(s);
  if (b.has < 0) return;
  const p = s.p[b.has];
  p.x = x;
  p.y = y;
  p.vx = p.vy = 0;
  for (let j = 0; j < s.p.length; j++) {
    if (j === b.has) continue;
    const q = s.p[j];
    const d = gap(p, q) || 1;
    const room = SIZE * 2 + 14;
    if (d < room) {
      q.x = p.x + ((q.x - p.x) / d) * room;
      q.y = p.y + ((q.y - p.y) / d) * room;
    }
  }
}

function pickUp(s: State, random: Random) {
  const b = s.ball;
  const side = b.side;
  s.dead--;
  for (let i = 0; i < s.p.length; i++) {
    const p = s.p[i];
    if (diving(s, i) || p.stun) continue;
    if (i === s.up) {
      run(p, s.mark.x, s.mark.y, RUN * 1.3);
      continue;
    }
    const mine = sideOf(i) === side;
    // Spread out in the order they stand, so nobody crosses over.
    let k = 0;
    let n = 0;
    for (const j of SIDES[sideOf(i)]) {
      if (j === s.up) continue;
      n++;
      if (s.p[j].y < p.y || (s.p[j].y === p.y && j < i)) k++;
    }
    const across = n === 2 ? (k ? 150 : -150) : (k - 1) * 170;
    const d = Math.min(W - 70, depth(side, s.mark.x) + (mine ? 200 : 250));
    run(p, at(side, d), MID + across + (s.mark.y - MID) * 0.3, RUN * 0.85);
  }
  // The disc slides to where it is put in play.
  b.x = roundTo(b.x + (s.mark.x - b.x) * 0.12, 1);
  b.y = roundTo(b.y + (s.mark.y - b.y) * 0.12, 1);
  sport.separate(s);
  sport.tidy(s);
  const p = s.p[s.up];
  if (s.dead > 0) return;
  if (gap(p, s.mark) > 30 && b.age < 110 && !p.stun) {
    s.dead = 1;
    return;
  }
  if (p.stun && b.age < 110) {
    s.dead = 1;
    return;
  }
  Object.assign(p, { x: s.mark.x, y: s.mark.y });
  s.dive = s.dive.map(() => 0);
  for (const q of s.p) sport.stun(q, 0);
  give(s, s.up, random);
}

export function step(s: State, inputs: readonly unknown[], random: Random) {
  if (s.over) return;
  const pads = sport.read(s, inputs);
  const b = s.ball;
  const phase = sport.clock.tick(s, flying(s));
  if (phase === 'over') return;
  sport.count(s);
  if (s.got < 99) s.got++;

  if (phase === 'pause' || phase === 'restart') {
    for (let i = 0; i < s.p.length; i++) {
      s.dive[i] = 0;
      sport.move(s.p[i], 0, 0, 0, 0.08);
    }
    sport.tidy(s);
    if (phase === 'restart') lineUp(s, 1 - s.last, random);
    return;
  }
  if (phase === 'ready') return;
  b.age++;
  if (s.dead > 0) return pickUp(s, random);

  const holder = b.has >= 0 ? s.p[b.has] : null;
  const hx = holder?.x ?? 0;
  const hy = holder?.y ?? 0;
  for (let k = 0; k < s.seats.length; k++) act(s, k, pads[k], random);
  for (let i = 0; i < s.p.length; i++) {
    if (sport.seatOf(s, i) >= 0) {
      if (shared(s) && sideOf(i) === b.side && b.has !== i && b.recv !== i)
        attack(s, i, random, true);
      else if (s.plans[i][0] === WRONG && --s.plans[i][3] <= 0) s.plans[i][0] = SET;
      continue;
    }
    if (diving(s, i) || s.p[i].stun) continue;
    if (b.has === i) selfThrow(s, random);
    else if (flying(s) && b.recv === i) chase(s, i);
    else if (sideOf(i) === b.side) attack(s, i, random);
    else defend(s, i, random);
  }
  if (holder && b.has >= 0) plant(s, hx, hy);
  else sport.separate(s);
  sport.tidy(s);

  if (b.has >= 0) {
    carry(s);
    if (--s.stall <= 0) turnover(s, 'stall', -1, random);
    return;
  }
  if (flying(s)) fly(s, random);
}
