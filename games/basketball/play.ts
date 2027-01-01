import {
  type AirBody,
  arcs,
  clampTo,
  drawLuck,
  gapBetween as gap,
  type Pad,
  type Point,
  type Random,
  type Runner,
  roundTo,
  type Seat,
  type SportBall,
  type SportSide,
  type SportSpot,
  type SportState,
  teamSport,
} from 'zolvery';

export const W = 960;
export const H = 560;
export const CX = W / 2;
export const MID = H / 2;
/** Distance of each hoop from its baseline. */
export const HOOP = 72;
/** Height of the rim above the floor. */
export const RIM_Z = 70;
/** Radius of the three-point arc. */
export const ARC = 235;
/** Inside this distance a shot is a layup or a dunk. */
export const CLOSE = 105;
export const R = 12;
export const SIZE = 21;
const RUN = 270;
const PASS = 820;
const RATE = 60;
/** Steps into a jump shot at which it is best released. */
export const PEAK = 28;
/** Steps after which a jump shot goes up by itself. */
export const MOST = 48;
/** A release sooner than this leaves the meter running for a second press. */
const TAP = 11;
/** Steps of standing still after which the perfect window stops growing. */
export const STEADY = RATE / 2;
/** The most standing still widens the perfect window, as a share of it. */
export const CALM = 0.3;
/** Distance from the hoop at which the perfect window is narrowest. */
const DEEP = 340;
export const JUMP = 30;
/** Steps a rebound hangs in the air. */
export const HANG = 48;
export const SHOT_CLOCK = 14 * RATE;

export const GOAL = 21;
/** Seconds on the clock. Stoppages add about a fifth, so the usual game lasts two to three minutes. */
export const secondsFor = (goal: number) => (goal <= 11 ? 100 : goal <= GOAL ? 150 : 200);

export type Ball = SportBall & AirBody;

export interface State extends SportState {
  ball: Ball;
  /** Steps each runner has left in the air. */
  air: number[];
  /** Steps left on the shot clock. */
  shot: number;
  /** Steps the side with the ball has had it. */
  poss: number;
  /** Steps the carrier has been rising for a shot, or 0. */
  rise: number;
  /** Whether the meter runs on after a tap. */
  latch: boolean;
  /** Half the width of the perfect window, in steps. */
  win: number;
  /** The same before standing still widens it, fixed as the shot begins. */
  base: number;
  /** Steps the carrier has stood still, up to `STEADY`. */
  still: number;
  /** The hand that dribbles, 1 or -1. */
  hand: number;
  /** The way the carrier has been driving. */
  drive: [number, number];
  /** Steps until a shot reaches the rim. */
  due: number;
  pts: number;
  good: boolean;
  kind: '' | 'swish' | 'oop';
  /** How the last release went: -1 early, 0 perfect, 1 late, 2 none. */
  rel: number;
  /** Where a rebound comes down. */
  land: SportSpot;
  /** How many times each side has brought the ball in, when seats share sides. */
  turns?: number[];
}

export const sport = teamSport<State>({
  court: { width: W, height: H, line: HOOP },
  size: 3,
  rate: RATE,
  radius: SIZE,
  speed: RUN,
  grip: 0.28,
  ball: { r: R, ahead: 16 },
  pass: { speed: PASS, lead: 0.5, far: 600 },
  quick: 50 / 60,
  dash: { speed: RUN * 1.6, time: 14 / 60, rest: 3 },
  steal: false,
  safe: { take: 40 / 60, start: 1.5 },
  switching: { margin: 120 },
  ready: 40 / 60,
  pause: 1.25,
  overtime: 45,
  lineup: (_side, attacking) =>
    attacking
      ? [
          [200, 0],
          [330, -170],
          [330, 170],
        ]
      : [
          [330, 0],
          [260, -150],
          [260, 150],
        ],
});
const air = arcs({ gravity: 900, rate: RATE, bounce: 0.6, keep: 0.8 });
const { way, at, depth } = sport.court;
const say = (s: State, call: string, side: SportSide) => sport.clock.say(s, call, side, 0.9);

export const toHoop = (side: SportSide, p: SportSpot) => gap(p, sport.court.goal(side));
export const inAir = (s: State) => s.ball.flight === 'shot' || s.ball.flight === 'dunk';
/** Whether the carrier has just caught a pass. */
export const isFresh = (s: State) => sport.quick(s);

