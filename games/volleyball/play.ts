import {
  clampTo,
  drawLuck,
  fixedSquad,
  gapBetween as gap,
  type Pad,
  type PlayHooks,
  type PlayState,
  type Point,
  type Random,
  roundTo,
  type Seat,
  type ShotMeterState,
  type ShotRelease,
  type SportSide,
  type SportSpot,
  type SquadStart,
  shotMeter,
  sportPlay,
  squadSeats,
  yieldsSeat,
} from 'zolvery';

export const W = 1000;
export const H = 600;
export const CX = W / 2;
export const MID = H / 2;
/** From the net to each baseline. */
export const LONG = 420;
/** From the middle to each sideline. */
export const WIDE = 245;
/** From the net to the attack line. */
export const LINE = 140;
export const SIZE = 22;
export const R = 13;
const RUN = 290;
const RATE = 60;
const NET_Z = 90;
const LOW = 22;
const HIGH = 150;
/** Steps a jump to block lasts. */
const JUMP = 40;
/** Steps a diver stays down. */
const DOWN = 30;
/** How near the net a blocker must stand. */
export const FRONT = 115;
/** Half the width a blocker covers. */
export const WALL = 60;
export const REACH = 52;
const STRETCH = 78;
const DIVE = 190;
export const GOAL = 7;
/** Seconds on the clock. */
const secondsFor = (goal: number) => (goal <= 5 ? 120 : goal <= GOAL ? 160 : 210);

export interface State extends PlayState {
  /** The side the ball is coming down on. */
  to: SportSide;
  /** Touches that side has made. */
  n: number;
  /** How hard the ball in flight is to handle, 0 to 1. */
  hard: number;
  /** How well the side with the ball has handled it, 0 to 1. */
  form: number;
  /** Whether the ball will land in. */
  good: boolean;
  /** Times the ball has crossed the net this rally. */
  rally: number;
  /** What the last attack was, for the call. */
  kind: string;
  /** Steps each runner has left on the floor after a dive or a block. */
  down: number[];
  /** The runner of each side who guards the net. */
  wall: number[];
  /** The one timing meter, for whoever serves or spikes. */
  swing: ShotMeterState;
  aim: SportSpot;
  /** Whether the hitter has steered the aim. */
  aimed: boolean;
  /** Whether a direction held from before the set is still ignored. */
  hush: boolean;
  /** What each seat has readied: 1 the main button, 2 the second. */
  want: number[];
  /** Steps before contact at which each seat readied it. */
  early: number[];
  /** The teammate the next touch goes to, or -1. */
  mate: number;
  /** Whether the player chose that teammate. */
  chosen: boolean;
  /** Steps since the ball last came down on `land`, for the mark it leaves. */
  fell: number;
}

export const sport = sportPlay<State>({
  court: { width: W, height: H, halves: 6 },
  size: 3,
  rate: RATE,
  radius: SIZE,
  speed: RUN,
  grip: 0.3,
  ball: { r: R, ahead: 30 },
  dash: { speed: 640, time: 0.2, rest: 1.1 },
  steal: false,
  switching: { auto: false },
  ready: 0.5,
  pause: 1.2,
  overtime: 30,
  air: { gravity: 1000, bounce: 0.45, keep: 0.5, jump: JUMP / RATE, carry: 50 },
  hold: 5,
  squad: {
    about: {
      switch:
        'You follow the ball from touch to touch on your side and press Switch to change players on defense.',
      fixed: 'You keep one player, and Call asks a teammate for the ball.',
    },
  },
  lineup: (_side, serving) =>
    serving
      ? [
          [CX - LONG - 40, 90],
          [CX - 150, -120],
          [CX - 200, 130],
        ]
      : [
          [CX - 290, 0],
          [CX - 230, -150],
          [CX - 230, 150],
        ],
});
export const meter = shotMeter({
  rate: RATE,
  peak: 26 / RATE,
  most: 44 / RATE,
  range: [70, 250],
  window: [7.5 / RATE, 5 / RATE],
  pressure: 0.53,
  bounds: [2.5 / RATE, 7.5 / RATE],
});
export const swinging = (s: State) => s.swing.rise > 0;
/** Steps each runner has left in a jump. */
export const airOf = (s: State) => s.kit.air!;
/** Where the ball in flight can be met. */
export const landOf = (s: State): SportSpot => ({ x: s.ball.lx, y: s.ball.ly });
const { way } = sport.court;

/** Distance from the net into `side`'s half. */
export const off = (side: SportSide, x: number) => (CX - x) * way(side);
/** A place `d` from the net in `side`'s half. */
export const spot = (side: SportSide, d: number, y = MID): SportSpot => ({
  x: CX - way(side) * d,
  y,
});
const inside = (p: SportSpot) => Math.abs(p.x - CX) <= LONG + 4 && Math.abs(p.y - MID) <= WIDE + 4;
const say = (s: State, call: string, side: SportSide) => sport.clock.say(s, call, side, 0.9);
const tidySpot = (p: SportSpot): SportSpot => ({ x: Math.round(p.x), y: Math.round(p.y) });

