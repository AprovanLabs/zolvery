import {
  clampTo,
  drawLuck,
  fixedSquad,
  gapBetween as gap,
  type HoldClockState,
  holdClock,
  type InningsState,
  innings,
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
  type SportSide,
  type SportSpot,
  type SquadStart,
  type Strength,
  shotMeter,
  sportPlay,
  squadLeaders,
  yieldsSeat,
} from 'zolvery';

export const W = 720;
export const H = 740;
export const CX = W / 2;
export const RATE = 60;
export const SIZE = 19;
export const R = 10;
export const INNINGS = 3;
export const STRIKES = 2;
export const OUTS = 2;
/** Most runs one side scores in a half-inning. */
export const CAP = 5;
export const turns = innings({ count: INNINGS, outs: OUTS, extra: 2 });
const sudden = innings({ count: INNINGS, outs: OUTS, extra: 0 });
/** After this long, the inning under way is the last. */
export const LATE = 200 * RATE;
/** How long before a time limit its countdown shows. */
export const WARN = 45 * RATE;

export const HOME: SportSpot = { x: CX, y: 640 };
/** Half the diagonal of the diamond. */
export const D = 128;
/** Home, first, second, third, and home again. */
export const BASES: SportSpot[] = [
  HOME,
  { x: CX + D, y: HOME.y - D },
  { x: CX, y: HOME.y - 2 * D },
  { x: CX - D, y: HOME.y - D },
  HOME,
];
export const BASE_NAMES = ['Home', 'First', 'Second', 'Third', 'Home'];
const PATH = D * Math.SQRT2;
export const MOUND: SportSpot = { x: CX, y: HOME.y - 205 };
/** Where a swing meets the ball. */
export const PLATE: SportSpot = { x: CX, y: HOME.y - 12 };
/** Half the width of the strike zone. */
export const ZONE = 30;
/** The outfield wall is an arc around this point. */
export const WALL = { x: CX, y: HOME.y - 247, r: 343 };
/** How far to either side of home the foul poles stand. */
export const POLE = 332;
/** Side walls. */
export const SIDE = 12;

export const POSTS: SportSpot[] = [
  MOUND,
  { x: CX + 145, y: HOME.y - 205 },
  { x: CX - 145, y: HOME.y - 205 },
  { x: CX - 150, y: HOME.y - 420 },
  { x: CX + 150, y: HOME.y - 420 },
];
export const BOX: SportSpot = { x: CX - 58, y: HOME.y - 8 };
const DECK: SportSpot[] = [
  { x: 110, y: 640 },
  { x: 610, y: 640 },
  { x: 60, y: 560 },
  { x: 660, y: 560 },
];

export const RUN = 165;
/** Bases covered a second by a runner. */
export const PACE = 138 / PATH;
export const THROW = 600;
export const pitchClock = holdClock({ seconds: 5, rate: RATE });
/** Stillness that ends a play. */
export const settleClock = holdClock({ seconds: 1.2, rate: RATE });
/** How long a fielder may hold the ball while runners move before throwing. */
export const holdClockFor = holdClock({ seconds: 4, rate: RATE });
/** Steps after which any play ends. */
export const LONGEST = 12 * RATE;
/** Timing of a pitch. The zone narrows toward the edges of the plate. */
export const meter = shotMeter({
  rate: RATE,
  peak: 0.5,
  most: 50 / 60,
  tap: 10 / 60,
  range: [0, 1],
  window: [7 / 60, 3.5 / 60],
  fade: 10 / 60,
});
/** Timing of a swing. */
export const swingMeter = shotMeter({ rate: RATE, fade: 7 / 60 });
/** Steps of wind-up before every pitch leaves the hand. */
export const WIND = 14;
/** Steps either side of the plate in which a swing can touch the ball. */
export const REACH = 12;
export const DIVE = 0.18;
const DIVE_REST = 1.3;
const CATCH = 26;
const CATCH_DIVE = 40;
const HIGH = 60;
const ON_BASE = 40;
const TAG = 28;
/** Pick ids from here up name a base to throw to. */
export const PICK_BASE = 20;

const DRAG = 0.985;

/** One runner on the bases. */
export interface Leg {
  /** The runner. */
  i: number;
  /** How far round, from 0 at home to 4 at home again. */
  d: number;
  /** The base headed for. */
  to: number;
  /** The base left when the ball was hit. */
  from: number;
  /** 1 forced on, 2 forced back after a catch, 0 free. */
  f: number;
  /** The seat who batted for this runner. */
  by: Seat;
  /** 1 while the runner waits for a fly ball to drop, 2 when leading off before the pitch. */
  w: number;
}

export type Stage = 'set' | 'wind' | 'pitch' | 'live' | 'trot';

export interface State extends PlayState {
  inn: InningsState;
  /** How well fixed computer teammates play. */
  lvl?: Strength;
  st: Stage;
  /** Steps in this stage. */
  k: number;
  strikes: number;
  /** Fouls forgiven in this at-bat. */
  fouls: number;
  /** Runs in this half. */
  got: number;
  legs: Leg[];
  /** The runner at bat. */
  bat: number;
  /** Seats batting and pitching. */
  bs: Seat;
  ps: Seat;
  /** Turns each side has taken at bat and on the mound. */
  nb: number[];
  np: number[];
  /** Where the pitch is aimed, -1 to 1. */
  aim: number;
  /** Timing of the pitch and of the swing. */
  m: ShotMeterState;
  sw: ShotMeterState;
  /** Clocks to pitch, to throw, and until a still play ends. */
  pc: HoldClockState;
  hc: HoldClockState;
  calm: HoldClockState;
  /** Whether the pitch is a curve. */
  cv: number;
  /** Where the pitch crosses, -1 to 1. */
  at: number;
  /** Steps the pitch takes to reach the plate. */
  due: number;
  /** How hard the pitch is to hit, 0 to 1. */
  q: number;
  /** Whether the batter has swung (1) or bunted (2). */
  swung: number;
  /** The base a throw goes to. */
  tgt: number;
  /** The fielder covering each base, home first. */
  cov: number[];
  /** The fielder going after the ball. */
  ch: number;
  /** Whether the holder runs the ball in. */
  carry: number;
  /** The base a held direction pointed at when the ball was taken, ignored until let go. */
  held: number;
  /** Runs scored on this play. */
  runs: number;
  /** Outs made on this play. */
  made: number;
  /** What follows the pause: 0 same batter, 1 next batter, 2 next half. */
  after: number;
  /** Chance for the batting computer. */
  lk: [number, number, number];
}

export const sport = sportPlay<State>({
  court: { width: W, height: H, line: 0 },
  size: 5,
  rate: RATE,
  radius: SIZE,
  speed: RUN,
  grip: 0.3,
  ball: { r: R, ahead: 20 },
  pass: { speed: THROW },
  dash: { speed: 420, time: DIVE, rest: DIVE_REST },
  steal: false,
  switching: { auto: false },
  air: { gravity: 700, bounce: 0.3, keep: 0.7, jump: 0, walls: false, carry: 16 },
  attacking: (s) => s.inn?.side ?? -1,
  squad: {
    fill: false,
    about: {
      switch:
        'You can switch to any computer teammate in the field and take over the throw when one gets the ball.',
      fixed:
        'You still bat and pitch, but keep your fielder for each play while computer teammates throw and run bases on their own.',
    },
  },
  ready: 0.4,
  pause: 1.1,
  sudden: false,
});
const air = sport.arcs;
const face = sport.face;

export const batting = (s: State) => s.inn.side;
export const fielding = (s: State) => 1 - s.inn.side;
export const pitcher = (s: State) => fielding(s) * 5;
const seatsOf = (s: State, side: SportSide) =>
  s.seats.flatMap((t, k) => (t.side === side ? [k] : []));
/** Whether each seat runs one runner of its own. */
export const shared = (s: State) => s.seats.length > 2 || fixedSquad(s);
/** Whether a seat that matters steers runner `i`. */
const steered = (s: State, i: number) => {
  const k = sport.seatOf(s, i);
  return k >= 0 && !yieldsSeat(s, k);
};