function face(p: Runner, to: SportSpot) {
  const d = gap(p, to);
  if (d < 1) return;
  p.fx = (to.x - p.x) / d;
  p.fy = (to.y - p.y) / d;
}

/** Height of a dribble, bouncing nearly three times a second. */
function bounce(t: number) {
  const u = 1 - Math.abs(((t % 22) / 22) * 2 - 1);
  return 4 + 26 * (1 - u * u);
}

function carry(s: State) {
  const b = s.ball;
  const p = s.p[b.has];
  sport.hold(s);
  if (s.rise > 0) b.z = roundTo(30 + Math.min(s.rise, PEAK) * 1.1);
  else {
    const side = s.hand * 27;
    b.x = p.x + p.fx * 20 - p.fy * side;
    b.y = p.y + p.fy * 20 + p.fx * side;
    b.z = roundTo(bounce(s.t));
    sport.court.fence(b, R);
    b.x = roundTo(b.x);
    b.y = roundTo(b.y);
  }
  b.vz = 0;
}

function settle(s: State) {
  s.rise = 0;
  s.still = 0;
  s.latch = false;
  s.kind = '';
  s.rel = 2;
}

function take(s: State, i: number, random: Random) {
  const b = s.ball;
  const side = sport.sideOf(i);
  const was = b.flight;
  const same = b.side === side;
  if (was === 'pass' && !same) say(s, 'steal', side);
  if (!same) {
    s.shot = SHOT_CLOCK;
    s.poss = 0;
  } else if (was !== 'pass') s.shot = Math.max(s.shot, 8 * RATE);
  sport.take(s, i, random);
  settle(s);
  const p = s.p[i];
  sport.stun(p, 0);
  s.air[i] = Math.min(s.air[i], 8);
  face(p, sport.court.goal(side));
  s.drive = [0, 0];
  carry(s);
}

/** The runner who brings the ball in for `side`. Seats sharing a side take turns. */
function ledBy(s: State, side: SportSide) {
  const mine = s.seats.filter((t) => t.side === side);
  return mine[(s.turns?.[side] ?? 0) % mine.length].on;
}

/** Gives the ball to the runner steered for `side` where they stand. */
function inbound(s: State, side: SportSide, random: Random, wait?: number) {
  const i = ledBy(s, side);
  if (s.turns) s.turns[side]++;
  s.ball.flight = '';
  s.ball.side = 1 - sport.sideOf(i);
  s.p.forEach((p, j) => {
    p.dash = p.cool = 0;
    s.air[j] = 0;
    sport.stun(p, 0);
  });
  for (const t of s.seats) t.queued = false;
  take(s, i, random);
  s.ball.safe = 90;
  sport.clock.ready(s, wait);
  const t = s.seats[sport.seatOf(s, i)];
  t.to = sport.pickMate(s, [0, 0], undefined, t.to);
}

export function start(goal: number, random: Random, seats = 2): State {
  const base = sport.start({ goal, seconds: secondsFor(goal), sides: seats }, random);
  const s: State = {
    ...base,
    ball: { ...base.ball, z: 0, vz: 0 },
    air: base.p.map(() => 0),
    shot: SHOT_CLOCK,
    poss: 0,
    rise: 0,
    latch: false,
    win: 4,
    base: 4,
    still: 0,
    hand: 1,
    drive: [0, 0],
    due: 0,
    pts: 2,
    good: false,
    kind: '',
    rel: 2,
    land: { x: 0, y: 0 },
  };
  // Seat 0 starts with the ball.
  if (seats > 2) s.turns = [1, 0];
  carry(s);
  return s;
}

/** How hard the defense contests a shot by runner `i`, from 0 to 1. */
export function contest(s: State, i: number) {
  const p = s.p[i];
  const side = sport.sideOf(i);
  const g = sport.court.goal(side);
  const far = gap(p, g) || 1;
  const ux = (g.x - p.x) / far;
  const uy = (g.y - p.y) / far;
  let most = 0;
  for (const j of sport.members(1 - side)) {
    const q = s.p[j];
    if (q.stun) continue;
    const d = gap(p, q) || 1;
    const front = ((q.x - p.x) * ux + (q.y - p.y) * uy) / d;
    let c = clampTo((120 - d) / 70, 0, 1) * (front > 0.2 ? 1 : 0.5);
    if (s.air[j] > 0) c = Math.min(1, c * 1.4);
    if (c > most) most = c;
  }
  return most;
}

