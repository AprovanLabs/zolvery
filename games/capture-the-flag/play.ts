import {
  clampTo,
  drawLuck,
  gapBetween as gap,
  gapToLine,
  type Pad,
  type PadInput,
  type PlayBall,
  type PlayState,
  type Point,
  type Random,
  roundTo,
  type Seat,
  type SportBall,
  type SportSide,
  type SportSpot,
  type SquadStart,
  type Strength,
  sportPlay,
  yieldsSeat,
} from 'zolvery';
import { BACK, CLASSIC, CX, field, H, home, MAPS, MID, RING, SIZE, spotOn } from './field';

export const RATE = 60;
export const RUN = 260;
/** Share of full speed while carrying a flag. */
export const CARRY = 0.9;
export const DASH = 580;
/** Steps a dash lasts, and steps before the next. */
export const DASH_FOR = 13;
export const REST = 2 * RATE;
/** Steps a tagged runner stays frozen. */
export const FREEZE = 5 * RATE;
/** Steps a runner just freed can't be tagged. */
export const GRACE = RATE;
/** Steps a wrong-footed defender is off balance. */
export const SLIP = 32;
/** How near a touch must come to tag or free. */
export const TOUCH = SIZE * 2 + 6;
/** Extra reach of a lunge. */
const LUNGE = 14;
/** How near an intruder must be for a dash to become a lunge. */
export const LUNGE_AT = 145;
export const GRAB = 40;
export const TOSS = 560;
/** Furthest a flag can be tossed. */
export const RANGE = 300;
/** How near a defender must be to cut off a toss. */
export const CUT = 34;
export const ASK = 72;
/** Room a toss needs beside tall terrain. */
const TOSS_ROOM = 6;

export const GOAL = 3;
export const EXTRA = 45;
export const secondsFor = (goal: number) => (goal <= 2 ? 120 : goal <= GOAL ? 150 : 180);

/** What a computer-run runner means to do. */
export interface Mind {
  /** The job: see `brain.ts`. */
  j: number;
  /** The runner the job is about, or -1. */
  o: number;
  /** Where to head. */
  x: number;
  y: number;
  /** The next turn on the way there. */
  a: number;
  b: number;
  /** Share of full speed, in hundredths. */
  v: number;
  /** The lane chosen for a raid, counted from the top of the field. */
  l: number;
}

export interface State extends PlayState {
  /** The number the terrain is made from. */
  map: number;
  /** Steps each runner has left off balance. */
  slip: number[];
  /** 1 while a runner's dash is a lunge at an intruder. */
  lunge: number[];
  /** Steps each runner has spent on the other half, or below 0 on their own. */
  deep: number[];
  mind: Mind[];
  /** How well each side's computer runners play: 0 as usual, 1 easy, 2 medium, 3 hard. */
  level: number[];
  /** The runner the latest call is about. */
  who: number;
}

export const sport = sportPlay<State>({
  court: field,
  size: 3,
  rate: RATE,
  radius: SIZE,
  speed: RUN,
  grip: 0.27,
  carry: CARRY,
  ball: { r: 10, ahead: 0 },
  dash: { speed: DASH, time: DASH_FOR / RATE, rest: REST / RATE },
  steal: false,
  safe: { take: 0.2 },
  switching: { auto: false, claim: false },
  balls: [field.home(0), field.home(1)],
  freeze: FREEZE / RATE,
  squad: {
    about: {
      switch: 'You can switch to any computer teammate, and you take over whoever grabs the flag.',
      fixed: 'You keep one player all game. Call asks computer teammates for a toss or for backup.',
    },
    bot: (s: State, seat: Seat, strength: Strength) => mates?.(s, seat, strength) ?? null,
  },
  ready: 0.8,
  pause: 1.6,
  overtime: EXTRA,
  lineup: () => [
    [CX - 80, 70],
    [CX - 110, -110],
    [BACK.x, BACK.y - MID],
  ],
});
const { way, depth } = field;