/** A place `d` bases round the diamond. */
export function along(d: number): SportSpot {
  const n = clampTo(Math.floor(d), 0, 3);
  const u = d - n;
  const a = BASES[n];
  const b = BASES[n + 1];
  return { x: a.x + (b.x - a.x) * u, y: a.y + (b.y - a.y) * u };
}

/** Whether a place lies beyond the outfield wall. */
export const beyond = (p: SportSpot) =>
  p.x < SIDE || p.x > W - SIDE || (p.y < WALL.y && gap(p, WALL) > WALL.r);

/** Whether a place lies in fair ground. */
export const fair = (p: SportSpot) => p.y < HOME.y && Math.abs(p.x - CX) <= HOME.y - p.y;

/** The unit direction `turn` of the way from center field (-1 left line, 1 right line). */
export function heading(turn: number): Point {
  // A close fit to the sine and cosine of an eighth of a turn.
  const a = turn * 0.7854;
  const a2 = a * a;
  const x = a * (1 - a2 / 6 + (a2 * a2) / 120);
  const y = 1 - a2 / 2 + (a2 * a2) / 24;
  const n = Math.sqrt(x * x + y * y);
  return [x / n, -y / n];
}

/** How far the wall stands from home along (ux, uy). */
export function fence(ux: number, uy: number) {
  const ox = HOME.x - WALL.x;
  const oy = HOME.y - WALL.y;
  const b = ox * ux + oy * uy;
  return -b + Math.sqrt(b * b - (ox * ox + oy * oy - WALL.r * WALL.r));
}

/** Keeps a place inside the wall. True when it was outside. */
function inside(p: SportSpot, r: number) {
  let hit = false;
  if (p.x < SIDE + r) {
    p.x = SIDE + r;
    hit = true;
  } else if (p.x > W - SIDE - r) {
    p.x = W - SIDE - r;
    hit = true;
  }
  if (p.y < WALL.y) {
    const d = gap(p, WALL);
    const most = WALL.r - r;
    if (d > most) {
      p.x = WALL.x + ((p.x - WALL.x) / d) * most;
      p.y = WALL.y + ((p.y - WALL.y) / d) * most;
      hit = true;
    }
  }
  return hit;
}

function put(p: Runner, at: SportSpot, look: SportSpot = HOME) {
  p.x = at.x;
  p.y = at.y;
  p.vx = p.vy = 0;
  p.dash = p.cool = p.rest = 0;
  p.hit = 99;
  delete p.stun;
  delete p.out;
  face(p, look);
}

function stage(s: State, st: Stage) {
  s.st = st;
  s.k = 0;
}

const say = (s: State, call: string, side: SportSide, sec = 0.9) =>
  sport.clock.say(s, call, side, sec);

function stop(s: State, call: string, side: SportSide, then: number, sec = 1.1) {
  s.after = then;
  sport.clock.pause(s, call, side, sec);
}

// Setting up

/** The leg `seat` runs, or null. Alone on a side, a seat runs them all. */
export function legsOf(s: State, seat: Seat): Leg[] {
  const t = s.seats[seat];
  if (t.side !== batting(s)) return [];
  if (!shared(s)) return s.legs;
  return s.legs.filter((l) => l.i === t.on);
}

export const legOf = (s: State, i: number) => s.legs.find((l) => l.i === i);

/** Gives each seat on the batting side a runner. */
function assign(s: State, live: boolean) {
  const side = batting(s);
  const order = s.legs.slice().sort((a, b) => b.d - a.d);
  const batterOn = !live || s.legs.some((l) => l.i === s.bat);
  const give = (k: Seat, i: number) => sport.control(s, k, i);
  if (!shared(s)) {
    // Alone, the ring stays with the batter, then the lead runner.
    give(s.bs, batterOn ? s.bat : (order[0]?.i ?? s.bat));
    return;
  }
  const fixed = fixedSquad(s);
  const taken = new Set<number>();
  const waiting: Seat[] = [];
  const take1 = (k: Seat, i: number) => {
    give(k, i);
    taken.add(i);
  };
  const seats = seatsOf(s, side).sort(
    (a, b) => Number(yieldsSeat(s, a)) - Number(yieldsSeat(s, b)) || a - b,
  );
  if (batterOn) take1(s.bs, s.bat);
  else waiting.push(s.bs);
  for (const k of seats) {
    if (k === s.bs) continue;
    const own = order.find((l) => l.by === k && !taken.has(l.i));
    if (own) take1(k, own.i);
    else waiting.push(k);
  }
  for (const k of waiting) {
    const free = fixed ? undefined : order.find((l) => !taken.has(l.i));
    if (free) take1(k, free.i);
    else {
      const now = s.seats[k].on;
      const idle = (i: number) => !taken.has(i) && !legOf(s, i) && i !== s.bat;
      take1(k, idle(now) ? now : sport.members(side).find(idle)!);
    }
  }
}

function lineUp(s: State, random: Random) {
  const off = batting(s);
  const def = fielding(s);
  const fielders = sport.members(def);
  fielders.forEach((i, n) => {
    put(s.p[i], POSTS[n]);
  });
  const mates = seatsOf(s, def);
  const lead = mates.indexOf(s.ps);
  mates.forEach((k, n) => {
    const slot = (n - lead + mates.length) % mates.length;
    // Friends field in the outfield first, where most balls go.
    sport.control(s, k, fielders[[0, 3, 4][slot]]);
  });

  let deck = 0;
  for (const i of sport.members(off)) {
    const l = legOf(s, i);
    if (i === s.bat) put(s.p[i], BOX, MOUND);
    else if (l) {
      l.d = l.to = l.from = Math.round(l.d);
      l.f = l.w = 0;
      put(s.p[i], along(l.d), BASES[l.d + 1]);
    } else put(s.p[i], DECK[deck++ % 4], MOUND);
  }
  assign(s, false);
  for (const i of sport.members(off))
    if (i !== s.bat && !legOf(s, i) && sport.seatOf(s, i) < 0) s.p[i].out = true;

  for (const t of s.seats) {
    t.queued = false;
    t.cycle = t.lock = 0;
    t.to = -1;
    delete t.ask;
  }
  const b = s.ball;
  b.flight = '';
  sport.take(s, pitcher(s), random);
  face(s.p[b.has], HOME);
  sport.hold(s);
  s.lk = drawLuck(random);
  stage(s, 'set');
  s.m = meter.start();
  s.sw = swingMeter.start();
  pitchClock.reset(s.pc, def);
  s.aim = 0;
  s.cv = 0;
  s.swung = 0;
  s.ch = -1;
  s.tgt = -1;
  s.cov = [-1, -1, -1, -1];
  settleClock.reset(s.calm, off);
  s.carry = s.held = 0;
  s.runs = s.made = 0;
  s.after = 0;
}

/** The seat whose turn it is on `side`. Batting and pitching keep separate counts. */
function nextSeat(s: State, side: SportSide, count: number[]) {
  s.kit.turns[side] = count[side];
  const i = sport.nextUp(s, side);
  count[side] = s.kit.turns[side];
  return sport.seatOf(s, i);
}

function nextBatter(s: State) {
  const off = batting(s);
  s.bs = nextSeat(s, off, s.nb);
  s.ps = nextSeat(s, fielding(s), s.np);
  const free = sport.members(off).filter((i) => !legOf(s, i));
  s.bat = free.find((i) => i > s.bat && sport.sideOf(s.bat) === off) ?? free[0];
  s.strikes = s.fouls = 0;
}

function openHalf(s: State) {
  s.legs = [];
  s.got = 0;
  if (s.extra) {
    // Extra innings start with a runner on second.
    const off = batting(s);
    const seats = squadLeaders(s, off);
    s.legs.push({
      i: off * 5 + 4,
      d: 2,
      to: 2,
      from: 2,
      f: 0,
      by: seats[(s.nb[off] + seats.length - 1) % seats.length],
      w: 0,
    });
  }
  nextBatter(s);
}