export const serving = (s: State) => s.ball.has >= 0;
export const passing = (s: State) => s.ball.flight === 'pass';
/** Whether the next touch is the attack. */
export const setting = (s: State) => passing(s) && s.n === 2;
export const attacking = (s: State, side: SportSide) =>
  (passing(s) || serving(s)) && s.ball.side === side;
/** Whether `seat` is aiming a serve or an attack. */
export const aiming = (s: State, seat: Seat) => {
  const t = s.seats[seat];
  return s.ball.has === t.on || (setting(s) && s.ball.recv === t.on);
};
/** Whether runner `i` may play the ball in flight. */
const may = (s: State, i: number) => sport.sideOf(i) === s.to && !(passing(s) && s.ball.by === i);
/** Whether a person, or a seat of the match itself, steers runner `i`. */
const leads = (s: State, i: number) => {
  const k = sport.seatOf(s, i);
  return k >= 0 && (!s.squad || (k < squadSeats(s).length && !yieldsSeat(s, k)));
};

function clear(s: State) {
  meter.reset(s.swing);
  s.want = s.want.map(() => 0);
  s.early = s.early.map(() => 0);
  s.mate = -1;
  s.chosen = false;
  s.aimed = false;
  s.hush = false;
}

function lineUp(s: State) {
  clear(s);
  s.down = s.p.map(() => 0);
  s.wall = [-1, -1];
  s.n = s.hard = s.rally = 0;
  s.form = 1;
  s.good = true;
  s.kind = '';
  s.swing.rel = 2;
  s.to = s.ball.side;
  s.fell = 99;
  s.aim = openSpot(s, s.ball.side, s.ball, 'serve');
}

export function start(goal: number, random: Random, seats = 2, squad?: SquadStart): State {
  const base = sport.start({ goal, seconds: secondsFor(goal), sides: seats, squad }, random);
  const s: State = {
    ...base,
    to: 0,
    n: 0,
    hard: 0,
    form: 1,
    good: true,
    rally: 0,
    kind: '',
    down: [],
    wall: [-1, -1],
    swing: meter.start(),
    aim: { x: CX, y: MID },
    aimed: false,
    hush: false,
    want: base.seats.map(() => 0),
    early: base.seats.map(() => 0),
    mate: -1,
    chosen: false,
    fell: 99,
  };
  lineUp(s);
  return s;
}

// Reading the court

/** The defender of `1 - side` standing in the way of a spike from `from` to `to`, or -1. */
export function blocker(s: State, side: SportSide, from: SportSpot, to: SportSpot, slack = 0) {
  const y = crossY(from, to);
  let best = -1;
  let near = WALL + slack;
  for (const j of sport.members(1 - side)) {
    const q = s.p[j];
    if (off(1 - side, q.x) > FRONT) continue;
    const d = Math.abs(q.y - y);
    if (d < near) {
      near = d;
      best = j;
    }
  }
  return best;
}

const crossY = (a: SportSpot, b: SportSpot) =>
  b.x === a.x ? a.y : a.y + ((b.y - a.y) * (CX - a.x)) / (b.x - a.x);

/** How open a spot on the other side is for an attack by `side`. */
function room(s: State, side: SportSide, from: SportSpot, to: SportSpot, lob = false) {
  let near = 400;
  for (const j of sport.members(1 - side)) {
    const q = s.p[j];
    let d = gap(q, to);
    if (airOf(s)[j] > 0 || s.down[j] > 0) d += 140;
    else if (lob && off(1 - side, q.x) < FRONT) d += 60;
    if (d < near) near = d;
  }
  if (!lob && blocker(s, side, from, to, 10) >= 0) near -= 120;
  return near;
}

const DEPTHS = [150, 250, 350];
const SHORT = [90, 150, 230];
const LANES = [-190, -95, 0, 95, 190];

/** The most open spot to hit from `from`. `lean` shifts the choice a little. */
export function openSpot(
  s: State,
  side: SportSide,
  from: SportSpot,
  kind: 'spike' | 'lob' | 'serve',
  lean = 0,
): SportSpot {
  let best = spot(1 - side, 280);
  let top = -Infinity;
  const depths = kind === 'lob' ? SHORT : DEPTHS;
  for (let a = 0; a < depths.length; a++)
    for (let c = 0; c < LANES.length; c++) {
      const at = spot(1 - side, depths[a], MID + LANES[c]);
      let v = kind === 'serve' ? sport.space(s, side, at) : room(s, side, from, at, kind === 'lob');
      if (kind === 'lob') v -= a * 35;
      if (kind === 'serve') v += a * 15;
      v += (((c * 7 + a * 3) % 5) - 2) * lean;
      if (v > top) {
        top = v;
        best = at;
      }
    }
  return best;
}

/** A spot somewhere on the other side, for careless hits. */
export function anySpot(side: SportSide, a: number, c: number): SportSpot {
  return spot(1 - side, 150 + a * 220, MID + c * 200);
}