/** The chance an open jump shot from `far` drops with an ordinary release. */
export function odds(far: number) {
  if (far < CLOSE) return 0.8;
  if (far <= ARC) return 0.6 - ((far - CLOSE) / (ARC - CLOSE)) * 0.1;
  return Math.max(0.03, 0.45 - (far - ARC) * 0.003);
}

/** Half the perfect window, in steps, for an open jump shot from `far`. */
export const windowAt = (far: number) => 5.8 - clampTo((far - CLOSE) / (DEEP - CLOSE), 0, 1) * 3.9;

/** How steady the carrier is, from 0 on the move to 1 after `STEADY` steps. Most comes early. */
export function steadiness(s: State) {
  const left = 1 - Math.min(1, s.still / STEADY);
  return 1 - left * left;
}

function baseOf(s: State) {
  const b = s.ball;
  const w = windowAt(toHoop(b.side, s.p[b.has])) * (1 - contest(s, b.has) * 0.5);
  return roundTo(clampTo(w + (isFresh(s) ? 1.5 : 0), 1.6, 8));
}

/** Widens the whole window, which spans `2 * base + 1` steps. */
const widen = (base: number, steady: number) =>
  roundTo(((base * 2 + 1) * (1 + CALM * steady) - 1) / 2);

/** Half the perfect window, in steps, for the carrier's shot. */
export const windowOf = (s: State, steady = steadiness(s)) => widen(baseOf(s), steady);

function pass(s: State, to: number, pad: Pad) {
  const b = s.ball;
  if (to < 0) return;
  s.p[b.has].dash = 0;
  settle(s);
  sport.pass(s, to, pad);
  b.z = 32;
  const time = Math.max(0.12, gap(b, s.p[to]) / PASS);
  b.vz = roundTo((air.gravity * time) / 2);
}

/** Sends the ball on an arc that comes down at the rim after `time` seconds. */
function lob(s: State, side: SportSide, flight: string, time: number) {
  const b = s.ball;
  const g = sport.court.goal(side);
  sport.send(s, g.x, g.y, 300, flight);
  b.z = 55;
  s.due = Math.round(time * RATE);
  air.lob(b, g.x, g.y, { time: s.due / RATE, z: RIM_Z });
}

function shoot(s: State, seat: Seat, random: Random, oop = false) {
  const i = s.ball.has;
  const p = s.p[i];
  const side = sport.sideOf(i);
  const g = sport.court.goal(side);
  const far = gap(p, g);
  const c = contest(s, i);
  const fresh = isFresh(s);
  const rise = s.rise;
  s.seats[seat].queued = false;
  p.dash = 0;
  settle(s);
  s.luck = drawLuck(random);
  s.air[i] = JUMP;
  if (far < CLOSE || oop) {
    const dunk = oop || (c < 0.5 && far < CLOSE - 10);
    s.pts = 2;
    s.good = random.next() < (oop ? 0.92 : dunk ? 0.9 : 0.78) - c * 0.5 + (fresh ? 0.1 : 0);
    s.kind = oop ? 'oop' : '';
    const time = dunk ? 0.36 : 0.5;
    p.vx = ((g.x - p.x) / time) * (dunk ? 0.6 : 0.3);
    p.vy = ((g.y - p.y) / time) * (dunk ? 0.6 : 0.3);
    lob(s, side, dunk ? 'dunk' : 'shot', time);
    return;
  }
  const off = rise - PEAK;
  const miss = Math.abs(off) - s.win;
  let chance = odds(far) - c * 0.28 + (fresh ? 0.16 : 0);
  if (miss <= 0) {
    chance += 0.28;
    s.kind = 'swish';
    s.rel = 0;
  } else {
    chance -= Math.min(0.35, miss * 0.035);
    s.rel = off < 0 ? -1 : 1;
  }
  if (far > ARC + 60) chance *= 0.6;
  s.pts = far > ARC ? 3 : 2;
  s.good = random.next() < clampTo(chance, 0.03, 0.95);
  lob(s, side, 'shot', 0.6 + far * 0.0012);
}