export function start(count: number, random: Random, seats = 2, squad?: SquadStart): State {
  const base = sport.start({ goal: 0, sides: seats, first: 1, squad }, random);
  const s: State = {
    ...base,
    inn: turns.start({ count, first: 0 }),
    st: 'set',
    k: 0,
    strikes: 0,
    fouls: 0,
    got: 0,
    legs: [],
    bat: -1,
    bs: 0,
    ps: 1,
    nb: [0, 0],
    np: [0, 0],
    aim: 0,
    m: meter.start(),
    sw: swingMeter.start(),
    pc: pitchClock.start(1),
    hc: holdClockFor.start(1),
    calm: settleClock.start(0),
    cv: 0,
    at: 0,
    due: 0,
    q: 0,
    swung: 0,
    tgt: -1,
    cov: [-1, -1, -1, -1],
    ch: -1,
    carry: 0,
    held: 0,
    runs: 0,
    made: 0,
    after: 0,
    lk: [0, 0, 0],
  };
  if (squad && fixedSquad(s)) s.lvl = squad.strength;
  openHalf(s);
  lineUp(s, random);
  sport.clock.ready(s, 0.8);
  return s;
}

// Pitching

/** Half the green zone for a pitch aimed at `aim`. Edges are harder to hit. */
export const pitchWindow = (aim: number, curve: boolean) =>
  meter.window({ far: Math.abs(aim), scale: curve ? 0.9 : 1 });

/** Half the perfect window of a swing, in steps. */
export const sweet = (s: State) => roundTo(4.5 - s.q * 2.5, 1);
/** Steps either side in which a swing touches the ball. */
export const reach = (s: State) => REACH - s.q * 3.5;

function windUp(s: State, r: ShotRelease | null, random: Random) {
  const edge = Math.abs(s.aim);
  if (r?.perfect) {
    s.at = s.aim;
    s.q = 0.55 + edge * 0.45;
  } else {
    const off = r ? 1 - r.quality : 0.8;
    s.at = s.aim * (1 - off * 0.8) + (random.next() - 0.5) * 0.3;
    s.q = Math.max(0, (0.4 + edge * 0.3) * (1 - off));
  }
  s.at = roundTo(clampTo(s.at, -1, 1));
  s.q = roundTo(s.q);
  const base = s.cv ? 60 : 44;
  s.due = Math.round(base - s.q * 6 + (1 - s.q) * 6);
  meter.reset(s.m);
  stage(s, 'wind');
}

function release(s: State) {
  const b = s.ball;
  const x = PLATE.x + s.at * ZONE;
  const flight = s.cv ? 'curve' : 'pitch';
  sport.send(s, x, PLATE.y, 300, flight);
  b.x = MOUND.x + 14;
  b.y = MOUND.y + 20;
  // A curve starts toward the other side and breaks back across.
  const curve = s.cv ? (s.at >= 0 ? 1 : -1) * 34 : 0;
  sport.loft(s, x, PLATE.y, { time: s.due / RATE, from: 20, z: 20, curve, flight });
  stage(s, 'pitch');
}

function aimWith(s: State, pad: Pad) {
  if (pad.pointing) {
    // A mouse aims across the plate from anywhere on the field.
    const want = clampTo((pad.x - CX) / 160, -1, 1);
    s.aim = roundTo(s.aim + clampTo(want - s.aim, -0.08, 0.08));
  } else s.aim = roundTo(clampTo(s.aim + pad.x * 0.04, -1, 1));
}

function pitching(s: State, pad: Pad, random: Random) {
  const m = s.m;
  const late = pitchClock.tick(s.pc);
  if (m.rise > 0) {
    const r = meter.step(m, pad.alt ? { ...pad, pressed: true } : pad, m.win, pitcher(s));
    if (r) windUp(s, r, random);
    return;
  }
  aimWith(s, pad);
  if (pad.pressed || pad.alt) {
    s.cv = pad.pressed ? 0 : 1;
    meter.begin(m, pitchWindow(s.aim, !!s.cv), pad.pressed && pad.held);
    return;
  }
  if (late || s.pc.left <= 0) {
    s.cv = 0;
    windUp(s, null, random);
  }
}

// Batting

function out(s: State) {
  // The half ends once the pause after the play is over.
  if (turns.left(s.inn) > 1) turns.out(s.inn, s);
  else s.inn.outs++;
  s.made++;
}

const halfDone = (s: State) => turns.left(s.inn) === 0 || s.got >= CAP;

function strike(s: State, call = 'strike') {
  s.strikes++;
  const b = s.ball;
  b.flight = '';
  b.vx = b.vy = b.vz = b.due = b.span = 0;
  delete b.bend;
  if (s.strikes >= STRIKES) {
    out(s);
    stop(s, 'struck', fielding(s), halfDone(s) ? 2 : 1, 1.2);
  } else stop(s, call, fielding(s), 0, 0.7);
}

function swing(s: State, random: Random, bunt: boolean) {
  s.swung = bunt ? 2 : 1;
  s.p[s.bat].hit = 0;
  const e = s.k - s.due;
  // A bunt is easier to lay down.
  const lim = bunt ? REACH : reach(s);
  const good = bunt ? 6 : sweet(s);
  const r = swingMeter.judge(e, good, s.sw, s.bat);
  if (Math.abs(e) > lim) return;
  // 1 for perfect contact, falling to 0 at the edge of reach.
  const c = r.perfect ? 1 : clampTo(1 - (r.miss * RATE) / (lim - good), 0, 0.99);
  if (bunt) lay(s, e / lim, c, random);
  else hit(s, e / lim, c, random);
}

function offBat(s: State, random: Random) {
  const b = s.ball;
  b.x = PLATE.x + s.at * ZONE * 0.5;
  b.y = PLATE.y;
  b.z = 26;
  delete b.bend;
  b.due = b.span = 0;
  b.by = s.bat;
  b.side = batting(s);
  b.age = 0;
  b.has = -1;
  s.luck = drawLuck(random);
  s.lk = drawLuck(random);
}

function foul(s: State, turn: number) {
  const [ux, uy] = heading(turn < 0 ? -1.4 : 1.4);
  sport.loft(s, HOME.x + ux * 230, HOME.y + uy * 230, { time: 0.8, flight: 'foul' });
  if (s.strikes < STRIKES - 1) {
    s.strikes++;
    stop(s, 'foul', -1, 0, 0.9);
  } else if (s.fouls < 1 && s.swung !== 2) {
    s.fouls++;
    stop(s, 'foul', -1, 0, 0.9);
  } else {
    out(s);
    stop(s, 'struck', fielding(s), halfDone(s) ? 2 : 1, 1.2);
  }
}

/** Lays down a bunt. Runners go at once. */
function lay(s: State, e: number, c: number, random: Random) {
  const r = random.next();
  offBat(s, random);
  const turn = (e < 0 || (e === 0 && r < 0.5) ? -1 : 1) * (0.55 + r * 0.3);
  if (c < 0.35 && r < 0.5) return foul(s, turn);
  const [ux, uy] = heading(turn);
  if (c < 0.5) return launch(s, 'pop', ux, uy, 150 + r * 40, 1.3);
  launch(s, 'bunt', ux, uy, 150 + r * 60, 0);
}

/** Sends the ball off the bat. `e` runs from -1 (early) to 1 (late). */
export function hit(s: State, e: number, c: number, random: Random) {
  const r1 = random.next();
  const r2 = random.next();
  const r3 = random.next();
  offBat(s, random);
  // Early pulls left, late pushes right. Inside pitches pull a little.
  let turn = e * 1.15 + s.at * 0.2 + (r1 - 0.5) * 0.5;
  if (c >= 1) turn = clampTo(turn + (r1 - 0.5) * 0.9, -0.9, 0.9);
  if (Math.abs(turn) > 1.15) return foul(s, turn);
  turn = clampTo(turn, -0.92, 0.92);
  const [ux, uy] = heading(turn);
  // Flights are measured as a share of the way to the wall.
  const wall = fence(ux, uy);

  if (c >= 1) {
    const power = r2 - s.q * 0.1;
    if (power > 0.8) launch(s, 'fly', ux, uy, wall * (0.9 + r3 * 0.25), 1.5);
    else if (power > 0.1) launch(s, 'line', ux, uy, wall * (0.62 + r3 * 0.34), 0.65);
    else launch(s, 'ground', ux, uy, 760 + r3 * 120, 0);
  } else if (c > 0.4) {
    if (r2 > 0.9) launch(s, 'fly', ux, uy, wall * (0.62 + c * 0.22 + r3 * 0.1), 1.3);
    else if (r2 > 0.32) launch(s, 'line', ux, uy, wall * (0.56 + c * 0.1 + r3 * 0.16), 0.65);
    else launch(s, 'ground', ux, uy, 560 + c * 220, 0);
  } else if (r2 > 0.55) launch(s, 'pop', ux, uy, 270 + r3 * 130, 1.8);
  else launch(s, 'ground', ux, uy, 520 + c * 300, 0);
}