/** Half the perfect window for the hitter's spike or serve. */
export function windowOf(s: State) {
  if (serving(s)) return meter.zone(6 / RATE);
  return meter.window({ far: off(s.to, s.ball.lx), pressure: 1 - s.form });
}

// Flights

function launch(
  s: State,
  i: number,
  flight: string,
  to: SportSpot,
  time: number,
  z: number,
  random: Random,
  clearBy = 0,
  recv = -1,
  pad?: Pad,
) {
  const b = s.ball;
  const p = s.p[i];
  p.dash = 0;
  const target = { x: to.x, y: to.y };
  sport.court.fence(target, 14);
  const how = {
    time,
    z,
    from: Math.max(b.z, 12),
    by: i,
    over: clearBy ? { x: CX, z: NET_Z + clearBy } : undefined,
  };
  clear(s);
  for (const q of s.seats) {
    q.lock = 0;
    q.cycle = 0;
  }
  // On your own side, control follows the ball.
  if (recv >= 0) sport.lob(s, recv, { ...how, at: target, pad });
  else sport.loft(s, target.x, target.y, { ...how, flight });
  s.to = sport.court.half(target.x);
  s.good = inside(target);
  s.luck = drawLuck(random);
}

/** Who on the receiving side goes for an incoming ball. */
function receiver(s: State) {
  if (!s.good) return -1;
  let best = -1;
  let top = Infinity;
  for (const i of sport.members(s.to)) {
    const p = s.p[i];
    let d = gap(p, landOf(s));
    if (leads(s, i)) d -= 45;
    if (airOf(s)[i] > 0 || s.down[i] > 0) d += 120;
    if (d < top) {
      top = d;
      best = i;
    }
  }
  return best;
}

function attack(
  s: State,
  i: number,
  flight: string,
  to: SportSpot,
  time: number,
  hard: number,
  random: Random,
  clearBy = 12,
) {
  const ready = s.want;
  launch(s, i, flight, to, time, LOW, random, clearBy);
  for (let k = 0; k < ready.length; k++)
    if (ready[k] === 1 && s.seats[k].side === s.to && flight !== 'stuff') {
      s.want[k] = 1;
      s.early[k] = 60;
    }
  s.n = 0;
  s.hard = roundTo(clampTo(hard, 0, 1));
  s.form = 1;
  s.rally++;
  s.kind = flight;
  s.ball.recv = receiver(s);
  for (const t of s.seats) if (t.ask) delete t.ask;
}

/** Where runner `i`'s pass to `j` should come down. */
function passSpot(s: State, i: number, j: number): SportSpot {
  const side = sport.sideOf(i);
  const p = s.p[i];
  const q = s.p[j];
  const theirs = leads(s, j);
  if (s.n === 1) {
    // A bump comes down in front of the setter, off the net.
    const y = clampTo(q.y + (MID - q.y) * 0.5, MID - 150, MID + 150);
    const d = 130 + (1 - s.form) * 110;
    const at = spot(side, d, y);
    return theirs ? { x: (at.x + q.x) / 2, y: (at.y + q.y) / 2 } : at;
  }
  // A set goes up at the net, out toward the hitter's wing.
  const dir = Math.abs(q.y - p.y) > 30 ? Math.sign(q.y - p.y) : p.y > MID ? -1 : 1;
  let y = clampTo(p.y + dir * 190, MID - 185, MID + 185);
  if (Math.abs(y - p.y) < 110) y = clampTo(p.y - dir * 190, MID - 185, MID + 185);
  if (theirs) y = clampTo(q.y, MID - 200, MID + 200);
  return spot(side, 62 + (1 - s.form) * 130, y);
}

/** The teammate runner `i` would pass to. */
function mateFor(s: State, i: number, push?: Point) {
  const side = sport.sideOf(i);
  const next = passing(s) ? s.n + 1 : 1;
  const p = s.p[i];
  const stay = fixedSquad(s) || sport.crowded(s, side);
  return sport.pick(s, i, sport.members(side), {
    push,
    was: s.mate,
    worth(j) {
      const q = s.p[j];
      const k = sport.seatOf(s, j);
      let v = next === 1 ? -off(side, q.x) * 0.6 : Math.min(220, Math.abs(q.y - p.y)) * 0.5;
      if (s.down[j] > 0) v -= 80;
      if (k >= 0) v += (s.seats[k].ask ? 600 : 0) + (leads(s, j) ? (stay ? 250 : 90) : 0);
      return v;
    },
  });
}