function score(s: State) {
  const b = s.ball;
  const call =
    s.kind === 'oop'
      ? 'oop'
      : b.flight === 'dunk'
        ? 'dunk'
        : s.pts === 3
          ? 'three'
          : s.kind === 'swish'
            ? 'swish'
            : 'two';
  Object.assign(b, sport.court.goal(b.side), { z: RIM_Z, vx: 0, vy: 0, vz: -60 });
  sport.score(s, b.side, s.pts, call);
}

function loose(s: State, flight: string, random: Random) {
  sport.drop(s);
  s.ball.flight = flight;
  s.ball.age = 0;
  s.kind = '';
  for (const t of s.seats) t.lock = 0;
  s.luck = drawLuck(random);
}

function rebound(s: State, random: Random) {
  const b = s.ball;
  const side = b.side;
  const g = sport.court.goal(side);
  const p = s.p[b.by];
  const far = gap(p, g);
  // Long shots bring long rebounds, often to the far side.
  const out = 80 + Math.min(far, 350) * 0.4 + random.next() * 70;
  const uy = (-(p.y - MID) / (far || 1)) * 0.7 + (random.next() * 2 - 1) * 0.9;
  const ux = 0.5 + random.next() * 0.6;
  const n = Math.sqrt(ux * ux + uy * uy);
  const spot = { x: g.x - (way(side) * ux * out) / n, y: MID + (uy * out) / n };
  sport.court.fence(spot, 40);
  Object.assign(b, g, { z: RIM_Z });
  air.lob(b, spot.x, spot.y, { time: HANG / RATE, z: 55 });
  s.land = { x: Math.round(spot.x), y: Math.round(spot.y) };
  p.cool = 10;
  loose(s, 'board', random);
}

function swat(s: State, j: number, random: Random) {
  const b = s.ball;
  const side = sport.sideOf(j);
  s.p[b.by].cool = 45;
  s.p[j].cool = 12;
  b.vx = roundTo(way(side) * (220 + random.next() * 120));
  b.vy = roundTo((random.next() * 2 - 1) * 220);
  b.vz = 120;
  loose(s, '', random);
  b.side = side;
  b.by = j;
  s.shot = SHOT_CLOCK;
  s.poss = 0;
  say(s, 'block', side);
}

/** Where a loose ball can be met. */
export function meet(s: State, p: SportSpot): SportSpot {
  if (s.ball.flight === 'board') return s.land;
  const [x, y] = sport.meet(p, s.ball);
  return { x, y };
}

/** Spots around the hoop: distance from the baseline and offset from the middle. */
const SPOTS: Point[] = [
  [HOOP + 262, 0],
  [HOOP + 190, -185],
  [HOOP + 190, 185],
  [HOOP + 15, -225],
  [HOOP + 15, 225],
];

const above = (s: State, i: number, among: number[]) =>
  among.every((j) => j === i || s.p[i].y < s.p[j].y || (s.p[i].y === s.p[j].y && i < j));

/**
 * Who on `side` goes after the ball. With several seats on a side it is the
 * seat nearest the play.
 */
export function chaser(s: State, side: SportSide, at: SportSpot = s.ball) {
  let best = -1;
  let top = Infinity;
  const shared = s.seats.length > 2;
  for (const t of s.seats) {
    if (t.side !== side) continue;
    if (!shared) return t.on;
    const p = s.p[t.on];
    const home = sport.court.home(side);
    // Prefer a defender between the ball and the hoop.
    const d = gap(p, at) + (gap(p, home) > gap(at, home) + 20 ? 60 : 0);
    if (d < top) {
      top = d;
      best = t.on;
    }
  }
  return best;
}