/** Puts a fair ball in play along (ux, uy). For a grounder `dist` is its speed. */
export function launch(
  s: State,
  kind: 'ground' | 'bunt' | 'line' | 'fly' | 'pop',
  ux: number,
  uy: number,
  dist: number,
  time: number,
) {
  const b = s.ball;
  b.by = s.bat;
  b.side = batting(s);
  b.age = 0;
  b.has = -1;
  delete b.bend;
  b.recv = -1;
  b.due = b.span = 0;
  if (kind === 'ground' || kind === 'bunt') {
    b.flight = kind;
    b.z = 0;
    b.vz = 0;
    b.vx = roundTo(ux * dist);
    b.vy = roundTo(uy * dist);
  } else {
    const flight = kind === 'line' ? 'line' : 'fly';
    sport.loft(s, HOME.x + ux * dist, HOME.y + uy * dist, { time, from: 26, flight });
  }
  stage(s, 'live');
  settleClock.reset(s.calm, batting(s));
  s.carry = s.held = 0;
  s.tgt = -1;

  const on = (n: number) => s.legs.some((l) => l.d === n);
  const forced = [true, true, on(1), on(1) && on(2)];
  const wait = kind === 'fly' || kind === 'pop';
  // With one out already, everyone runs on contact.
  const last = turns.left(s.inn) <= 1;
  for (const l of s.legs) {
    const lead = l.w === 2;
    l.from = l.d;
    l.f = forced[l.d] ? 1 : 0;
    l.w = wait && !last && !lead ? 1 : 0;
    l.to = l.w ? l.d : l.d + 1;
    // A runner leading off gets a head start, and has to get back on a catch.
    if (lead) l.d += 0.15;
  }
  s.legs.push({ i: s.bat, d: 0, to: 1, from: 0, f: 1, by: s.bs, w: 0 });
  assign(s, true);
  choose(s);
  cover(s);
}

// Fielding

/** Where a rolling ball will be after `t` seconds. */
function rolled(b: PlayBall, t: number): SportSpot {
  const n = t * RATE;
  const k = (1 - DRAG ** n) / (1 - DRAG) / RATE;
  const p = { x: b.x + b.vx * k, y: b.y + b.vy * k };
  inside(p, R);
  return p;
}

export const aloft = (s: State) => s.ball.flight === 'fly' || s.ball.flight === 'line';
export const loose = (s: State) => s.st === 'live' && s.ball.has < 0 && s.ball.flight !== 'pass';

/** Where fielder `p` can meet the ball, and in how many seconds. */
export function meet(s: State, p: SportSpot): { x: number; y: number; t: number } {
  const b = s.ball;
  if (aloft(s)) {
    const left = b.due / RATE;
    const spot = { x: b.lx, y: b.ly };
    inside(spot, SIZE);
    return { ...spot, t: Math.max(left, gap(p, spot) / RUN) };
  }
  if (b.vx * b.vx + b.vy * b.vy < 400) return { x: b.x, y: b.y, t: gap(p, b) / RUN };
  for (let t = 0.1; t < 2.5; t += 0.15) {
    const q = rolled(b, t);
    if (gap(p, q) - CATCH * 0.6 <= RUN * t) return { x: q.x, y: q.y, t };
  }
  const q = rolled(b, 2.5);
  return { x: q.x, y: q.y, t: Math.max(2.5, gap(p, q) / RUN) };
}

/** The mark to run to and switch toward. */
export const mark = (s: State): SportSpot => (loose(s) ? { x: s.ball.lx, y: s.ball.ly } : s.ball);
/** Where Switch looks: the fielder going after the ball, or else the landing mark. */
export function switchTo(s: State, seat: Seat | null): SportSpot {
  if (seat !== null && loose(s) && s.ch >= 0 && sport.free(s, seat).includes(s.ch))
    return s.p[s.ch];
  return mark(s);
}
/** Whether the batted ball is bound over the wall. */
export const gone = (s: State) => aloft(s) && beyond({ x: s.ball.lx, y: s.ball.ly });

/** Picks the fielder best placed to get the ball. */
function choose(s: State) {
  let best = -1;
  let top = Infinity;
  let spot: SportSpot = s.ball;
  for (const i of sport.members(fielding(s))) {
    const m = meet(s, s.p[i]);
    let t = m.t + gap(s.p[i], m) / 2000;
    // The pitcher lets most balls through to the fielders.
    if (i === pitcher(s) && s.ball.flight === 'ground') t += 0.3;
    if (i === s.ch) t -= 0.2;
    if (t < top) {
      top = t;
      best = i;
      spot = m;
    }
  }
  s.ch = best;
  if (!aloft(s)) {
    s.ball.lx = Math.round(spot.x);
    s.ball.ly = Math.round(spot.y);
  }
}

/** The teammate who chases when the best placed fielder is steered by someone. */
function helper(s: State) {
  if (s.ch < 0 || !steered(s, s.ch)) return s.ch;
  const mine = meet(s, s.p[s.ch]);
  let best = -1;
  let top = Infinity;
  for (const i of sport.members(fielding(s))) {
    if (steered(s, i)) continue;
    const t = meet(s, s.p[i]).t;
    if (t < top) {
      top = t;
      best = i;
    }
  }
  // Leave the ball to a player who is on it, until it has got away.
  const away = !aloft(s) && s.ball.age > 50 && gap(s.p[s.ch], s.ball) > 90;
  if (fixedSquad(s) && !away && mine.t <= top + 0.6) return -1;
  return away || top < mine.t + 0.15 ? best : -1;
}

/** Gives each base a fielder to cover it. */
function cover(s: State) {
  const b = s.ball;
  const busy = b.has >= 0 ? b.has : b.flight === 'pass' || b.fed ? b.by : s.ch;
  const back = loose(s) ? helper(s) : -1;
  const free = sport.members(fielding(s)).filter((i) => i !== busy && i !== back);
  const cov = [-1, -1, -1, -1];
  if (b.flight === 'pass' && s.tgt >= 0) {
    cov[s.tgt % 4] = b.recv;
    free.splice(free.indexOf(b.recv), 1);
  }
  // The bases runners head for come first.
  const need = [1, 2, 3, 0].sort((m, n) => want(s, n) - want(s, m) || m - n);
  for (const n of need) {
    if (cov[n] >= 0) continue;
    if (b.has >= 0 && gap(s.p[b.has], BASES[n]) < ON_BASE) {
      cov[n] = b.has;
      continue;
    }
    let pick = -1;
    let near = Infinity;
    for (const i of free) {
      const d = gap(s.p[i], BASES[n]) - (s.cov[n] === i ? 60 : 0);
      if (d < near) {
        near = d;
        pick = i;
      }
    }
    if (pick < 0) break;
    // Nobody sprints in from the outfield to a base no runner needs.
    if (want(s, n) < 3 && gap(s.p[pick], BASES[n]) > (want(s, n) ? 320 : 260)) continue;
    cov[n] = pick;
    free.splice(free.indexOf(pick), 1);
  }
  s.cov = cov;
}

function want(s: State, n: number) {
  let w = 0;
  for (const l of s.legs) {
    const goal = l.f === 1 ? l.from + 1 : l.f === 2 ? l.from : l.to;
    if (goal % 4 === n && l.d !== goal) w = Math.max(w, 3 + goal);
    else if ((Math.floor(l.d) + 1) % 4 === n) w = Math.max(w, 1 + l.d / 4);
  }
  return w;
}

const moving = (l: Leg) => l.d !== l.to;
/** The base a runner must reach, or is heading for. */
export const goalOf = (l: Leg) => (l.f === 1 ? l.from + 1 : l.f === 2 ? l.from : l.to);