function pass(s: State, i: number, form: number, random: Random, pad?: Pad) {
  const side = sport.sideOf(i);
  const n = passing(s) ? s.n + 1 : 1;
  const j = s.mate >= 0 && s.mate !== i && sport.sideOf(s.mate) === side ? s.mate : mateFor(s, i);
  s.n = n;
  s.form = roundTo(clampTo(form, 0, 1));
  const at = passSpot(s, i, j);
  if (s.form < 0.6) at.y += (random.next() * 2 - 1) * 70 * (1 - s.form);
  at.y = clampTo(at.y, MID - WIDE + 20, MID + WIDE - 20);
  const far = gap(s.ball, at);
  const time = (n === 1 ? 0.85 : 1.1) + Math.max(0, far - 220) * 0.001;
  launch(s, i, 'pass', at, time, n === 1 ? 50 : HIGH, random, 0, j, pad);
  s.hard = 0;
  const k = sport.seatOf(s, j);
  if (k >= 0 && s.seats[k].ask) delete s.seats[k].ask;
  if (n === 1) {
    s.mate = mateFor(s, j);
    s.wall[1 - side] = guardFor(s, 1 - side, at);
  } else {
    s.wall[1 - side] = guardFor(s, 1 - side, at);
    s.aim = openSpot(s, side, at, 'spike', s.luck[0] * 8);
    s.hush = true;
  }
}

/** The defender who takes the net against a hit from `at`. */
function guardFor(s: State, side: SportSide, at: SportSpot) {
  const post = spot(side, 30, at.y);
  let best = -1;
  let top = Infinity;
  for (const i of sport.members(side)) {
    let d = gap(s.p[i], post);
    if (i === s.wall[side]) d -= 60;
    if (d < top) {
      top = d;
      best = i;
    }
  }
  return best;
}

/** Steps outside the green zone. */
const missOf = (r: ShotRelease) => r.miss * RATE;

/** Serves as timed, or floats a safe serve without a release. */
function serve(s: State, r: ShotRelease | null, random: Random) {
  const i = s.ball.has;
  const side = sport.sideOf(i);
  const to = { ...s.aim };
  s.ball.z = 80;
  if (!r) return attack(s, i, 'serve', to, 1.45, 0, random, 40);
  stray(to, side, r, random);
  attack(s, i, 'serve', to, r.perfect ? 1.15 : 1.35, r.perfect ? 0.4 : 0.1, random, 25);
}

/** Moves a mistimed hit off its mark: early falls short, late flies long. */
function stray(to: SportSpot, side: SportSide, r: ShotRelease, random: Random) {
  const miss = missOf(r);
  if (miss <= 0) return;
  const d = off(1 - side, to.x) + r.timing * miss * 11;
  to.x = spot(1 - side, Math.max(40, d)).x;
  to.y += (random.next() < 0.5 ? -1 : 1) * miss * 5;
}

function spike(s: State, i: number, r: ShotRelease, random: Random) {
  const side = sport.sideOf(i);
  const miss = missOf(r);
  const rel = r.timing;
  const to = { ...s.aim };
  airOf(s)[i] = 18;
  s.ball.z = Math.max(s.ball.z, 130);
  const back = clampTo((off(side, s.ball.x) - 80) / 200, 0, 1);
  if (rel < 0 && miss > 9) {
    // Far too early goes into the net.
    launch(s, i, 'net', spot(side, 16, crossY(s.ball, to)), 0.3, 50, random);
    s.n = 3;
    s.kind = 'net';
    return;
  }
  stray(to, side, r, random);
  const far = gap(s.ball, to);
  const hard = (rel === 0 ? 1 : Math.max(0.25, 0.6 - miss * 0.05)) - back * 0.3;
  const time = (rel === 0 ? 0.4 : 0.58 + miss * 0.02) + far * 0.0004 + back * 0.2;
  attack(s, i, 'spike', to, time, hard, random, 8);
  if (rel === 0) s.kind = 'kill';
}

function lob(s: State, i: number, random: Random, free = false) {
  const side = sport.sideOf(i);
  const to = free
    ? anySpot(side, random.next(), random.next() * 1.4 - 0.7)
    : s.aimed && setting(s)
      ? { ...s.aim }
      : openSpot(s, side, s.ball, 'lob', s.luck[0] * 8);
  s.swing.rel = 2;
  if (!free) airOf(s)[i] = 14;
  const far = gap(s.ball, to);
  attack(s, i, 'lob', to, (free ? 1.3 : 0.72) + far * 0.0005, free ? 0 : 0.25, random, 70);
  if (free) s.kind = 'free';
}

function stuff(s: State, j: number, edge: boolean, random: Random) {
  const side = sport.sideOf(j);
  const b = s.ball;
  const hitter = b.by;
  if (edge && s.kind === 'kill' && random.next() < 0.6) {
    // Off the hands and out.
    const out = { x: spot(side, LONG * (0.5 + random.next() * 0.6)).x, y: b.y < MID ? 20 : H - 20 };
    launch(s, j, 'tool', out, 0.7, 0, random);
    s.n = 0;
    s.kind = 'tool';
    s.good = false;
    say(s, 'tool', 1 - side);
    return;
  }
  const to = spot(
    1 - side,
    70 + random.next() * 90,
    clampTo(b.y + (random.next() - 0.5) * 160, MID - 210, MID + 210),
  );
  b.x = CX + way(side) * 4;
  attack(s, j, 'stuff', to, 0.55, 0.95, random, 0);
  s.down[hitter] = 30;
  airOf(s)[hitter] = 0;
  b.recv = receiver(s);
  say(s, 'block', side);
}