let mates: ((s: State, seat: Seat, strength: Strength) => PadInput) | undefined;
/** Sets how computer teammates with seats of their own play. */
export const playedBy = (bot: NonNullable<typeof mates>) => {
  mates = bot;
};

export const SIDES = [0, 1];
export const LEVELS: Strength[] = ['easy', 'medium', 'hard'];
export const TEAM = [sport.members(0), sport.members(1)];
export const sideOf = sport.sideOf;
/** The terrain of this match. */
export const land = (s: State) => MAPS.of(s.map ?? CLASSIC);

/** `side`'s own flag. */
export const flagOf = (s: State, side: SportSide): PlayBall => (side ? s.kit.more![0] : s.ball);
/** The flag `side` is after. */
export const prize = (s: State, side: SportSide) => flagOf(s, 1 - side);
/** Whether a flag stands on its base. */
export const atBase = (f: SportBall) => f.has < 0 && !f.flight;
/** The runner carrying a flag or about to catch it, or -1. */
export const holder = (f: SportBall) => (f.has >= 0 ? f.has : f.flight ? f.recv : -1);
export const carries = (s: State, i: number) => !!sport.held(s, i);
export const active = (s: State, i: number) => !sport.frozen(s, i) && !s.p[i].out;

function say(s: State, call: string, side: SportSide, who: number, sec = 0.9) {
  sport.clock.say(s, call, side, sec);
  s.who = who;
}

function baseFlag(side: SportSide): PlayBall {
  const at = field.home(side);
  return { ...sport.newBall(at.x, at.y), side: 1 - side };
}

const blank = (p: SportSpot): Mind => ({ j: 0, o: -1, x: p.x, y: p.y, a: p.x, b: p.y, v: 0, l: 0 });

/** Moves side 0's runners to open ground and side 1's to match. */
function settle(s: State) {
  const m = land(s);
  for (const i of TEAM[0]) {
    const p = s.p[i];
    if (m.room(p.x, p.y) >= SIZE + 10) continue;
    const at = m.stand(p.x, p.y, SIZE + 10);
    const q = s.p[i + 3];
    p.x = Math.round(at.x);
    p.y = Math.round(at.y);
    q.x = field.width - p.x;
    q.y = H - p.y;
  }
}

function lineUp(s: State) {
  settle(s);
  for (const side of SIDES) flagOf(s, side).side = 1 - side;
  s.slip = s.p.map(() => 0);
  s.lunge = s.p.map(() => 0);
  s.deep = s.p.map(() => 0);
  s.mind = s.p.map(blank);
  s.who = -1;
  for (const t of s.seats) t.to = -1;
}

/** Starts a match. `map` is `classic`, a style of terrain, or anything else for a new field. */
export function start(
  goal: number,
  random: Random,
  seats = 2,
  squad?: SquadStart,
  map = 'classic',
): State {
  const s = sport.start({ goal, seconds: secondsFor(goal), sides: seats, squad }, random) as State;
  s.map = MAPS.draw(random, map);
  lineUp(s);
  // A side run only by computers plays at their strength throughout.
  s.level = SIDES.map((side) => {
    const of = s.seats.flatMap((t, k) => (t.side === side && k < seats ? [squad?.bots[k]] : []));
    const level = of.every((b) => b) ? of[0] : null;
    return level ? LEVELS.indexOf(level) + 1 : 0;
  });
  return s;
}

// Reading the field

/** Distance from `at` to the nearest opponent of `side` who could tag there. */
export function room(s: State, side: SportSide, at: SportSpot, most = 400) {
  let near = most;
  for (const j of TEAM[1 - side]) {
    if (!active(s, j)) continue;
    const d = gap(at, s.p[j]);
    if (d < near) near = d;
  }
  return near;
}