/** Seconds for the holder to get the ball to base `n`. */
export function throwTime(s: State, n: number, from: SportSpot = s.ball) {
  const base = BASES[n];
  const d = gap(from, base);
  if (d < ON_BASE) return 0;
  const c = s.cov[n % 4];
  const late = c >= 0 && c !== s.ball.has ? Math.max(0, gap(s.p[c], base) - 30) / (RUN * 1.1) : 0;
  // Long throws from the outfield take their time.
  return Math.max(0.2, d / THROW + Math.max(0, d - 260) / 260, late);
}

/** The batter starts slower out of the box than runners already under way. */
const paceOf = (d: number) => (d < 1 ? PACE : PACE * 1.4);

/** Seconds a runner needs to reach base `n`. */
export function runTime(l: Leg, n: number) {
  const lo = Math.min(l.d, n);
  const hi = Math.max(l.d, n);
  const slow = Math.max(0, Math.min(hi, 1) - lo);
  return slow / paceOf(0) + (hi - lo - slow) / paceOf(1);
}

/** Seconds to spare on a play at the runner's base. Above 0 the ball wins. */
export function spare(s: State, l: Leg, from: SportSpot = s.ball) {
  const n = goalOf(l);
  return runTime(l, n) - throwTime(s, n, from);
}

/** The base that makes the best play, or -1 when no runner is moving. */
export function bestBase(s: State, from: SportSpot = s.ball) {
  let best = -1;
  let top = -Infinity;
  for (const l of s.legs) {
    if (!moving(l) && !l.f) continue;
    const n = goalOf(l);
    const m = spare(s, l, from);
    // Prefer a sure out, then the lead runner.
    const v = (m > 0.05 ? 10 : m * 4) + n + (l.f ? 0.5 : 0) + (n === 4 ? 3 : 0);
    if (v > top) {
      top = v;
      best = n;
    }
  }
  return best;
}

/** Where a throw goes by default. */
function usual(s: State) {
  const n = bestBase(s);
  if (n >= 0) return n;
  const lead = Math.max(0, ...s.legs.map((l) => l.d));
  return clampTo(Math.floor(lead) + 1, 1, 4);
}

/** Directions match the diamond: right is first, up second, left third, down home. */
const DIRS: Point[] = [
  [0, 0],
  [1, 0],
  [0, -1],
  [-1, 0],
  [0, 1],
];

/** The base a push points at, or 0. */
function pushed(pad: Pad) {
  const m = Math.sqrt(pad.x * pad.x + pad.y * pad.y);
  if (pad.pointing || m < 0.5) return 0;
  let best = 0;
  let top = -2;
  for (let n = 1; n <= 4; n++) {
    const v = (DIRS[n][0] * pad.x + DIRS[n][1] * pad.y) / m;
    if (v > top) {
      top = v;
      best = n;
    }
  }
  return best;
}

/** The base the controls point at. */
function aimed(s: State, pad: Pad, was: number) {
  if (pad.pointing) {
    let best = was;
    let near = 100;
    for (let n = 1; n <= 4; n++) {
      const d = gap(pad, BASES[n]);
      if (d < near) {
        near = d;
        best = n;
      }
    }
    return best;
  }
  const n = pushed(pad);
  // A direction still held from the chase chooses nothing.
  if (s.held && n === s.held) return was;
  s.held = 0;
  return n || was;
}

function take(s: State, i: number, random: Random, pads: Pad[]) {
  const caught = aloft(s);
  const dove = s.p[i].dash > 0;
  // Once a teammate has the ball, the kit hands a player the throw.
  sport.take(s, i, random);
  const k = sport.seatOf(s, i);
  const pad = pads[k];
  if (pad?.pointing) s.seats[k].stale = [pad.x, pad.y];
  s.held = pad ? pushed(pad) : 0;
  s.carry = 0;
  s.ch = -1;
  holdClockFor.reset(s.hc, fielding(s));
  face(s.p[i], BASES[2].y < s.p[i].y ? BASES[2] : HOME);
  sport.hold(s);
  if (caught) {
    s.legs = s.legs.filter((l) => l.i !== s.bat);
    s.p[s.bat].out = true;
    out(s);
    for (const l of s.legs) {
      l.w = 0;
      if (l.d > l.from + 0.02) {
        l.f = 2;
        l.to = l.from;
      } else {
        l.f = 0;
        l.d = l.to = l.from;
      }
    }
    const call = dove ? 'dive' : 'caught';
    // Runners may still tag up on a deep fly, so play goes on when one could.
    const tags = gap(s.p[i], HOME) > 360 && s.legs.some((l) => l.d >= 2);
    if (halfDone(s) || (!s.legs.some(moving) && !tags)) return finish(s, call);
    say(s, call, fielding(s));
    assign(s, true);
  }
  cover(s);
  s.tgt = usual(s);
}

function throwTo(s: State, n: number) {
  const b = s.ball;
  const i = b.has;
  const base = BASES[n];
  const p = s.p[i];
  s.tgt = n;
  s.carry = 0;
  if (gap(p, base) < 70) {
    s.carry = 1;
    return;
  }
  cover(s);
  let to = s.cov[n % 4];
  if (to < 0 || to === i) to = sport.nearest(s, fielding(s), base, (j) => j !== i);
  if (to < 0) return;
  s.cov[n % 4] = to;
  const time = Math.max(0.2, throwTime(s, n, p));
  sport.lob(s, to, { at: base, time, from: 30, z: 30 });
}

function fly(s: State, random: Random, pads: Pad[]) {
  const b = s.ball;
  if (b.flight === 'pass') {
    const q = s.p[b.recv];
    const base = BASES[s.tgt];
    if (b.due > 0) {
      b.due--;
      air.step(b);
    }
    if (b.z < 26) {
      b.z = 26;
      b.vz = 0;
    }
    if (b.due <= 0) {
      // Wait on the base for a receiver still arriving.
      const d = gap(b, q) || 1;
      if (d < 45 || b.age > b.span + 60) return take(s, b.recv, random, pads);
      const v = Math.min(d, 500 / RATE);
      b.x = roundTo(b.x + ((q.x - b.x) / d) * v);
      b.y = roundTo(b.y + ((q.y - b.y) / d) * v);
      b.vx = b.vy = 0;
    } else if (gap(b, q) < 20 && gap(q, base) < 30) return take(s, b.recv, random, pads);
    return;
  }

  if (aloft(s)) {
    const down = air.step(b);
    if (b.due > 0) b.due--;
    if (beyond(b) && gone(s)) return homer(s);
    if (down || b.age > b.span + 2) {
      b.due = b.span = 0;
      if (b.flight !== 'line') {
        b.vx *= 0.6;
        b.vy *= 0.6;
      }
      b.flight = '';
      inside(b, R);
      for (const l of s.legs)
        if (l.w) {
          l.w = 0;
          l.to = Math.max(l.to, l.from + 1);
        }
      choose(s);
      cover(s);
    }
  } else {
    if (b.z > 0 || b.vz > 0) air.step(b);
    else {
      b.x += b.vx / RATE;
      b.y += b.vy / RATE;
      b.vx *= DRAG;
      b.vy *= DRAG;
      if (b.vx * b.vx + b.vy * b.vy < 100) b.vx = b.vy = 0;
    }
    const was = { x: b.x, y: b.y };
    if (inside(b, R)) {
      const nx = b.x - was.x;
      const ny = b.y - was.y;
      const n = Math.sqrt(nx * nx + ny * ny) || 1;
      const dot = (b.vx * nx + b.vy * ny) / n;
      if (dot < 0) {
        b.vx = (b.vx - (2 * dot * nx) / n) * 0.45;
        b.vy = (b.vy - (2 * dot * ny) / n) * 0.45;
      }
      b.flight = '';
    }
    if (b.age > 70) b.flight = '';
    b.x = roundTo(b.x);
    b.y = roundTo(b.y);
    b.vx = roundTo(b.vx, 1);
    b.vy = roundTo(b.vy, 1);
    if (s.k % 15 === 0) {
      choose(s);
      cover(s);
    }
  }

  // Nobody catches a ball bound over the wall.
  if (gone(s)) return;
  let best = -1;
  let top = Infinity;
  for (const i of sport.members(fielding(s))) {
    const p = s.p[i];
    if (p.cool > 0 || p.stun) continue;
    const dive = p.dash > 0;
    if (b.z > (dive ? HIGH + 15 : HIGH)) continue;
    // A line drive carries over the infield.
    if (b.flight === 'line' && b.age < b.span * 0.85) continue;
    // Nobody fields a ball straight off the bat.
    if (s.k < 8) continue;
    let r = dive ? CATCH_DIVE : CATCH;
    if (b.flight === 'line') r *= 0.75;
    if (sport.seatOf(s, i) < 0) r *= 0.85;
    else if (s.seats.length > 2) r *= 0.85;
    if (i === pitcher(s) && b.flight === 'ground') r *= 0.5;
    else if (b.flight === 'ground' && !dive && b.vx * b.vx + b.vy * b.vy > 160000) r *= 0.75;
    const d = gap(p, b);
    if (d < r && d < top) {
      top = d;
      best = i;
    }
  }
  if (best >= 0) take(s, best, random, pads);
}