/** Where runner `i` should be while someone else on their side has the ball. */
export function spread(s: State, i: number): Point {
  const side = sport.sideOf(i);
  const b = s.ball;
  const g = sport.court.goal(side);
  const leadI = b.has >= 0 ? b.has : b.recv;
  const lead = s.p[leadI];
  const others = sport
    .members(side)
    .filter((j) => (s.seats.length > 2 ? j !== leadI : sport.seatOf(s, j) < 0));
  const upper = above(s, i, others);
  const off = lead.y - MID;
  const deep = depth(1 - side, lead.x) < 220;
  const pair =
    Math.abs(off) < 80 ? [1, 2] : off < 0 ? (deep ? [0, 2] : [3, 2]) : deep ? [1, 0] : [1, 4];
  const k = SPOTS[pair[upper ? 0 : 1]];
  // Now and then one teammate cuts to the basket.
  const cycle = (s.poss + (upper ? 0 : 150)) % 300;
  if (cycle > 190 && cycle < 280 && gap(lead, g) > 150 && depth(side, lead.x) > CX - 100)
    return [g.x - way(side) * 45, MID + (upper ? -40 : 40)];
  const spot = { x: at(1 - side, k[0]), y: MID + k[1] };
  const q = s.p[sport.nearest(s, 1 - side, spot)];
  // Slide away from a defender sitting on the spot.
  if (gap(q, spot) < 70) {
    spot.y += q.y < spot.y ? 55 : -55;
    spot.x -= way(side) * 25;
  }
  return [spot.x, clampTo(spot.y, 40, H - 40)];
}

/** Where runner `i` waits for a rebound while a shot is in the air. */
export function crash(s: State, i: number): Point {
  const side = sport.sideOf(i);
  const b = s.ball;
  const upper = above(
    s,
    i,
    sport.members(side).filter((j) => (s.seats.length > 2 ? j !== b.by : sport.seatOf(s, j) < 0)),
  );
  const back = b.side === side ? 100 : 85;
  const hoop = sport.court.goal(b.side);
  return [hoop.x - way(b.side) * back, MID + (upper ? -70 : 70)];
}

/** Where runner `i` guards while `on` takes the ball handler. */
export function cover(s: State, i: number, on: number): Point {
  const side = sport.sideOf(i);
  const b = s.ball;
  const home = sport.court.home(side);
  const mark = b.has >= 0 ? b.has : b.recv;
  const guards = sport
    .members(side)
    .filter((j) => (s.seats.length > 2 ? j !== on : sport.seatOf(s, j) < 0));
  const foes = sport.members(1 - side).filter((j) => j !== mark);
  const q = s.p[sport.assign(s, guards, foes)[guards.indexOf(i)]];
  const c = s.p[mark];
  const cd = gap(c, home) || 1;
  const first = sport.nearest(s, side, c, (j) => guards.includes(j));
  // Help at the rim when the ball handler gets loose.
  if (b.has >= 0 && cd < 260 && gap(s.p[on], c) > 110 && first === i)
    return [c.x + ((home.x - c.x) / cd) * 50, c.y + ((home.y - c.y) / cd) * 50];
  // Man to man, between the opponent and the hoop.
  const d = gap(q, home) || 1;
  const off = Math.min(d * 0.6, d > 330 ? d - 250 : 60 + gap(q, b) * 0.12);
  return [q.x + ((home.x - q.x) / d) * off, q.y + ((home.y - q.y) / d) * off];
}

function support(s: State, i: number, random: Random) {
  const side = sport.sideOf(i);
  const p = s.p[i];
  const b = s.ball;
  const speed = RUN * 0.88;
  const go = ([x, y]: Point) => sport.toward(p, x, y, speed);

  if (sport.attacking(s, side)) return go(spread(s, i));
  if (inAir(s)) return go(crash(s, i));
  if (b.has < 0 && b.flight !== 'pass') {
    const m = meet(s, p);
    if (gap(p, m) < 200 || sport.nearest(s, side, m) === i) {
      if (b.flight === 'board' && s.air[i] === 0 && b.age > 30 && gap(p, b) < 60) s.air[i] = JUMP;
      return go([m.x, m.y]);
    }
    const upper = above(
      s,
      i,
      sport.members(side).filter((j) => sport.seatOf(s, j) < 0),
    );
    return go([CX - way(side) * 120, MID + (upper ? -120 : 120)]);
  }

  go(cover(s, i, chaser(s, side)));
  if (s.air[i] > 0 || b.has < 0) return;
  const c = s.p[b.has];
  const cd = gap(c, sport.court.home(side)) || 1;
  if (s.rise === 12 && gap(p, c) < 80 && random.next() < 0.35) s.air[i] = JUMP;
  else if (cd < CLOSE + 25 && gap(p, c) < 65 && s.t % 10 === 0 && random.next() < 0.25)
    s.air[i] = JUMP;
}