/** How near the nearest defender comes to a toss by `side` from a to b. */
export function lane(s: State, side: SportSide, a: SportSpot, b: SportSpot) {
  if (!land(s).sight(a, b, TOSS_ROOM)) return 0;
  let near = 400;
  for (const j of TEAM[1 - side]) {
    const q = s.p[j];
    if (!active(s, j) || !home(1 - side, q)) continue;
    const d = gapToLine(q, a, b);
    if (d < near) near = d;
  }
  return near;
}

/** How much room a toss from a to b has, in units to spare, counting defenders who run to cut it off. */
export function spare(s: State, side: SportSide, a: SportSpot, b: SportSpot) {
  if (!land(s).sight(a, b, TOSS_ROOM)) return -300;
  const len = gap(a, b) || 1;
  const v = TOSS;
  let least = 300;
  for (const j of TEAM[1 - side]) {
    const q = s.p[j];
    if (!active(s, j) || !home(1 - side, q)) continue;
    for (const u of [0.25, 0.5, 0.75, 0.95]) {
      const c = { x: a.x + (b.x - a.x) * u, y: a.y + (b.y - a.y) * u };
      if (home(side, c)) break;
      const time = Math.max(0, (len * u) / v - 0.2);
      const m = gap(q, c) - CUT - time * RUN * 0.6;
      if (m < least) least = m;
    }
    const m = gapToLine(q, a, b) - CUT;
    if (m < least) least = m;
  }
  return least;
}

/** Teammates runner `i` could toss to. */
export function receivers(s: State, i: number) {
  const m = land(s);
  const p = s.p[i];
  return TEAM[sideOf(i)].filter(
    (j) => j !== i && active(s, j) && gap(p, s.p[j]) <= RANGE && m.sight(p, s.p[j], TOSS_ROOM),
  );
}

/** How much a toss from `i` to `j` gains. */
export function tossWorth(s: State, i: number, j: number) {
  const side = sideOf(i);
  const p = s.p[i];
  const q = s.p[j];
  const gain = depth(side, p.x) - CX - Math.max(0, depth(side, q.x) - CX);
  const open = spare(s, side, p, q);
  return (
    gain * 0.8 +
    (home(side, q) ? 300 : Math.min(200, room(s, side, q)) * 0.8) +
    clampTo(open, -100, 100) * 1.5 -
    (open < 0 ? 300 : 0)
  );
}

/** The intruder a dash by runner `i` would lunge at, or -1. */
export function mark(s: State, i: number, dx = 0, dy = 0) {
  const side = sideOf(i);
  const p = s.p[i];
  if (!home(side, p)) return -1;
  let best = -1;
  let top = Infinity;
  const m = Math.sqrt(dx * dx + dy * dy);
  for (const j of TEAM[1 - side]) {
    const q = s.p[j];
    if (!active(s, j) || home(1 - side, q) || q.cool > 6) continue;
    const d = gap(p, q) || 1;
    if (d > LUNGE_AT || !land(s).clear(p.x, p.y, q.x, q.y, 4)) continue;
    // A dash steered well away from them is an ordinary dash.
    if (m > 0.3 && d > 70 && ((q.x - p.x) * dx + (q.y - p.y) * dy) / (d * m) < 0.2) continue;
    const v = d - (flagOf(s, side).has === j ? 40 : 0);
    if (v < top) {
      top = v;
      best = j;
    }
  }
  return best;
}

/** Where the runner Switch would take is looked for. */
export function focus(s: State, seat: Seat): SportSpot {
  const t = s.seats[seat];
  const side = t.side;
  const mine = flagOf(s, side);
  const theirs = prize(s, side);
  if (!atBase(mine)) return mine;
  if (!atBase(theirs)) return theirs;
  // The deepest intruder, else the way forward.
  let best: SportSpot | null = null;
  for (const j of TEAM[1 - side]) {
    const q = s.p[j];
    if (active(s, j) && home(side, q) && (!best || depth(side, q.x) < depth(side, best.x)))
      best = q;
  }
  return best ?? { x: field.at(side, CX + 100), y: MID };
}