function homer(s: State) {
  const b = s.ball;
  b.flight = 'homer';
  for (const l of s.legs) {
    l.f = l.w = 0;
    l.to = 4;
  }
  stage(s, 'trot');
  say(s, 'homer', batting(s), 1.6);
}

function score(s: State, l: Leg) {
  s.legs = s.legs.filter((o) => o !== l);
  s.p[l.i].out = true;
  if (s.st === 'trot') s.scores[batting(s)]++;
  else sport.award(s, batting(s), 1, 'run');
  s.got++;
  s.runs++;
}

function retire(s: State, l: Leg, call: string) {
  s.legs = s.legs.filter((o) => o !== l);
  s.p[l.i].out = true;
  out(s);
  // Putting out a trailing runner frees those ahead.
  if (l.f === 1) for (const o of s.legs) if (o.f === 1 && o.from > l.from) o.f = 0;
  if (halfDone(s)) {
    // No run counts on a play that ends the half with a force or at first.
    if ((l.f === 1 || l.from === 0) && s.runs) {
      s.scores[batting(s)] -= s.runs;
      s.got -= s.runs;
      s.runs = 0;
    }
    return finish(s, call);
  }
  say(s, call, fielding(s));
  assign(s, true);
  cover(s);
  if (s.ball.has >= 0) {
    s.tgt = usual(s);
    s.carry = 0;
  }
}

/** Ends the play and names what happened. */
function finish(s: State, call = '') {
  const off = batting(s);
  const def = fielding(s);
  for (const l of s.legs) {
    l.d = l.to = l.from = clampTo(Math.round(l.d), 1, 3);
    l.f = l.w = 0;
  }
  // Two runners can't share a base.
  s.legs.sort((a, b) => b.d - a.d);
  for (let n = 1; n < s.legs.length; n++)
    if (s.legs[n].d >= s.legs[n - 1].d)
      s.legs[n].d = s.legs[n].to = Math.max(1, s.legs[n - 1].d - 1);
  if (turns.check(s.inn, s) === 'over') {
    stop(s, call === 'homer' ? 'homer' : 'walkoff', off, 2);
    return;
  }
  const then = halfDone(s) ? 2 : 1;
  if (call === 'homer') return stop(s, 'homer', off, then, 1.3);
  if (s.made >= 2) return stop(s, 'double2', def, then, 1.3);
  if (s.made && (then === 2 || !s.runs)) return stop(s, call || 'out', def, then);
  if (s.runs) return stop(s, 'run', off, then, 1.2);
  const l = legOf(s, s.bat);
  const name = l ? ['', 'single', 'double', 'triple'][l.d] : 'safe';
  stop(s, name, off, then);
}

// Running

/** Sends runners on to the next base, or one beyond the one they head for. */
function go(legs: Leg[]) {
  for (const l of legs) {
    if (l.f === 2) continue;
    l.w = 0;
    const next = Math.min(4, Math.floor(l.d + 1e-6) + 1);
    l.to = l.to > l.d ? Math.min(4, next + 1) : next;
  }
}

/** Sends runners back to the base behind them. */
function back(legs: Leg[]) {
  for (const l of legs) {
    if (l.f || l.to <= l.d) continue;
    l.w = 0;
    l.to = Math.max(1, l.from, Math.floor(l.d));
  }
}

/** What a computer would do with these runners: 'main' to go on, 'alt' to turn back. */
export function advise(s: State, legs: Leg[], sharp: boolean, safe: number) {
  if (!legs.length || aloft(s)) return undefined;
  const b = s.ball;
  const chaser = s.ch >= 0 ? meet(s, s.p[s.ch]) : null;
  const thrown = b.flight === 'pass' && s.tgt >= 0;
  const from = b.has >= 0 ? s.p[b.has] : thrown ? BASES[s.tgt] : (chaser ?? b);
  const delay =
    b.has >= 0
      ? Math.max(0, 0.25 - b.age / RATE)
      : thrown
        ? b.due / RATE + 0.25
        : (chaser ? chaser.t * 0.9 : 0.4) + 0.25;
  const room = (l: Leg, n: number) => delay + throwTime(s, n, from) - runTime(l, n);
  // Turn back from a lost race.
  for (const l of legs)
    if (!l.f && l.to > l.d && l.to > l.from + 1 && sharp && room(l, l.to) < -0.2) {
      const prev = Math.floor(l.d);
      if (prev >= 1 && room(l, prev) > room(l, l.to) + 0.2) return 'alt';
    }
  // Take another base when every runner can make it.
  const want = sharp ? safe : safe - 0.35;
  let any = false;
  for (const l of legs) {
    if (l.f === 2 || l.to < l.d) return undefined;
    const n = Math.floor(l.d) + 1;
    const next = l.to > l.d ? l.to + 1 : n;
    if (next > 4) continue;
    if (l.to > l.d && (l.to > n || l.to - l.d > 0.4)) return undefined;
    if (room(l, next) < want) return undefined;
    any = true;
  }
  return any ? 'main' : undefined;
}

/** How fixed computer teammates play: [share of speed, steps before throwing, sharpness]. */
const MATES: Record<Strength, [number, number, number]> = {
  easy: [0.8, 30, 0.5],
  medium: [0.86, 22, 0.75],
  hard: [0.92, 18, 0.92],
};
const mates = (s: State) => MATES[s.lvl ?? 'medium'];

const ROOM = 0.22;

function run(s: State, boost = 1) {
  const order = s.legs.slice().sort((a, b) => b.d - a.d);
  const live = s.st === 'live';
  for (let n = 0; n < order.length; n++) {
    const l = order[n];
    const stepBy = (paceOf(l.d) * boost) / RATE;
    const ahead = live ? order[n - 1] : undefined;
    if (l.to > l.d) {
      let d = Math.min(l.to, l.d + stepBy);
      if (ahead) {
        const stopAt = ahead.to;
        // A runner coming up behind sends the one ahead on.
        if (l.to >= stopAt && ahead.f !== 2 && ahead.d - d < 0.6)
          ahead.to = Math.min(4, Math.max(stopAt + 1, l.to + 1));
        if (ahead.d - d < ROOM) {
          d = Math.max(l.d, Math.min(d, ahead.d - ROOM));
          if (ahead.f === 2 && !l.f) l.to = Math.max(1, Math.floor(l.d));
        }
      }
      l.d = d;
    } else if (l.to < l.d) {
      const behind = order[n + 1];
      let d = Math.max(l.to, l.d - stepBy);
      if (behind && l.f !== 2 && behind.to >= l.to) {
        // No room behind: turn and go on.
        l.to = Math.min(4, Math.ceil(l.d));
        continue;
      }
      if (behind && d - behind.d < ROOM) d = Math.min(l.d, Math.max(d, behind.d + ROOM));
      l.d = d;
    }
    if (Math.abs(l.d - l.to) < 1e-4) l.d = l.to;
    else l.d = roundTo(l.d, 4);
    if (l.f === 1 && l.d >= l.from + 1) l.f = 0;
    if (l.f === 2 && l.d <= l.from) l.f = 0;
    place(s, l);
  }
  for (const l of order) {
    if (l.d < 4) continue;
    // A run waits while a forced runner or the batter may still make the last out.
    if (s.st === 'live' && turns.left(s.inn) === 1 && s.legs.some((o) => o !== l && o.f === 1))
      continue;
    score(s, l);
    if (s.st === 'trot') continue;
    if (turns.check(s.inn, s) === 'over' || s.got >= CAP) return finish(s);
    assign(s, true);
  }
}