function fly(s: State, random: Random) {
  const b = s.ball;
  air.step(b);

  if (inAir(s)) {
    if (b.z < 120 && b.vz > -100)
      for (const j of sport.members(1 - b.side))
        if (s.air[j] > 4 && s.air[j] < JUMP - 2 && gap(s.p[j], b) < 36) return swat(s, j, random);
    if (--s.due <= 0) {
      if (s.good) score(s);
      else rebound(s, random);
    }
    return;
  }

  if (b.flight === 'pass') {
    const q = s.p[b.recv];
    const d = gap(b, q) || 1;
    // Bend gently toward the receiver.
    const v = Math.max(600, Math.sqrt(b.vx * b.vx + b.vy * b.vy));
    b.vx = roundTo(b.vx + (((q.x - b.x) / d) * v - b.vx) * 0.25);
    b.vy = roundTo(b.vy + (((q.y - b.y) / d) * v - b.vy) * 0.25);
    if (b.z < 28) {
      b.z = 28;
      b.vz = 0;
    }
    for (const j of sport.members(1 - b.side)) {
      const f = s.p[j];
      if (f.cool > 0 || f.stun) continue;
      if (gap(f, b) < (sport.seatOf(s, j) >= 0 ? 26 : 18)) {
        take(s, j, random);
        b.safe = 50;
        return;
      }
    }
    if (d < 36) {
      const from = s.seats.length > 2 ? sport.seatOf(s, b.by) : -1;
      take(s, b.recv, random);
      const k = sport.seatOf(s, b.has);
      // A passer who shares the side can call for the alley-oop too.
      const oop = (k >= 0 && s.seats[k].queued) || (from >= 0 && s.seats[from].queued);
      if (from >= 0) s.seats[from].queued = false;
      if (k >= 0 && oop && toHoop(b.side, q) < CLOSE + 40) shoot(s, k, random, true);
      return;
    }
    if (b.age > 80) loose(s, '', random);
    return;
  }

  if (b.x < R || b.x > W - R) b.vx = roundTo(-b.vx * 0.6);
  if (b.y < R || b.y > H - R) b.vy = roundTo(-b.vy * 0.6);
  sport.court.fence(b, R);
  if (b.flight === 'board' && b.age > HANG + 2) b.flight = '';
  if (b.flight === 'board' && b.vz > 0) return;

  // The best placed player takes it. Jumping reaches higher and farther.
  let best = -1;
  let top = Infinity;
  for (let i = 0; i < s.p.length; i++) {
    const p = s.p[i];
    if (p.cool > 0) continue;
    const up = s.air[i] > 0;
    if (b.z > (up ? 95 : 58)) continue;
    const d = gap(p, b);
    if (d > (up ? 52 : 36)) continue;
    const v = d - (up ? 15 : 0);
    if (v < top) {
      top = v;
      best = i;
    }
  }
  if (best >= 0) take(s, best, random);
}

/** What the action button does for `seat`. */
export function action(s: State, seat: Seat) {
  const t = s.seats[seat];
  const p = s.p[t.on];
  const b = s.ball;
  if (b.has === t.on) return toHoop(t.side, p) < CLOSE ? 'Finish' : 'Shoot';
  if (sport.attacking(s, t.side)) {
    if (b.recv === t.on || s.seats.length <= 2) return 'Shoot';
    return b.has < 0 && b.by === t.on ? 'Shoot' : 'Cut';
  }
  if (b.has >= 0) return s.rise > 0 || toHoop(b.side, p) < CLOSE + 40 ? 'Block' : 'Steal';
  if (inAir(s) && b.side !== t.side) return 'Block';
  return 'Jump';
}