/** Teammates `seat` could switch to. */
export function open(s: State, seat: Seat) {
  return yieldsSeat(s, seat) ? [] : sport.free(s, seat);
}

/** The runner a press of Switch takes, passing over frozen teammates. */
export function nextFor(s: State, seat: Seat) {
  const t = s.seats[seat];
  const free = open(s, seat);
  if (!free.length) return -1;
  const able = free.filter((i) => active(s, i));
  const among = able.length ? able : free;
  const n = sport.next(s, seat, focus(s, seat));
  if (among.includes(n)) return n;
  if (t.cycle > 0)
    for (let k = 1; k < 3; k++) {
      const i = t.side * 3 + ((t.on + k) % 3);
      if (among.includes(i)) return i;
    }
  return sport.nearest(s, t.side, focus(s, seat), (i) => among.includes(i));
}

/** Whether runner `i` is one `side`'s people could take over. */
const loose = (s: State, i: number) => {
  const side = sideOf(i);
  for (let k = 0; k < s.seats.length; k++)
    if (s.seats[k].side === side && open(s, k).includes(i)) return true;
  return false;
};

// Actions

function sendHome(s: State, owner: SportSide, random: Random) {
  Object.assign(flagOf(s, owner), baseFlag(owner));
  s.luck = drawLuck(random);
  for (const t of s.seats)
    if (t.side !== owner) {
      t.queued = false;
      t.to = -1;
      t.lock = 0;
      delete t.ask;
    }
}

function capture(s: State, side: SportSide, i: number, tossed: boolean) {
  const f = prize(s, side);
  s.who = i;
  sport.score(s, side, 1, tossed ? 'toss' : 'goal');
  f.has = i;
  f.flight = '';
  f.recv = -1;
  f.vx = f.vy = 0;
  for (const p of s.p) p.dash = 0;
}

function pickToss(s: State, i: number, dir: Point, point?: Point, was = -1) {
  return sport.pick(s, i, receivers(s, i), {
    push: dir,
    point,
    was,
    worth: (j) => tossWorth(s, i, j) + (s.seats[sport.seatOf(s, j)]?.ask ? 500 : 0),
  });
}

function grab(s: State, i: number, random: Random, pads: Pad[]) {
  const side = sideOf(i);
  const f = prize(s, side);
  const p = s.p[i];
  const { fx, fy, dash } = p;
  const fresh = atBase(f);
  const kept = s.seats.map((t) => [t.queued, t.lock, t.ask] as const);
  sport.take(s, i, random, f);
  // The other flag's chase goes on undisturbed.
  s.seats.forEach((t, k) => {
    if (t.side === side) return;
    const [queued, lock, ask] = kept[k];
    t.queued = queued;
    t.lock = lock;
    if (ask) t.ask = ask;
  });
  p.fx = fx;
  p.fy = fy;
  p.dash = dash;
  if (fresh) {
    p.fx = -way(side);
    p.fy = 0;
    p.dash = 0;
    p.vx *= 0.4;
    p.vy *= 0.4;
    f.safe = 0;
    p.rest = 0;
    say(s, 'grab', side, i);
  } else f.safe = 8;
  if (loose(s, i)) {
    sport.claim(s, i);
    const k = sport.seatOf(s, i);
    const pad = pads[k];
    if (k >= 0 && pad?.pointing) s.seats[k].stale = [pad.x, pad.y];
  }
  for (const t of s.seats) t.lock = 0;
  sport.hold(s, f);
  if (home(side, p)) return capture(s, side, i, !fresh);
  const k = sport.seatOf(s, i);
  if (k >= 0) s.seats[k].to = pickToss(s, i, [0, 0]);
}