function point(s: State) {
  const b = s.ball;
  const where = sport.court.half(b.x);
  const out = !inside(b) || b.flight === 'tool';
  const winner = out ? 1 - b.side : 1 - where;
  let call = 'point';
  if (out) call = s.kind === 'tool' ? 'tooled' : 'out';
  else if (s.kind === 'net') call = 'net';
  else if (winner === b.side) {
    if (s.kind === 'serve') call = 'ace';
    else if (s.kind === 'stuff') call = 'stuffed';
    else if (s.kind === 'kill') call = 'kill';
    else if (s.kind === 'lob') call = 'dink';
  }
  clear(s);
  b.lx = Math.round(b.x);
  b.ly = Math.round(b.y);
  s.fell = 0;
  s.down = s.down.map(() => 0);
  sport.score(s, winner, 1, call);
}

// Touches

/** How much longer rallies wear the defense down. */
const wear = (s: State) => clampTo((s.rally - 1) * 0.12, 0, 0.6);

/** Plays the ball with runner `i`. `skill` runs 0 to 1. */
function touch(s: State, i: number, skill: number, random: Random, over = false) {
  const b = s.ball;
  const side = sport.sideOf(i);
  const stretch = clampTo((gap(s.p[i], b) - 25) / 55, 0, 1);
  if (passing(s)) {
    if (s.n >= 2) return lob(s, i, random, !over);
    if (over) return lob(s, i, random);
    return pass(s, i, s.form * 0.6 + skill * 0.45 - stretch * 0.2, random);
  }
  const hard = s.hard;
  const dove = s.p[i].dash > 0 || s.down[i] > 0;
  if (hard > 0.3) {
    const odds =
      1.15 - hard * 0.7 - stretch * 0.3 - wear(s) + (skill - 0.6) * 0.8 - (dove ? 0.1 : 0);
    if (random.next() > odds) {
      if (random.next() < 0.2) {
        // Dug, but off the arms and out.
        const dir = b.y < MID ? -1 : 1;
        const deep = off(side, b.x) > LONG * 0.6;
        const to = deep
          ? spot(side, LONG + 60, b.y + dir * 60)
          : spot(side, off(side, b.x) + 40, MID + dir * (WIDE + 40));
        launch(s, i, 'tool', to, 0.6, 0, random);
        s.good = false;
        s.kind = 'shank';
        return;
      }
      // Too hot to handle.
      s.p[i].hit = 0;
      s.n = 3;
      b.recv = -1;
      return;
    }
    if (hard > 0.6) say(s, 'dig', side);
  }
  s.mate = -1;
  pass(s, i, 0.35 + skill * 0.7 - hard * 0.35 - stretch * 0.25 - (dove ? 0.15 : 0), random);
}

function jump(s: State, i: number) {
  if (s.down[i] > 0 || !sport.jump(s, i)) return;
  const p = s.p[i];
  // Step up to the net.
  p.vx = way(sport.sideOf(i)) * Math.max(0, off(sport.sideOf(i), p.x) - 30) * 3;
  p.vy *= 0.3;
}

function dive(s: State, i: number, dx: number, dy: number) {
  const p = s.p[i];
  if (s.down[i] > 0 || airOf(s)[i] > 0) return false;
  const d = gap(p, landOf(s));
  const chase = s.ball.flight && may(s, i) && d < DIVE + 40 && d > 1;
  if (chase) {
    dx = landOf(s).x - p.x;
    dy = landOf(s).y - p.y;
  }
  if (!sport.dash(p, dx, dy)) return false;
  if (chase && d < 128) {
    p.vx *= Math.max(0.4, d / 128);
    p.vy *= Math.max(0.4, d / 128);
  }
  sport.face(p, { x: p.x + p.vx, y: p.y + p.vy });
  return true;
}

/** Whether the other side is about to attack. */
const threatened = (s: State, side: SportSide) => passing(s) && s.ball.side !== side;

/** What the main button does for `seat`. */
export function action(s: State, seat: Seat): string {
  const t = s.seats[seat];
  const i = t.on;
  const p = s.p[i];
  const b = s.ball;
  if (b.has === i) return 'Serve';
  if (serving(s)) return 'Bump';
  if (passing(s) && b.side === t.side) {
    if (b.recv !== i) return 'Bump';
    return s.n >= 2 ? 'Spike' : 'Set';
  }
  if (threatened(s, t.side)) return off(t.side, p.x) < FRONT ? 'Block' : 'Bump';
  if (b.flight && may(s, i)) {
    if (b.flight === 'spike' && off(t.side, p.x) < FRONT && off(t.side, b.x) < 0) return 'Block';
    const d = gap(p, landOf(s));
    return d > REACH + Math.max(0, s.ball.due) * 3.5 && d < DIVE + 60 ? 'Dive' : 'Bump';
  }
  return off(t.side, p.x) < FRONT ? 'Block' : 'Dive';
}