function dribble(s: State, side: SportSide, dx: number, dy: number, random: Random) {
  const b = s.ball;
  const p = s.p[b.has];
  if (sport.dashing(p)) return;
  const j = sport.nearest(s, 1 - side, p);
  const q = s.p[j];
  const near = gap(p, q);
  const m = Math.sqrt(dx * dx + dy * dy);
  // Keep the ball in the hand away from the defender.
  if (near < 140 && b.age % 10 === 0) {
    const cross = p.fx * (q.y - p.y) - p.fy * (q.x - p.x);
    if (Math.abs(cross) > 10) s.hand = cross > 0 ? -1 : 1;
  }
  const [ex, ey] = s.drive;
  const e = Math.sqrt(ex * ex + ey * ey);
  // A sharp cut in front of a defender is a crossover.
  if (
    m > 0.6 &&
    e > 0.5 &&
    near < 100 &&
    (dx * ex + dy * ey) / (m * e) < 0.25 &&
    sport.dash(p, dx, dy)
  ) {
    p.fx = dx / m;
    p.fy = dy / m;
    s.hand = -s.hand;
    s.drive = [0, 0];
    b.safe = Math.max(b.safe, 20);
    const leaning = (q.vx * ex + q.vy * ey) / e;
    if (near < 85 && random.next() < (leaning > 100 ? 0.3 : 0.04)) {
      sport.stun(q, 0.55);
      s.air[j] = 0;
      say(s, 'ankles', side);
    }
    return;
  }
  s.drive = [roundTo(ex + (dx - ex) * 0.08, 3), roundTo(ey + (dy - ey) * 0.08, 3)];
  // A defender set in the way holds their ground.
  let speed = RUN * 0.95;
  for (const k of sport.members(1 - side)) {
    const f = s.p[k];
    const d = gap(p, f) || 1;
    if (f.stun || d > SIZE * 2 + 10 || m < 0.1) continue;
    const ux = (f.x - p.x) / d;
    const uy = (f.y - p.y) / d;
    const into = dx * ux + dy * uy;
    if (into > 0) {
      dx -= ux * into * 0.85;
      dy -= uy * into * 0.85;
      speed = RUN * 0.7;
    }
  }
  sport.move(p, dx, dy, speed);
  if (m < 0.1) face(p, sport.court.goal(side));
}

function reachIn(s: State, i: number, random: Random) {
  const p = s.p[i];
  const b = s.ball;
  const c = s.p[b.has];
  if (p.rest > 0) return;
  p.rest = 80;
  p.hit = 0;
  const d = gap(p, c);
  const reach = Math.min(d, gap(p, b) + 12);
  face(p, c);
  if (d < 110) {
    p.vx = p.fx * 300;
    p.vy = p.fy * 300;
  }
  const chance = 0.48 - clampTo((reach - 45) / 30, 0, 1) * 0.3;
  if (reach < 72 && b.safe === 0 && c.dash === 0 && random.next() < chance) {
    c.cool = 30;
    sport.stun(c, 0.2);
    take(s, i, random);
    b.safe = 60;
    say(s, 'steal', sport.sideOf(i));
    return;
  }
  sport.stun(p, 0.45);
}