/** Tosses the flag runner `i` carries to teammate `to`. */
export function toss(s: State, i: number, to: number, pad?: Pad) {
  const side = sideOf(i);
  const f = prize(s, side);
  if (f.has !== i || !receivers(s, i).includes(to)) return false;
  const p = s.p[i];
  const q = s.p[to];
  // Tall terrain leaves no room to lead the receiver.
  const ahead = sport.lead(p, q, TOSS, 0.6);
  const spot = land(s).sight(p, ahead, TOSS_ROOM) ? ahead : q;
  const cool = p.cool;
  p.dash = 0;
  sport.send(s, spot.x, spot.y, TOSS, 'pass', f);
  f.recv = to;
  p.cool = cool;
  const k = sport.seatOf(s, i);
  if (k >= 0) {
    s.seats[k].to = -1;
    s.seats[k].queued = false;
    if (open(s, k).includes(to)) sport.claim(s, to, k, pad);
  }
  return true;
}

function wrongFoot(s: State, i: number) {
  s.slip[i] = SLIP;
  s.lunge[i] = 0;
  s.p[i].dash = 0;
}

/** Starts a dash, or a lunge at a nearby intruder. */
export function burst(s: State, i: number, dx: number, dy: number) {
  const side = sideOf(i);
  const p = s.p[i];
  if (p.rest > 0 || s.slip[i] > 0 || !active(s, i)) return false;
  const j = mark(s, i, dx, dy);
  if (j >= 0) {
    const q = s.p[j];
    const time = (gap(p, q) / DASH) * 0.7;
    sport.dash(p, q.x + q.vx * time - p.x, q.y + q.vy * time - p.y);
    s.lunge[i] = 1;
    p.hit = 0;
    return true;
  }
  if (!dx && !dy) {
    dx = p.fx;
    dy = p.fy;
  }
  if (!sport.dash(p, dx, dy)) return false;
  s.lunge[i] = 0;
  // Dashing across a defender who is bearing down wrong-foots them.
  if (!home(side, p)) {
    const ux = p.vx / DASH;
    const uy = p.vy / DASH;
    for (const k of TEAM[1 - side]) {
      const q = s.p[k];
      const d = gap(p, q) || 1;
      if (!active(s, k) || d > 120 || !home(1 - side, q) || s.slip[k] > 0) continue;
      const v = Math.sqrt(q.vx * q.vx + q.vy * q.vy);
      if (v < 150) continue;
      const closing = (q.vx * (p.x - q.x) + q.vy * (p.y - q.y)) / (v * d);
      const along = (q.vx * ux + q.vy * uy) / v;
      if (closing > 0.6 && Math.abs(along) < 0.6) {
        wrongFoot(s, k);
        say(s, 'juke', side, i, 0.8);
      }
    }
  }
  return true;
}

function freeze(s: State, by: number, i: number, random: Random) {
  const side = sideOf(by);
  const had = flagOf(s, side).has === i;
  if (had) sendHome(s, side, random);
  sport.freeze(s, i);
  s.slip[i] = 0;
  s.lunge[i] = 0;
  s.lunge[by] = 0;
  const q = s.p[by];
  q.dash = 0;
  q.vx *= 0.3;
  q.vy *= 0.3;
  q.hit = 0;
  for (const t of s.seats)
    if (t.on === i) {
      t.lock = 0;
      t.queued = false;
    }
  if (had) {
    say(s, 'stop', side, by, 1.1);
  } else if (!s.call || s.call === 'tag' || s.call === 'free') say(s, 'tag', side, i, 0.7);
}

function release(s: State, i: number) {
  sport.thaw(s, i);
  s.p[i].cool = GRACE;
  s.deep[i] = 0;
}