function place(s: State, l: Leg) {
  const p = s.p[l.i];
  const at = along(l.d);
  p.vx = roundTo((at.x - p.x) * RATE, 0);
  p.vy = roundTo((at.y - p.y) * RATE, 0);
  p.x = roundTo(at.x, 1);
  p.y = roundTo(at.y, 1);
  if (moving(l)) face(p, BASES[clampTo(l.to > l.d ? Math.ceil(l.d) : Math.floor(l.d), 0, 4)]);
}

/** Outs made by the fielder holding the ball. */
function judge(s: State) {
  const b = s.ball;
  if (b.has < 0) return;
  const p = s.p[b.has];
  for (const l of s.legs.slice().sort((m, n) => n.d - m.d)) {
    if (s.phase !== 'play' || s.over) return;
    const n = goalOf(l);
    const there = gap(p, BASES[n]) < ON_BASE;
    if (l.f && there && l.d !== n) {
      retire(s, l, 'out');
      continue;
    }
    if (!moving(l) && Number.isInteger(l.d)) continue;
    const d = gap(p, s.p[l.i]);
    if (d < TAG || (there && Math.abs(l.d - n) < 0.15)) retire(s, l, 'tag');
  }
}

// Each step of a live ball

function dive(s: State, i: number, dx: number, dy: number) {
  const p = s.p[i];
  const m = meet(s, p);
  const to = aloft(s) ? m : gap(p, s.ball) < 130 ? s.ball : m;
  const near = gap(p, to) < 150;
  const still = Math.abs(dx) + Math.abs(dy) < 0.3;
  if ((near || still) && loose(s)) sport.dash(p, to.x - p.x, to.y - p.y);
  else sport.dash(p, dx, dy);
  if (p.dash) face(p, { x: p.x + p.vx, y: p.y + p.vy });
}

function runDash(p: Runner) {
  if (!p.dash) return false;
  sport.dashing(p);
  if (!p.dash) {
    p.vx *= 0.3;
    p.vy *= 0.3;
  }
  return true;
}

const tired = (p: Runner) => (p.rest > (DIVE_REST - 0.6) * RATE ? 0.5 : 1);

/** Where a fielder without the ball should stand. */
export function post(s: State, i: number): SportSpot {
  const b = s.ball;
  if (b.flight === 'pass' && b.recv === i) return BASES[s.tgt];
  const n = s.cov.indexOf(i);
  if (n >= 0) return BASES[n];
  if (b.flight === 'pass' && b.by === i) return s.p[i];
  return POSTS[i % 5];
}

/** Where the holder should carry the ball. */
export function carryTo(s: State): SportSpot {
  const p = s.p[s.ball.has];
  let near: Leg | null = null;
  for (const l of s.legs)
    if (
      moving(l) &&
      !l.f &&
      gap(p, s.p[l.i]) < 110 &&
      (!near || gap(p, s.p[l.i]) < gap(p, s.p[near.i]))
    )
      near = l;
  return near ? s.p[near.i] : BASES[s.tgt < 0 ? 2 : s.tgt];
}

function act(s: State, k: Seat, pad: Pad) {
  const t = s.seats[k];
  const p = s.p[t.on];
  const b = s.ball;
  if (t.side === batting(s)) {
    const legs = legsOf(s, k);
    if (!legs.length) {
      if (pad.pressed || pad.alt) cheer(p);
      return;
    }
    if (pad.pressed) go(legs);
    else if (pad.alt) back(legs);
    return;
  }
  if (b.has === t.on) {
    if (!s.carry) {
      if (pad.pointing && t.stale && gap(pad, { x: t.stale[0], y: t.stale[1] }) < 30) {
        // A resting mouse leaves the choice alone.
      } else {
        t.stale = null;
        s.tgt = aimed(s, pad, s.tgt);
      }
    }
    const pick = pad.swap ? (pad.pick ?? -1) - PICK_BASE : -1;
    if (pick >= 0 && pick <= 4) return throwTo(s, pick || 4);
    if (pad.pressed || (t.queued && b.age > 3)) {
      t.queued = false;
      return throwTo(s, s.tgt);
    }
    if (pad.alt) s.carry = s.carry ? 0 : 1;
    if (s.carry) {
      const to = carryTo(s);
      sport.toward(p, to.x, to.y, RUN);
    } else sport.move(p, 0, 0, 0, 0.25);
    return;
  }
  if (b.flight === 'pass' && b.recv === t.on) {
    if (pad.pressed) t.queued = true;
    const base = BASES[s.tgt];
    return sport.toward(p, base.x, base.y, RUN * 1.25);
  }
  const [dx, dy] = sport.push(s, k, pad);
  if (pad.swap || pad.alt) {
    if (sport.switchFor(s, k, pad, switchTo(s, k), true)) {
      cover(s);
      return;
    }
    // With nobody to switch to, the second button dashes.
    if (sport.crowded(s, t.side) || (pad.alt && !sport.free(s, k).length)) sport.dash(p, dx, dy);
  }
  if (pad.pressed) dive(s, t.on, dx, dy);
  if (runDash(p)) return;
  const idle = !dx && !dy;
  if (idle && loose(s)) {
    const m = meet(s, p);
    if (gap(p, m) < 160) return sport.toward(p, m.x, m.y, RUN * 0.85 * tired(p));
  }
  if (idle && !loose(s)) {
    const to = post(s, t.on);
    if (s.cov.includes(t.on)) return sport.toward(p, to.x, to.y, RUN * 0.9);
  }
  sport.move(p, dx, dy, RUN * tired(p));
}

function cheer(p: Runner) {
  if (p.hit > 30) p.hit = 0;
}

function help(s: State, i: number, chaser: number) {
  const p = s.p[i];
  const b = s.ball;
  if (runDash(p)) return;
  const [pace, wait, sharp] = mates(s);
  const v = RUN * (s.lvl ? pace : 0.82) * tired(p);
  if (b.has === i) {
    // With fixed teammates, whoever has the ball throws it.
    if (s.carry) {
      const to = carryTo(s);
      return sport.toward(p, to.x, to.y, RUN);
    }
    sport.move(p, 0, 0, 0, 0.25);
    if (b.age > wait * (b.fed ? 0.6 : 1) && b.age % 6 === 0) {
      const n = bestBase(s);
      if (n < 0) return;
      const l = s.legs.find((o) => goalOf(o) === n && (moving(o) || o.f));
      if (l && n < 4 && spare(s, l) < -0.5 && s.luck[1] < sharp) return;
      throwTo(s, n);
    }
    return;
  }
  if (i === chaser && loose(s)) {
    if (s.k < (b.flight === 'bunt' ? 26 : aloft(s) ? 18 : 10)) return sport.move(p, 0, 0, 0);
    const m = meet(s, p);
    const d = gap(p, m);
    if (aloft(s) && b.due < 10 && d > 35 && d < 85 && s.luck[2] < 0.2) dive(s, i, 0, 0);
    else if (!aloft(s) && gap(p, b) < 80 && gap(p, b) > 50 && d > 30 && s.luck[2] < 0.3)
      dive(s, i, 0, 0);
    return sport.toward(p, m.x, m.y, v);
  }
  const to = post(s, i);
  sport.toward(p, to.x, to.y, b.recv === i ? RUN * 1.25 : RUN * 1.05);
}