/** What the second button does for `seat`. */
export function second(s: State, seat: Seat): string {
  const t = s.seats[seat];
  const b = s.ball;
  if (b.has === t.on) return 'Float';
  if (passing(s) && b.side === t.side) return b.recv === t.on ? 'Lob' : 'Call';
  if (serving(s) && b.side === t.side) return 'Call';
  return sport.crowded(s, t.side) || !sport.free(s, seat).length ? 'Dash' : 'Switch';
}

/** Where Switch looks for a teammate. */
export function focus(s: State, side: SportSide): SportSpot {
  if (s.ball.flight && s.to === side) return landOf(s);
  if (passing(s)) return spot(side, 60, landOf(s).y);
  return spot(side, 220, s.ball.y);
}

function steerAim(s: State, side: SportSide, pad: Pad) {
  const a = s.aim;
  if (pad.pointing) {
    let d = off(1 - side, pad.x);
    // A mouse still on your own half aims at the mirrored spot.
    if (d < 0) d = -d * 1.6;
    a.x = spot(1 - side, d).x;
    a.y = pad.y;
    s.aimed = true;
  } else if (pad.x || pad.y) {
    if (s.hush && s.ball.age < 24) return;
    sport.steerMark(a, pad, 620);
    s.aimed = true;
  } else {
    s.hush = false;
    return;
  }
  a.x = spot(1 - side, clampTo(off(1 - side, a.x), 70, LONG - 22)).x;
  a.y = clampTo(a.y, MID - WIDE + 22, MID + WIDE - 22);
  s.aim = tidySpot(a);
}

function act(s: State, seat: Seat, pad: Pad, [dx, dy]: Point, random: Random) {
  const t = s.seats[seat];
  const b = s.ball;
  const i = t.on;
  const p = s.p[i];
  const pick = pad.swap ? (pad.pick ?? -1) : -1;

  if (b.has === i) {
    // A mouse left resting keeps the aim offered.
    if (b.age === 1 && pad.pointing && off(1 - t.side, pad.x) < 0) t.stale = [pad.x, pad.y];
    if (!t.stale) steerAim(s, t.side, pad);
    if (pad.alt && !swinging(s)) return serve(s, null, random);
    const r = meter.step(s.swing, pad, () => windowOf(s), i);
    if (r) serve(s, r, random);
    return;
  }

  if (passing(s) && b.recv === i) {
    // The receiver goes under the ball by themself.
    if (!sport.dashing(p) && s.down[i] === 0) sport.toward(p, landOf(s).x, landOf(s).y, RUN * 1.15);
    if (b.age === 1 && pad.pointing && off(1 - t.side, pad.x) < 0) t.stale = [pad.x, pad.y];
    if (s.n >= 2) {
      if (!t.stale) steerAim(s, t.side, pad);
      if (swinging(s)) {
        if (pad.alt) return lob(s, i, random);
        const r = meter.step(s.swing, pad, undefined, i);
        if (r) spike(s, i, r, random);
        return;
      }
      if (pad.alt) s.want[seat] = 2;
      else if (pad.pressed) s.want[seat] = 1;
      if (s.want[seat] === 1 && s.ball.due <= 24) {
        s.want[seat] = 0;
        meter.begin(s.swing, windowOf(s), pad.held);
      } else if (s.want[seat] === 2 && s.ball.due <= 6) lob(s, i, random);
      return;
    }
    if (pick >= 0 && pick < s.p.length && pick !== i && sport.sideOf(pick) === t.side) {
      s.mate = pick;
      s.chosen = true;
    } else if (!s.chosen && !pad.pointing && dx * dx + dy * dy > 0.3 && b.age > 12) {
      s.mate = mateFor(s, i, [dx, dy]);
    } else if (!s.chosen && pad.pointing && !t.stale && b.age > 10) {
      s.mate = sport.pick(s, i, sport.members(t.side), { point: [pad.x, pad.y], was: s.mate });
    }
    if (pad.alt) s.want[seat] = 2;
    else if (pad.pressed && !s.want[seat]) {
      s.want[seat] = 1;
      s.early[seat] = s.ball.due;
    }
    return;
  }

  if (attacking(s, t.side)) {
    if (pad.alt || pad.pressed || (pad.swap && pick < 0)) t.ask = 90;
    run(s, i, dx, dy);
    return;
  }

  // Defense: control moves only by hand.
  const at = focus(s, t.side);
  if (pad.swap || pad.alt) {
    if (sport.switchFor(s, seat, pad, at, true)) {
      s.want[seat] = 0;
      return;
    }
    if (pad.alt && second(s, seat) === 'Dash' && s.down[i] === 0 && !airOf(s)[i])
      sport.askOrDash(s, seat, [dx, dy]);
  }

  const coming = !!b.flight && may(s, i) && s.n === 0;
  if (pad.pressed && s.down[i] === 0 && airOf(s)[i] === 0) {
    const what = action(s, seat);
    if (what === 'Block') jump(s, i);
    else if (coming) {
      s.want[seat] = 1;
      s.early[seat] = s.ball.due;
      if (what === 'Dive' && s.ball.due < 30) dive(s, i, dx, dy);
    } else if (setting(s) && threatened(s, t.side)) {
      // Ready for the attack to come.
      s.want[seat] = 1;
      s.early[seat] = 60;
    } else if (what === 'Dive') dive(s, i, dx, dy);
  } else if (coming && s.want[seat] && s.ball.due === 12 && b.recv === i) {
    const d = gap(p, landOf(s));
    if (d > REACH && d < DIVE) dive(s, i, dx, dy);
  }
  // A mouse left on the other half after aiming doesn't pull the hitter in.
  if (pad.pointing && !t.stale && off(t.side, pad.x) < 0 && b.by === i && b.age <= 1) {
    t.stale = [pad.x, pad.y];
    return run(s, i, 0, 0);
  }
  if (coming && !dx && !dy && b.recv === i && !sport.dashing(p)) {
    // Hands off, drift under a nearby ball.
    if (s.down[i] === 0 && airOf(s)[i] === 0 && gap(p, landOf(s)) < 130)
      return sport.toward(p, landOf(s).x, landOf(s).y, RUN * 0.8);
  }
  // After serving, step back onto the court.
  if (!dx && !dy && b.flight && s.rally <= 1 && off(t.side, p.x) > 320 && !sport.dashing(p)) {
    const home = spot(t.side, 300, p.y);
    return sport.toward(p, home.x, home.y, RUN * 0.8);
  }
  run(s, i, dx, dy);
}