/** Moves runner `i` one step under a push. */
export function run(s: State, i: number, dx: number, dy: number, pace = 1) {
  const p = s.p[i];
  if (p.dash > 0) {
    sport.dashing(p);
    if (p.dash === 0 && s.lunge[i]) {
      // A lunge that misses costs a moment.
      s.lunge[i] = 0;
      s.slip[i] = SLIP;
    }
    return;
  }
  let v = RUN * pace * (carries(s, i) ? CARRY : 1) * land(s).pace(p.x, p.y);
  if (s.slip[i] > 0) return sport.move(p, dx, dy, v * 0.35, 0.08);
  // Recovering from a dash is a touch slower.
  if (p.rest > REST - DASH_FOR - 15) v *= 0.85;
  sport.move(p, dx, dy, v);
}

/** The push from `p` toward (x, y). */
export function push(p: SportSpot, x: number, y: number, ease = 40): Point {
  const dx = x - p.x;
  const dy = y - p.y;
  const d = Math.sqrt(dx * dx + dy * dy);
  if (d < 3) return [0, 0];
  const k = (ease <= 0 ? 1 : Math.min(1, d / ease)) / d;
  return [dx * k, dy * k];
}

/** The push that takes runner `i` toward (x, y) around terrain. */
export function steer(s: State, i: number, x: number, y: number, ease = 40): Point {
  const p = s.p[i];
  const r = land(s).route(p, { x, y });
  return push(p, r.x, r.y, r.x === x && r.y === y ? ease : 0);
}

/** What the main button does for `seat`. */
export function action(s: State, seat: Seat) {
  const t = s.seats[seat];
  return !carries(s, t.on) && active(s, t.on) && mark(s, t.on) >= 0 ? 'Tag' : 'Dash';
}

/** What the second button does for `seat`. */
export function second(s: State, seat: Seat): 'Toss' | 'Call' | 'Switch' {
  const t = s.seats[seat];
  const f = prize(s, t.side);
  if (holder(f) === t.on) return 'Toss';
  const can = open(s, seat);
  if (f.has >= 0 && !can.includes(f.has)) return 'Call';
  return can.length > 0 ? 'Switch' : 'Call';
}

function act(s: State, seat: Seat, pad: Pad) {
  const t = s.seats[seat];
  const side = t.side;
  const p = s.p[t.on];
  const f = prize(s, side);
  let dir = sport.push(s, seat, pad);
  // A mouse leads around terrain.
  if (pad.pointing && (dir[0] || dir[1]) && active(s, t.on)) {
    const m = land(s);
    if (!m.clear(p.x, p.y, pad.x, pad.y)) {
      const to = m.stand(pad.x, pad.y, SIZE + 2);
      if (gap(p, to) > 12) dir = steer(s, t.on, to.x, to.y, 0);
    }
  }
  const [dx, dy] = dir;
  const pick = pad.swap ? (pad.pick ?? -1) : -1;

  if (f.has === t.on) {
    const point: Point | undefined = pad.pointing && gap(pad, p) > 60 ? [pad.x, pad.y] : undefined;
    if (pad.alt || t.to < 0 || (s.t + seat) % 4 === 0 || !active(s, t.to))
      t.to = pickToss(s, t.on, dir, point, t.to);
    if (pick >= 0) {
      if (toss(s, t.on, pick, pad)) return;
    } else if (pad.alt) {
      if (toss(s, t.on, t.to, pad)) return;
      // Nobody in range: wave a teammate over.
      t.ask = ASK * 2;
    }
    if (pad.pressed || (t.queued && f.age >= 2)) {
      t.queued = false;
      burst(s, t.on, dx, dy);
    }
    return run(s, t.on, dx, dy);
  }

  if (f.flight && f.recv === t.on) {
    if (pad.pressed) t.queued = true;
    // Someone just handed this runner lets them meet the toss.
    const from = sport.seatOf(s, f.by);
    if ((from < 0 || yieldsSeat(s, from)) && ((!dx && !dy) || pad.pointing))
      return run(s, t.on, 0, 0);
    return run(s, t.on, dx, dy);
  }

  const what = second(s, seat);
  if (pad.alt && what === 'Call' && active(s, t.on)) t.ask = f.has >= 0 ? ASK : ASK * 3;
  if (pad.swap || (pad.alt && what === 'Switch')) {
    const to = pick >= 0 ? pick : nextFor(s, seat);
    if (to >= 0 && sport.switchFor(s, seat, { ...pad, pick: to }, focus(s, seat), true)) return;
  }
  if (!active(s, t.on)) return;
  if (pad.pressed) burst(s, t.on, dx, dy);
  run(s, t.on, dx, dy);
}