function live(s: State, pads: Pad[], random: Random) {
  const b = s.ball;
  b.age++;
  // Presses in the first moments were meant for the swing.
  for (let k = 0; k < s.seats.length; k++) {
    const pad = pads[k];
    if (k === s.bs && s.k < 15) continue;
    act(s, k, pad);
  }
  const chaser = loose(s) ? helper(s) : -1;
  for (const i of sport.members(fielding(s))) {
    if (sport.seatOf(s, i) < 0) help(s, i, chaser);
    inside(s.p[i], SIZE * 0.6);
  }
  // Runners nobody steers decide for themselves.
  if (s.k >= 20 && s.k % 6 === 0 && shared(s)) {
    const sharp = s.lk[1] < mates(s)[2];
    for (const l of s.legs) {
      if (sport.seatOf(s, l.i) >= 0) continue;
      const a = advise(s, [l], sharp, 0.3);
      if (a === 'main') go([l]);
      else if (a === 'alt') back([l]);
    }
  }
  run(s);
  if (s.phase !== 'play' || s.over) return;
  if (b.has >= 0) {
    sport.hold(s);
    judge(s);
    if (s.phase !== 'play' || s.over) return;
  } else {
    fly(s, random, pads);
    if (s.phase !== 'play' || s.over || s.st !== 'live') return;
    if (b.has >= 0) judge(s);
    if (s.phase !== 'play' || s.over) return;
  }
  if (!s.legs.length) return finish(s);
  const still = !s.legs.some(moving) && !s.legs.some((l) => l.w);
  if (b.has >= 0 && still) {
    if (settleClock.tick(s.calm)) return finish(s);
  } else if (s.calm.used) settleClock.reset(s.calm);
  if (b.has >= 0 && !still && (holdClockFor.tick(s.hc) || s.hc.left <= 0)) {
    const n = bestBase(s);
    if (n >= 0 && gap(s.p[b.has], BASES[n]) >= 70) throwTo(s, n);
    else s.carry = 1;
  }
  if (s.k > LONGEST) {
    for (const l of s.legs) {
      l.d = l.to = clampTo(
        l.f === 2 ? l.from : Math.max(1, Math.round(l.to > l.d ? Math.floor(l.d) : Math.ceil(l.d))),
        1,
        3,
      );
    }
    finish(s);
  }
}

function trot(s: State) {
  const b = s.ball;
  b.age++;
  if (b.z > 0) air.step(b);
  run(s, 2);
  if (!s.legs.length || s.got >= CAP) finish(s, 'homer');
}

function pitchFlies(s: State, pad: Pad, random: Random) {
  const b = s.ball;
  b.age++;
  if (s.k <= s.due) {
    air.step(b);
    b.due = s.due - s.k;
  } else {
    delete b.bend;
    b.x = roundTo(b.x + (b.vx / RATE) * 0.6);
    b.y = roundTo(b.y + (b.vy / RATE) * 0.6);
  }
  if ((pad.pressed || pad.alt) && !s.swung) {
    swing(s, random, !pad.pressed);
    if (s.st !== 'pitch' || s.phase !== 'play') return;
  }
  if (s.k > s.due + REACH) strike(s, s.swung ? 'miss' : 'strike');
}

/** The timer running now, as [steps left, steps in all, what it times]. */
export function timer(s: State): [number, number, string] | null {
  if (s.phase === 'pause' || s.over) return null;
  if (s.st === 'set') return [s.pc.left, pitchClock.full, 'Pitch clock'];
  if (s.st !== 'live') return null;
  const left = LONGEST - s.k;
  const most = holdClockFor.full;
  if (s.ball.has >= 0) {
    if (s.calm.used) return [s.calm.left, settleClock.full, 'Play ends'];
    if (s.legs.some(moving) && s.hc.left <= left) return [s.hc.left, most, 'Throw clock'];
  }
  return left <= most ? [Math.max(0, left), most, 'Play ends'] : null;
}

/** The time limit on the whole match, once it is near. */
export function limit(s: State): [number, number, string] | null {
  if (s.over) return null;
  const end = sport.maxSteps - 1 - s.t;
  if (end <= WARN) return [end, WARN, 'Game ends'];
  const left = LATE - s.t;
  // Nothing changes for a match already in its last extra inning.
  if (left > WARN || s.inn.n >= s.inn.of + 2) return null;
  return [Math.max(0, left), WARN, 'Last inning'];
}

export function step(s: State, inputs: readonly unknown[], random: Random) {
  if (s.over) return;
  const pads = sport.read(s, inputs);
  const phase = sport.clock.tick(s);
  if (phase === 'over') return;
  if (s.t >= LATE) s.inn.of = Math.min(s.inn.of, s.inn.n);
  sport.count(s);
  if (s.m.since < 99) s.m.since++;
  if (s.sw.since < 99) s.sw.since++;
  const b = s.ball;

  if (phase === 'pause') {
    if (b.has < 0 && (b.z > 0 || b.vz > 0) && b.flight) air.step(b);
    for (const p of s.p) if (!p.out && (p.vx || p.vy)) sport.move(p, 0, 0, 0, 0.2);
    for (const p of s.p) if (Math.abs(p.vx) + Math.abs(p.vy) < 2) p.vx = p.vy = 0;
    sport.tidy(s);
    return;
  }
  if (phase === 'restart') {
    // Keep a resting mouse from moving the aim.
    const stale = (k: Seat): Point | null => (pads[k].pointing ? [pads[k].x, pads[k].y] : null);
    if (s.after === 2) {
      const late = s.t >= LATE;
      const was = s.extra;
      if ((late ? sudden : turns).end(s.inn, s) === 'over') return;
      openHalf(s);
      lineUp(s, random);
      sport.clock.ready(s, 1.3);
      say(s, s.extra && !was ? 'extra' : 'half', batting(s), 1.3);
    } else {
      if (s.after === 1) nextBatter(s);
      lineUp(s, random);
      sport.clock.ready(s);
    }
    s.seats[s.ps].stale = stale(s.ps);
    return;
  }
  if (phase === 'ready') return;
  s.k++;

  if (s.st === 'set' || s.st === 'wind' || s.st === 'pitch') {
    for (let k = 0; k < s.seats.length; k++) {
      const t = s.seats[k];
      if (k === s.bs || t.side !== batting(s) || !(pads[k].pressed || pads[k].alt)) continue;
      const l = legOf(s, t.on);
      if (l) l.w = pads[k].pressed ? 2 : 0;
      else cheer(s.p[t.on]);
    }
  }
  if (s.st === 'set') {
    let pad = pads[s.ps];
    const t = s.seats[s.ps];
    if (pad.pointing && t.stale) {
      if (gap(pad, { x: t.stale[0], y: t.stale[1] }) < 20)
        pad = { ...pad, pointing: false, x: 0, y: 0 };
      else t.stale = null;
    } else t.stale = null;
    // Fielders sharing the side may loosen up near their posts.
    loosen(s, pads);
    pitching(s, pad, random);
  } else if (s.st === 'wind') {
    loosen(s, pads);
    if (s.k >= WIND) release(s);
  } else if (s.st === 'pitch') {
    loosen(s, pads);
    pitchFlies(s, pads[s.bs], random);
  } else if (s.st === 'live') live(s, pads, random);
  else trot(s);
  sport.tidy(s);
}

function loosen(s: State, pads: Pad[]) {
  if (!shared(s)) return;
  for (let k = 0; k < s.seats.length; k++) {
    const t = s.seats[k];
    if (k === s.ps || t.side !== fielding(s)) continue;
    const p = s.p[t.on];
    const [dx, dy] = sport.push(s, k, pads[k]);
    if (pads[k].pressed || pads[k].alt) cheer(p);
    sport.move(p, dx, dy, RUN * 0.7);
    const home = POSTS[t.on % 5];
    const d = gap(p, home);
    if (d > 90) {
      p.x = home.x + ((p.x - home.x) / d) * 90;
      p.y = home.y + ((p.y - home.y) / d) * 90;
    }
    if (!dx && !dy) face(p, HOME);
  }
}

/** Labels of the two buttons for `seat`. */
export function actions(s: State, seat: Seat): [string, string] {
  const t = s.seats[seat];
  const b = s.ball;
  const field = s.st === 'live' || s.st === 'trot';
  if (t.side === batting(s)) {
    const mine = legsOf(s, seat).length > 0;
    if (field) return mine || !shared(s) ? ['Run', 'Back'] : ['Cheer', 'Wave'];
    if (seat === s.bs) return ['Swing', 'Bunt'];
    return mine ? ['Lead off', 'Stay'] : ['Cheer', 'Wave'];
  }
  const other = sport.crowded(s, t.side) || !sport.free(s, seat).length ? 'Dash' : 'Switch';
  if (!field) return seat === s.ps ? ['Pitch', 'Curve'] : ['Cheer', 'Wave'];
  if (b.has === t.on || (b.flight === 'pass' && b.recv === t.on))
    return ['Throw', s.carry ? 'Stop' : 'Tag'];
  return ['Dive', other];
}