function act(s: State, seat: Seat, pad: Pad, random: Random) {
  const t = s.seats[seat];
  const b = s.ball;
  const p = s.p[t.on];
  const dir = sport.push(s, seat, pad);
  const [dx, dy] = dir;

  if (b.has === t.on) {
    const point: Point | undefined = pad.pointing && gap(pad, p) > 60 ? [pad.x, pad.y] : undefined;
    if (s.rise === 0) t.to = sport.pickMate(s, dir, point, t.to);
    if (pad.alt) return pass(s, t.to, pad);
    const pick = pad.swap ? (pad.pick ?? -1) : -1;
    if (pick >= 0 && pick < s.p.length && pick !== t.on && sport.sideOf(pick) === t.side)
      return pass(s, pick, pad);

    if (s.rise > 0) {
      s.rise++;
      // Rising for the shot counts as standing still.
      s.still = Math.min(STEADY, s.still + 1);
      s.win = widen(s.base, steadiness(s));
      sport.move(p, 0, 0, 0, 0.3);
      face(p, sport.court.goal(t.side));
      if (pad.pressed || s.rise >= MOST) return shoot(s, seat, random);
      if (!pad.held && !s.latch) {
        if (s.rise > TAP) return shoot(s, seat, random);
        s.latch = true;
      }
      return;
    }
    if (pad.pressed || (t.queued && b.age >= 2)) {
      if (toHoop(t.side, p) < CLOSE) return shoot(s, seat, random);
      s.base = baseOf(s);
      s.win = widen(s.base, steadiness(s));
      s.rise = 1;
      s.latch = !pad.held;
      s.rel = 2;
      p.dash = 0;
      t.queued = false;
      return;
    }
    dribble(s, t.side, dx, dy, random);
    const still = dx * dx + dy * dy < 0.01 && !sport.dashing(p);
    s.still = still ? Math.min(STEADY, s.still + 1) : 0;
    return;
  }

  if (b.flight === 'pass' && b.recv === t.on) {
    if (pad.pressed) t.queued = true;
    // Someone who was already steering the receiver keeps running.
    if (s.seats.length > 2 && sport.seatOf(s, b.by) >= 0) {
      if (!sport.dashing(p)) sport.move(p, dx, dy, RUN);
    } else sport.move(p, 0, 0, 0, 0.08);
    return;
  }

  const m = b.has >= 0 ? b : meet(s, p);
  const own = !!pad.alt && sport.askOrDash(s, seat, dir);
  // Switch to the runner the dashed ring marks.
  if ((pad.swap || (pad.alt && !own)) && sport.switchFor(s, seat, pad, b, true)) return;
  if (p.stun) return;
  if (s.seats.length > 2) {
    if (sport.dashing(p)) return;
    if (sport.attacking(s, t.side)) {
      if (pad.pressed) {
        if (b.has < 0 && b.by === t.on) t.queued = true;
        else {
          // Cut toward the hoop, or the way the controls push.
          const g = sport.court.goal(t.side);
          if (dx || dy) sport.dash(p, dx, dy);
          else sport.dash(p, g.x - p.x, g.y - p.y);
        }
      }
      sport.move(p, dx, dy, RUN);
      return;
    }
  }

  if (pad.pressed && s.air[t.on] === 0) {
    const c = b.has >= 0 ? s.p[b.has] : null;
    if (c && action(s, seat) === 'Steal') {
      reachIn(s, t.on, random);
      if (b.has === t.on || p.stun) return;
    } else {
      s.air[t.on] = JUMP;
      if (c) {
        const d = gap(p, c) || 1;
        if (d < 120) {
          p.vx = ((c.x - p.x) / d) * 150;
          p.vy = ((c.y - p.y) / d) * 150;
        }
      }
    }
  }
  if (s.air[t.on] > 0) return sport.move(p, dx, dy, RUN * 0.5, 0.05);
  if (b.has < 0 && (b.flight === '' || b.flight === 'board') && !dx && !dy && gap(p, m) < 220)
    return sport.toward(p, m.x, m.y, RUN * 0.85);
  sport.move(p, dx, dy, RUN);
}

export function step(s: State, inputs: readonly unknown[], random: Random) {
  if (s.over) return;
  const pads = sport.read(s, inputs);
  const b = s.ball;
  const phase = sport.clock.tick(s, inAir(s));
  if (phase === 'over') return;
  sport.count(s);
  for (let i = 0; i < s.air.length; i++) if (s.air[i] > 0) s.air[i]--;

  if (phase === 'pause' || phase === 'restart') {
    // The ball drops through the net and the other side brings it up.
    air.step(b);
    const next = 1 - b.side;
    const i = ledBy(s, next);
    s.p.forEach((p, j) => {
      if (j === i) sport.toward(p, at(next, HOOP + 50), MID);
      else if (sport.sideOf(j) !== next) sport.toward(p, p.x + way(next) * 200, p.y, RUN * 0.7);
      else sport.move(p, 0, 0, 0, 0.1);
    });
    sport.separate(s);
    sport.tidy(s);
    if (phase === 'restart') inbound(s, next, random);
    return;
  }
  if (phase === 'ready') return;

  if (b.has >= 0 || b.flight === 'pass') {
    s.poss++;
    if (--s.shot <= 0) {
      const next = 1 - b.side;
      inbound(s, next, random, 1);
      sport.clock.say(s, 'clock', next, 1.2);
      return;
    }
  }
  if (b.safe > 0) b.safe--;
  // A catch stays fresh while the shooter rises.
  if (s.rise === 0) b.age++;
  for (let k = 0; k < s.seats.length; k++) act(s, k, pads[k], random);
  for (let i = 0; i < s.p.length; i++)
    if (!s.p[i].stun && sport.seatOf(s, i) < 0) support(s, i, random);
  sport.separate(s);
  if (b.has >= 0) carry(s);
  else fly(s, random);
  sport.tidy(s);
}