function keepOut(s: State, i: number) {
  const side = sideOf(i);
  if (!atBase(flagOf(s, side))) return;
  const p = s.p[i];
  const b = field.home(side);
  const least = RING + SIZE;
  const d = gap(p, b);
  if (d >= least) return;
  const nx = d < 1 ? way(side) : (p.x - b.x) / d;
  const ny = d < 1 ? 0 : (p.y - b.y) / d;
  p.x = b.x + nx * least;
  p.y = b.y + ny * least;
  const into = p.vx * nx + p.vy * ny;
  if (into < 0) {
    p.vx -= nx * into;
    p.vy -= ny * into;
  }
}

function fly(s: State, owner: SportSide, random: Random, pads: Pad[]) {
  const f = flagOf(s, owner);
  const side = 1 - owner;
  if (!active(s, f.recv) || f.age > 70) {
    // The receiver was tagged on the way, so a teammate close by takes over.
    const other = sport.nearest(
      s,
      side,
      f,
      (j) => active(s, j) && j !== f.by && gap(s.p[j], f) < 220 && land(s).sight(f, s.p[j]),
    );
    if (other < 0 || f.age > 70) {
      const by = f.by;
      sendHome(s, owner, random);
      return say(s, 'cut', owner, by, 1);
    }
    f.recv = other;
  }
  const q = s.p[f.recv];
  const d = gap(f, q) || 1;
  const v = TOSS;
  const bend = f.age > 8 ? 0.35 : 0.12;
  const vx = f.vx + (((q.x - f.x) / d) * v - f.vx) * bend;
  const vy = f.vy + (((q.y - f.y) / d) * v - f.vy) * bend;
  const sp = Math.sqrt(vx * vx + vy * vy) || 1;
  f.vx = roundTo((vx / sp) * v);
  f.vy = roundTo((vy / sp) * v);
  const from = { x: f.x, y: f.y };
  const stride = Math.min(d, v / RATE);
  f.x = roundTo(f.x + (f.vx / v) * stride);
  f.y = roundTo(f.y + (f.vy / v) * stride);
  if (f.age > 3 && home(owner, f))
    for (const j of TEAM[owner]) {
      const g = s.p[j];
      if (!active(s, j) || !home(owner, g) || s.slip[j] > 0) continue;
      if (gapToLine(g, from, f) < CUT + (g.dash > 0 ? 12 : 0)) {
        g.hit = 0;
        sendHome(s, owner, random);
        return say(s, 'cut', owner, j, 1.1);
      }
    }
  if (gap(f, q) < 28) grab(s, f.recv, random, pads);
}

function touches(s: State, side: SportSide, random: Random) {
  // Tags by `side` on its own half.
  for (const i of TEAM[1 - side]) {
    const p = s.p[i];
    if (!active(s, i) || !home(side, p) || p.cool > 0) continue;
    const f = flagOf(s, side);
    if (f.has === i && f.safe > 0) continue;
    for (const j of TEAM[side]) {
      const q = s.p[j];
      if (!active(s, j) || s.slip[j] > 0 || !home(side, q)) continue;
      if (gap(p, q) < TOUCH + (s.lunge[j] ? LUNGE : 0) && land(s).clear(p.x, p.y, q.x, q.y, 0)) {
        freeze(s, j, i, random);
        break;
      }
    }
  }
  // Teammates free each other.
  for (const i of TEAM[side]) {
    if (!sport.frozen(s, i)) continue;
    for (const j of TEAM[side]) {
      const r = s.p[j];
      if (
        j !== i &&
        active(s, j) &&
        gap(s.p[i], r) < TOUCH + 8 &&
        land(s).clear(s.p[i].x, s.p[i].y, r.x, r.y, 0)
      ) {
        release(s, i);
        s.p[j].hit = 0;
        if (!s.call || s.call === 'tag' || s.call === 'free') say(s, 'free', side, i, 0.7);
        break;
      }
    }
  }
}