function run(s: State, i: number, dx: number, dy: number) {
  const p = s.p[i];
  if (carryOn(s, i)) return;
  sport.move(p, dx, dy, RUN);
}

/** Carries on a dive, a jump, or a recovery. */
function carryOn(s: State, i: number) {
  const p = s.p[i];
  if (sport.dashing(p)) {
    if (p.dash === 0 && s.ball.flight && p.hit > 20 && !(passing(s) && s.ball.recv === i))
      s.down[i] = DOWN;
    return true;
  }
  if (s.down[i] > 0 || airOf(s)[i] > 0) {
    sport.move(p, 0, 0, 0, 0.15);
    return true;
  }
  return false;
}

// Teammates

/** Where runner `i` should stand while someone else plays the ball. */
export function post(s: State, i: number): SportSpot {
  const side = sport.sideOf(i);
  const b = s.ball;
  const mates = sport.members(side);
  if (serving(s)) {
    if (b.side !== side) return { x: s.p[i].x, y: s.p[i].y };
    const k = mates.filter((j) => j !== b.has).indexOf(i);
    return spot(side, 170, MID + (k ? 120 : -120));
  }
  if (passing(s) && b.side === side) {
    if (b.recv === i) return landOf(s);
    if (s.n === 1) {
      if (i === s.mate)
        return spot(
          side,
          170,
          clampTo(landOf(s).y + (s.p[i].y < landOf(s).y ? -170 : 170), MID - 180, MID + 180),
        );
      return spot(side, 200, s.p[i].y);
    }
    // Cover the hitter.
    const k = mates
      .filter((j) => j !== b.recv)
      .sort((m, n) => s.p[m].y - s.p[n].y || m - n)
      .indexOf(i);
    return spot(side, 230, clampTo(landOf(s).y + (k ? 110 : -110), MID - 210, MID + 210));
  }
  if (passing(s)) {
    const guard = s.wall[side];
    const y = s.n >= 2 ? landOf(s).y : s.mate >= 0 ? s.p[s.mate].y : landOf(s).y;
    if (i === guard) return spot(side, s.n >= 2 ? 34 : 80, clampTo(y, MID - 200, MID + 200));
    const back = mates.filter((j) => j !== guard).sort((m, n) => s.p[m].y - s.p[n].y || m - n);
    const k = back.indexOf(i);
    const lean = (y - MID) * 0.25;
    return spot(side, 285, MID + (k ? 130 : -130) + lean);
  }
  if (s.to === side) {
    if (b.recv === i) return landOf(s);
    const rest = mates
      .filter((j) => j !== b.recv)
      .sort((m, n) => off(side, s.p[m].x) - off(side, s.p[n].x) || m - n);
    return rest[0] === i
      ? spot(side, 130, MID + (landOf(s).y - MID) * 0.3)
      : spot(side, 190, landOf(s).y < MID ? MID + 140 : MID - 140);
  }
  // Our attack is on its way: get back in shape.
  const order = mates.slice().sort((m, n) => s.p[m].y - s.p[n].y || m - n);
  const k = order.indexOf(i);
  return spot(side, k === 1 ? 150 : 250, MID + (k - 1) * 150);
}

/** Whether a computer-run defender should jump now. */
export function blockNow(s: State, i: number) {
  if (!setting(s) || s.ball.side === sport.sideOf(i)) return false;
  const p = s.p[i];
  if (off(sport.sideOf(i), p.x) > FRONT || Math.abs(p.y - landOf(s).y) > 90) return false;
  return swinging(s) ? s.swing.rise === 12 : s.ball.due === 8;
}