/** Moves the runners nobody steers. */
export type Helper = (s: State) => void;

export function advance(s: State, inputs: readonly unknown[], random: Random, help: Helper) {
  if (s.over) return;
  const m = land(s);
  const pads = sport.read(s, inputs);
  const was = s.extra;
  const phase = sport.clock.tick(s, !!(s.ball.flight || flagOf(s, 1).flight));
  if (s.extra && !was) s.kit.full = sport.steps(EXTRA);
  if (phase === 'over') return;

  if (phase === 'pause' || phase === 'restart') {
    for (const p of s.p) {
      sport.move(p, 0, 0, 0, 0.08);
      m.push(p);
    }
    const f = prize(s, s.last);
    if (f.has >= 0) sport.hold(s, f);
    sport.tidy(s);
    if (phase === 'restart') {
      sport.restart(s, 0, random);
      lineUp(s);
    }
    return;
  }
  if (phase === 'ready') return;

  for (let i = 0; i < s.p.length; i++) {
    const p = s.p[i];
    if (sport.frozen(s, i) && (p.stun ?? 0) <= 1) {
      // Left frozen to the end, a runner starts again from their own side of the line.
      const to = spotOn(m, sideOf(i), CX - 40, clampTo(p.y, 60, H - 60));
      p.x = to.x;
      p.y = to.y;
      p.fx = way(sideOf(i));
      p.fy = 0;
      s.deep[i] = 0;
      s.mind[i].j = 0;
      sport.thaw(s, i);
    }
    if (s.slip[i] > 0) s.slip[i]--;
  }
  sport.count(s);
  for (const f of sport.balls(s)) {
    if (!atBase(f) && f.age < 999) f.age++;
    if (f.safe > 0) f.safe--;
  }
  for (let k = 0; k < s.seats.length; k++) act(s, k, pads[k]);
  help(s);

  // Frozen runners stay put and let others through.
  const held = s.p.filter((_, i) => sport.frozen(s, i));
  for (const p of held) p.out = true;
  sport.separate(s);
  for (const p of held) delete p.out;
  for (let i = 0; i < s.p.length; i++) {
    const p = s.p[i];
    if (!active(s, i)) continue;
    keepOut(s, i);
    m.push(p);
    // A spring gives back a spent dash.
    if (p.rest > 0 && p.dash === 0 && m.under(p.x, p.y)?.kind === 'spring') p.rest = 0;
    if (home(sideOf(i), p)) {
      s.deep[i] = Math.max(-600, Math.min(0, s.deep[i]) - 1);
      p.cool = 0;
    } else s.deep[i] = Math.min(900, Math.max(0, s.deep[i]) + 1);
  }
  sport.tidy(s);

  const order = s.t % 2 ? [1, 0] : [0, 1];
  for (const owner of order) {
    const f = flagOf(s, owner);
    if (f.has >= 0) {
      sport.hold(s, f);
      if (home(1 - owner, s.p[f.has])) return capture(s, 1 - owner, f.has, false);
    } else if (f.flight) fly(s, owner, random, pads);
    else {
      const i = sport.nearest(s, 1 - owner, f, (j) => active(s, j));
      if (i >= 0 && gap(s.p[i], f) < GRAB) grab(s, i, random, pads);
    }
    if (s.phase !== 'play') return;
  }
  for (const side of order) touches(s, side, random);
}