function support(s: State, i: number) {
  if (carryOn(s, i)) return;
  const p = s.p[i];
  const b = s.ball;
  const side = sport.sideOf(i);
  const at = post(s, i);
  if (b.recv === i && b.flight) {
    if (passing(s)) return sport.toward(p, at.x, at.y, RUN * 1.15);
    const wait = b.flight === 'lob' ? 26 : b.flight === 'serve' ? 10 : 10;
    if (b.age < wait) return sport.move(p, 0, 0, 0);
    const d = gap(p, at);
    if (s.ball.due === 10 && d > REACH && d < DIVE - 30) dive(s, i, 0, 0);
    return sport.toward(p, at.x, at.y, RUN * (0.95 - wear(s) * 0.5));
  }
  if (i === s.wall[side] && blockNow(s, i) && s.luck[2] < 0.6) return jump(s, i);
  sport.toward(p, at.x, at.y, RUN * 0.8);
}

function fly(s: State, random: Random) {
  const b = s.ball;
  if (swinging(s) && s.ball.due <= 4) {
    // The set hangs while the hitter times the spike.
    b.z = roundTo(Math.max(HIGH - 30, b.z - 0.6));
    return;
  }
  const before = b.x;
  const fell = sport.arcs.step(b);
  s.ball.due--;

  if (b.flight === 'spike' && (before - CX) * (b.x - CX) <= 0 && before !== CX) {
    const foe = 1 - b.side;
    for (const j of sport.members(foe)) {
      const q = s.p[j];
      const d = Math.abs(q.y - b.y);
      if (airOf(s)[j] > 4 && airOf(s)[j] < JUMP - 3 && off(foe, q.x) < FRONT && d < WALL) {
        b.x = CX;
        return stuff(s, j, d > WALL * 0.6, random);
      }
    }
  }

  if (s.n < 3 && b.flight !== 'tool' && s.ball.due <= 0 && !swinging(s)) {
    let best = -1;
    let top = Infinity;
    for (const i of sport.members(s.to)) {
      if (!may(s, i)) continue;
      const k = sport.seatOf(s, i);
      const p = s.p[i];
      const d = gap(p, b);
      const diving = p.dash > 0 || s.down[i] > DOWN - 12;
      if (passing(s)) {
        if (i !== b.recv) continue;
        if (d > STRETCH + 30) continue;
      } else {
        if (airOf(s)[i] > 0 && b.flight !== 'serve') continue;
        if (s.down[i] > 0 && !diving) continue;
        // Without a press, a player under the ball still gets a weak touch.
        const ready = (k >= 0 && s.want[k] === 1) || (i === b.recv && s.good);
        if (!ready) continue;
        if (d > (diving ? STRETCH : k < 0 ? REACH : REACH + 8)) continue;
      }
      const v = d - (k >= 0 ? 30 : 0);
      if (v < top) {
        top = v;
        best = i;
      }
    }
    if (best >= 0) {
      const k = sport.seatOf(s, best);
      if (k < 0) {
        if (setting(s)) {
          s.aim = openSpot(s, s.to, b, 'spike', s.luck[0] * 10);
          const walled = blocker(s, s.to, b, s.aim, 10) >= 0;
          if (walled || s.luck[2] < 0.15) return lob(s, best, random);
          const clean = random.next() < 0.45 + s.form * 0.3;
          return spike(s, best, meter.judge(clean ? 0 : 3, 0), random);
        }
        return touch(s, best, 0.6, random);
      }
      const want = s.want[k];
      if (setting(s)) return touch(s, best, 0, random, want === 2);
      const skill = !want ? 0.2 : s.early[k] <= 22 ? 1 : s.early[k] <= 40 ? 0.7 : 0.45;
      return touch(s, best, skill, random, want === 2);
    }
  }
  if (fell || b.z <= 0) point(s);
}

function recover(s: State) {
  const air = airOf(s);
  if (!swinging(s) && s.swing.since < 99) s.swing.since++;
  for (let i = 0; i < s.p.length; i++) {
    if (s.down[i] > 0) s.down[i]--;
    // A blocker lands off balance.
    if (air[i] === 1 && s.phase === 'play' && !attacking(s, sport.sideOf(i)) && s.ball.by !== i)
      s.down[i] = 26;
  }
}

const hooks: PlayHooks<State> = {
  busy: (s) => !!s.ball.flight,
  holding: (s) => serving(s) && !swinging(s),
  expire: (s, random) => serve(s, null, random),
  act(s, seat, pad, push, random) {
    act(s, seat, pad, push, random);
    return true;
  },
  help(s, i) {
    support(s, i);
    return true;
  },
  moved(s) {
    recover(s);
    if (serving(s)) return;
    for (const p of s.p)
      if (p.hit > 15 && !p.dash && p.vx * p.vx + p.vy * p.vy < 3600) sport.face(p, s.ball);
  },
  fly,
  idle(s) {
    if (s.fell < 99) s.fell++;
  },
  restart(s, random) {
    // The side that won the point serves.
    sport.restart(s, s.last, random);
    lineUp(s);
  },
};

export function step(s: State, inputs: readonly unknown[], random: Random) {
  sport.tick(s, inputs, random, hooks);
}
