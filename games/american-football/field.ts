// Rules and movement of a short game of American football. No DOM.
import { clampTo, type Pad, type PadInput, type Random, readPad, roundTo, toPad } from 'zolvery';
import { EDGE, KINDS, LINEUP, LOOKS, MID, PLAYS, playsOf, type Spot, WIDE } from './plays';

export const RATE = 30;
export const LENGTH = 18_000;
const DT = 1 / RATE;
const sec = (n: number) => Math.round(n * RATE);

/** Yards of field in view, and view units in a yard. */
export const SPAN = 54;
export const UNIT = 16;
export const W = SPAN * UNIT;
export const H = WIDE * UNIT;
const BEHIND = 10;

export const START = 40;
export const EXTRA = 65;
const OVERTIMES = 2;
export const MOST_PLAYS = 8;
export const KICK_FROM = 62;
export const PICK_TIME = sec(15);
export const PLAN_TIME = sec(8);

// Players.
export const QB = 0;
export const RB = 1;
export const SIDE = 7;
export const ALL = 14;
/** The receiver each defender covers, or -1. */
const COVERS = [-1, -1, 2, 3, 4, 1, -1];
export const FREE = 13;

const SPEED = 8.6;
const CARRY = 8.6;
const CHASE = 9.2;
/** Runs unfold slower than passes, so there is time to steer. */
const RUN_PACE = 0.8;
const ARM = 27;
const REACH = 1.5;

/**
 * Controls, then a command with a count that rises for each new one, the
 * level of a computer player, and 1 to see computer drives in brief.
 */
export type Input = [number, number, number, number, number, number, number, number];

export const CMD = {
  pick: 10, // + slot
  kick: 20,
  pass: 30, // + receiver
  juke: 40,
  look: 50, // + look
  plan: 60, // + look
};

export type Phase = 'pick' | 'set' | 'live' | 'kick' | 'dead' | 'plan' | 'quick';

export interface State {
  phase: Phase;
  t: number;
  clock: number;
  over: boolean;
  scores: number[];
  /** Drives each side gets, and drives begun so far by both. */
  each: number;
  drive: number;
  poss: number;
  los: number;
  first: number;
  down: number;
  left: number;
  menu: number[];
  play: number;
  look: number;
  mirror: number;
  /** Whether the defender has chosen a look for this down. */
  called: number;
  x: number[];
  y: number[];
  vx: number[];
  vy: number[];
  /** Next waypoint of each offensive player. */
  wp: number[];
  /** Steps each player stays held or off balance. */
  held: number[];
  /** The defender each blocker has taken, or -1. */
  mark: number[];
  /** How loosely each defender covers. */
  slack: number[];
  /** Steps until the rush breaks through. */
  pocket: number;
  cam: number;
  /** 0 in the pocket, 1 in the air, 2 carried. */
  ball: number;
  carrier: number;
  target: number;
  bx: number;
  by: number;
  fx: number;
  fy: number;
  tx: number;
  ty: number;
  air: number;
  flight: number;
  ran: number;
  juke: number;
  jukeWay: number;
  /** Whether the person steering has taken over. */
  steer: number;
  mine: number;
  call: string;
  gain: number;
  /** 1 good for the offense, -1 bad, 0 neither. */
  mood: number;
  ended: number;
  taps: number[];
  counts: number[];
  level: number[];
  quick: number[];
  /** The computer's drive played out in brief: yards reached after each play. */
  path: number[];
  outcome: number;
  luck: number;
}

const r2 = (v: number) => roundTo(v, 2);
const len = (x: number, y: number) => Math.sqrt(x * x + y * y);
export const gap = (s: State, a: number, b: number) => len(s.x[a] - s.x[b], s.y[a] - s.y[b]);
const zeros = (n: number, v = 0) => Array.from({ length: n }, () => v);

export const input = (
  pad: Partial<Pad> & { taps?: number },
  cmd = 0,
  count = 0,
  level = 0,
  quick = 0,
): Input => {
  const p: PadInput = toPad(pad);
  return [p[0], p[1], p[2], p[3], cmd, count, level, quick];
};

// The match

export const drives = (s: State) => s.each * 2;
export const overtime = (s: State) => s.drive > drives(s);
/** The last drive of regulation, or of the round of overtime under way. */
const roundEnd = (s: State) => (overtime(s) ? s.drive + (s.drive % 2) : drives(s));
function count(seat: number, from: number, to: number) {
  let n = 0;
  for (let d = from; d <= to; d++) if ((d - 1) % 2 === seat) n++;
  return n;
}
/** Drives a side has left, counting the one under way. */
export const drivesLeft = (s: State, seat: number) => count(seat, s.drive, roundEnd(s));
export const lastChance = (s: State) => s.down >= 4 || s.left <= 1;
export const canKick = (s: State) => s.los >= KICK_FROM && lastChance(s);
export const kickLength = (s: State) => 100 - s.los + 17;
export const kickOdds = (s: State) => clampTo(1.25 - kickLength(s) / 75, 0.4, 0.97);
const isRun = (s: State) => s.play >= 0 && PLAYS[s.play].kind === 'run';
export const toGo = (s: State) => s.first - s.los;

const across = (s: State, y: number) => (s.mirror ? WIDE - y : y);
const home = (s: State) => clampTo(s.los - BEHIND, -10, 118 - SPAN);

/** A waypoint of player `i` on the field. */
export function spotOf(s: State, play: number, i: number, k: number): Spot {
  const [dx, y] = PLAYS[play].routes[i - 1][k];
  return [Math.min(s.los + dx, 108), across(s, y)];
}
export const routeOf = (s: State, i: number) =>
  s.play >= 0 && i >= 1 && i <= 4 ? PLAYS[s.play].routes[i - 1] : [];

function lineUp(s: State) {
  for (let i = 0; i < SIDE; i++) {
    s.x[i] = s.los + LINEUP[i][0];
    s.y[i] = across(s, LINEUP[i][1]);
  }
  const cushion = [2.5, 3, 8][s.look];
  const put = (d: number, dx: number, y: number) => {
    s.x[SIDE + d] = r2(Math.min(s.los + dx, 108));
    s.y[SIDE + d] = across(s, y);
  };
  put(0, 1.4, 15.5);
  put(1, 1.4, 20.5);
  put(2, cushion, 5.5);
  put(3, cushion, 30.5);
  put(4, cushion + 1, 11.5);
  if (s.look === 0) {
    put(5, 3.5, 23.5);
    put(6, 7, 18);
  } else if (s.look === 1) {
    put(5, 1.5, 24);
    put(6, 12, 18);
  } else {
    put(5, 6, 23);
    put(6, 14, 18);
  }
  s.vx = zeros(ALL);
  s.vy = zeros(ALL);
  s.wp = zeros(SIDE);
  s.held = zeros(ALL);
  s.mark = zeros(SIDE, -1);
  s.slack = zeros(SIDE);
  s.ball = 0;
  s.carrier = QB;
  s.target = -1;
  s.bx = s.x[QB];
  s.by = s.y[QB];
  s.air = s.flight = s.ran = s.juke = s.jukeWay = s.steer = s.mine = 0;
  s.cam = home(s);
}

function nextDown(s: State, random: Random) {
  s.phase = 'pick';
  s.t = 0;
  s.play = -1;
  s.called = 0;
  s.mirror = random.int(0, 1);
  s.menu = KINDS.map((k) => random.pick(playsOf(k)));
  // Near the goal line there is no room to go deep.
  if (s.los > 85) s.menu[3] = random.pick(playsOf('short').filter((p) => p !== s.menu[1]));
  // A field goal takes the place of one play.
  if (canKick(s)) s.menu.splice(toGo(s) > 5 ? 0 : 3, 1);
  const need = toGo(s);
  const roll = random.next();
  s.look = need <= 3 ? (roll < 0.55 ? 0 : roll < 0.85 ? 1 : 2) : random.int(0, 2);
  if (need >= 12 && roll < 0.5) s.look = 2;
  s.luck = r2(random.next());
  lineUp(s);
}

function nextDrive(s: State, random: Random) {
  const [a, b] = s.scores;
  const end = roundEnd(s);
  const done = s.drive >= end;
  const out = a + 7 * count(0, s.drive + 1, end) < b || b + 7 * count(1, s.drive + 1, end) < a;
  const spent = s.drive >= drives(s) + 2 * OVERTIMES;
  if (done ? a !== b || spent : out) {
    s.over = true;
    return;
  }
  s.drive++;
  s.poss = (s.drive - 1) % 2;
  s.los = overtime(s) ? EXTRA : START;
  s.first = s.los + 10;
  s.down = 1;
  s.left = MOST_PLAYS;
  s.ended = 0;
  s.path = [];
  nextDown(s, random);
}

export function start(each: number, random: Random): State {
  const s: State = {
    phase: 'pick',
    t: 0,
    clock: 0,
    over: false,
    scores: [0, 0],
    each,
    drive: 0,
    poss: 0,
    los: START,
    first: START + 10,
    down: 1,
    left: MOST_PLAYS,
    menu: [],
    play: -1,
    look: 0,
    mirror: 0,
    called: 0,
    x: zeros(ALL),
    y: zeros(ALL),
    vx: [],
    vy: [],
    wp: [],
    held: [],
    mark: [],
    slack: [],
    pocket: 0,
    cam: 0,
    ball: 0,
    carrier: 0,
    target: -1,
    bx: 0,
    by: 0,
    fx: 0,
    fy: 0,
    tx: 0,
    ty: 0,
    air: 0,
    flight: 0,
    ran: 0,
    juke: 0,
    jukeWay: 0,
    steer: 0,
    mine: 0,
    call: '',
    gain: 0,
    mood: 0,
    ended: 0,
    taps: [0, 0],
    counts: [0, 0],
    level: [0, 0],
    quick: [0, 0],
    path: [],
    outcome: 0,
    luck: 0,
  };
  nextDrive(s, random);
  return s;
}

// Ending a play

function whistle(s: State, call: string, mood: number) {
  s.phase = 'dead';
  s.t = 0;
  s.call = call;
  s.mood = mood;
  s.left--;
}

function score(s: State, points: number, call: string) {
  s.scores[s.poss] += points;
  s.ended = 1;
  whistle(s, call, 1);
}

function turnover(s: State, call: string) {
  s.ended = 1;
  s.gain = 0;
  whistle(s, call, -1);
}

/** Moves the chains after a play that ended at `at`. */
function settle(s: State, at: number, call: string) {
  if (at >= 100) {
    s.gain = 100 - s.los;
    s.los = 100;
    return score(s, 7, 'touchdown');
  }
  const spot = clampTo(Math.round(at), 1, 99);
  s.gain = spot - s.los;
  s.los = spot;
  if (spot >= s.first) {
    s.down = 1;
    s.first = Math.min(100, spot + 10);
    if (s.left <= 1) return turnover(s, 'time');
    return whistle(s, 'first', 1);
  }
  s.down++;
  if (s.down > 4) {
    s.down = 4;
    return turnover(s, 'downs');
  }
  if (s.left <= 1) return turnover(s, 'time');
  whistle(s, call, s.gain >= 4 ? 1 : s.gain < 0 ? -1 : 0);
}

// The computer's drive in brief

function brief(s: State, plan: number, random: Random) {
  const skill = [1.3, 1.1, 1.65, 2.1][s.level[s.poss]] ?? 1.3;
  // The computer leans one way for the drive.
  const style = random.int(0, 2);
  const read = style === plan ? 0.75 : 1.1;
  let at = s.los;
  let first = s.first;
  let down = 1;
  s.path = [at];
  s.outcome = 0;
  s.look = plan;
  for (let n = MOST_PLAYS; n > 0; n--) {
    const range = at >= KICK_FROM;
    if ((down === 4 || n === 1) && range && (n === 1 || first - at > 3)) {
      s.los = at;
      if (random.next() < kickOdds(s)) s.outcome = 3;
      s.path.push(at);
      break;
    }
    const u = random.next();
    const pick = plan === 1 ? 0.08 : 0.05;
    if (u < pick) {
      s.outcome = -1;
      s.path.push(at);
      break;
    }
    let gain = u < 0.28 ? random.int(-3, 1) : 3 + random.next() * 13 * skill * read;
    if (u > 0.93) gain += 15 * skill * read;
    at = Math.round(at + gain);
    if (at >= 100) {
      s.path.push(100);
      s.outcome = 7;
      break;
    }
    s.path.push(at);
    if (at >= first) {
      down = 1;
      first = Math.min(100, at + 10);
    } else if (++down > 4) break;
  }
  s.los = s.path[0];
  s.phase = 'quick';
  s.t = 0;
}

export const BRIEF_STEP = sec(0.55);

// Snapping

function snap(s: State, random: Random) {
  s.phase = 'live';
  s.t = 0;
  const kind = PLAYS[s.play].kind;
  const edge = EDGE[kind][s.look];
  const guard = [0, -0.25, 0, 0.15][s.level[1 - s.poss]];
  s.pocket = sec([2.8, 1.4, 3.2][s.look] + random.next() * 0.6);
  // One defender loses his man, and a good call often beats a second.
  const beaten = random.int(2, 4);
  const order = random.shuffle([2, 3, 4, 5].filter((d) => d !== beaten));
  const second = random.next() < 0.35 + edge * 0.35 - guard;
  const third = random.next() < 0.1 + edge * 0.25 - guard;
  for (let d = 2; d < SIDE; d++) s.slack[d] = r2(0.8 + random.next() * 0.9 + edge * 0.3);
  s.slack[beaten] = r2(3.1 + edge * 0.8 + random.next() * 1.1 - guard * 2);
  if (second) s.slack[order[0]] = r2(2.8 + edge * 0.7 + random.next() * 1.1);
  if (third) s.slack[order[1]] = r2(2.8 + random.next());
  for (let d = 2; d < SIDE; d++) s.slack[d] = r2(clampTo(s.slack[d], 0.5, 6));
  if (kind === 'run') {
    s.ball = 2;
    s.carrier = RB;
    s.mark = [-1, -1, 9, 10, 11, 7, 8];
    // The linebacker reads the play late, unless the defense stacked the box.
    s.held[12] = sec([1.2, 1.4, 1.4][s.look] + random.next() * 0.6);
  }
}

// Movement

function go(s: State, i: number, tx: number, ty: number, speed: number, grip = 0.3) {
  const dx = tx - s.x[i];
  const dy = ty - s.y[i];
  const d = len(dx, dy);
  const v = d < 0.05 ? 0 : Math.min(speed, d * 8);
  const k = d < 0.05 ? 0 : v / d;
  push(s, i, dx * k, dy * k, grip);
}

function push(s: State, i: number, vx: number, vy: number, grip = 0.3) {
  s.vx[i] = r2(s.vx[i] + (vx - s.vx[i]) * grip);
  s.vy[i] = r2(s.vy[i] + (vy - s.vy[i]) * grip);
  s.x[i] = r2(s.x[i] + s.vx[i] * DT);
  s.y[i] = r2(clampTo(s.y[i] + s.vy[i] * DT, 0.8, WIDE - 0.8));
}

/** Where receiver `i` will be after `steps` more steps along the route. */
function ahead(s: State, i: number, steps: number): Spot {
  const route = routeOf(s, i);
  let x = s.x[i];
  let y = s.y[i];
  let left = steps * SPEED * DT;
  for (let k = s.wp[i]; k < route.length; k++) {
    const [tx, ty] = spotOf(s, s.play, i, k);
    const d = len(tx - x, ty - y);
    if (d >= left) return [x + ((tx - x) * left) / d, y + ((ty - y) * left) / d];
    left -= d;
    x = tx;
    y = ty;
  }
  return [x, y];
}

/** Where a pass to `i` would land, and after how many steps. */
export function lead(s: State, i: number): [number, number, number] {
  let n = 10;
  let at: Spot = [s.x[i], s.y[i]];
  for (let k = 0; k < 3; k++) {
    at = ahead(s, i, n);
    n = Math.max(8, Math.round((len(at[0] - s.x[QB], at[1] - s.y[QB]) / ARM) * RATE));
  }
  return [r2(at[0]), r2(at[1]), n];
}

function nearest(s: State, x: number, y: number) {
  let best = SIDE;
  let d = 1e9;
  for (let i = SIDE; i < ALL; i++) {
    const e = len(s.x[i] - x, s.y[i] - y);
    if (e < d) {
      d = e;
      best = i;
    }
  }
  return best;
}

/** Yards between receiver `i` and the nearest defender. */
export const room = (s: State, i: number) => gap(s, i, nearest(s, s.x[i], s.y[i]));

export const eligible = (s: State, i: number) => i >= 1 && i <= 4 && routeOf(s, i).length > 0;

function throwTo(s: State, i: number) {
  if (!eligible(s, i) || s.ball !== 0) return;
  const [tx, ty, n] = lead(s, i);
  s.ball = 1;
  s.target = i;
  s.fx = s.x[QB];
  s.fy = s.y[QB];
  s.tx = tx;
  s.ty = ty;
  s.air = 0;
  s.flight = n;
}

/** The chance a pass is caught with the nearest defender `sep` yards away. */
const catchOdds = (sep: number, far: number) =>
  clampTo(0.2 + (sep - 0.8) * 0.28, 0.2, 0.88) - Math.max(0, far - 14) * 0.01;

function land(s: State, random: Random) {
  const i = s.target;
  const d = nearest(s, s.tx, s.ty);
  const sep = len(s.x[d] - s.tx, s.y[d] - s.ty);
  const far = len(s.tx - s.fx, s.ty - s.fy);
  const kind = PLAYS[s.play].kind;
  // A well-chosen play finds its window more often.
  const odds = clampTo(
    catchOdds(sep, far) +
      EDGE[kind][s.look] * 0.14 +
      { run: 0, short: -0.16, mid: -0.12, deep: -0.14 }[kind],
    0.1,
    0.93,
  );
  if (len(s.x[i] - s.tx, s.y[i] - s.ty) > 3) {
    s.gain = 0;
    return settle(s, s.los, 'incomplete');
  }
  if (random.next() < odds) {
    s.ball = 2;
    s.carrier = i;
    s.ran = 0;
    s.steer = 0;
    return;
  }
  if (sep < 1.5 && random.next() < 0.16) {
    s.carrier = d;
    s.ball = 3;
    return turnover(s, 'picked');
  }
  settle(s, s.los, sep < 2.5 ? 'broken' : 'incomplete');
}

function follow(s: State, i: number, speed: number) {
  const route = routeOf(s, i);
  if (s.wp[i] >= route.length) return false;
  const [tx, ty] = spotOf(s, s.play, i, s.wp[i]);
  if (len(tx - s.x[i], ty - s.y[i]) < 0.7) s.wp[i]++;
  const dx = tx - s.x[i];
  const dy = ty - s.y[i];
  const d = len(dx, dy) || 1;
  if (s.wp[i] >= route.length && d < 0.7 && route.length && i !== s.carrier) push(s, i, 0, 0);
  else push(s, i, (dx / d) * speed, (dy / d) * speed, 0.45);
  return true;
}

/** How long a block holds, in steps. */
function holdFor(s: State, random: Random) {
  const edge = isRun(s) ? EDGE.run[s.look] : 0;
  const guard = [0, -0.2, 0, 0.12][s.level[1 - s.poss]];
  const base = isRun(s) ? 1.25 : 0.3;
  return sec(Math.max(0.3, base + edge * 0.4 - guard + random.next() * (isRun(s) ? 1.4 : 0.8)));
}

function block(s: State, i: number, random: Random) {
  let m = s.mark[i];
  if (m === -2) return push(s, i, 0, 0, 0.2);
  if (m === -1) {
    let best = isRun(s) ? 14 : 6;
    for (let d = SIDE; d < ALL; d++) {
      if (s.mark.includes(d) || d === s.mine || s.x[d] < s.x[s.carrier] - 2) continue;
      const e = gap(s, i, d);
      if (e < best) {
        best = e;
        m = d;
      }
    }
    if (m === -1) return go(s, i, s.x[i] + 3, s.y[i], 4);
    s.mark[i] = m;
  }
  if (gap(s, i, m) < (i > 4 && isRun(s) ? 3 : 1.8)) {
    s.held[m] = Math.max(s.held[m], holdFor(s, random));
    s.held[i] = s.held[m];
    s.mark[i] = -2;
    return;
  }
  go(s, i, s.x[m], s.y[m], SPEED);
}

/** A clear way forward for a carrier nobody steers. */
export function lane(s: State): number {
  const c = s.carrier;
  let best = 0;
  let top = -1e9;
  for (let k = -3; k <= 3; k++) {
    const way = k / 3;
    const px = s.x[c] + 5;
    const py = s.y[c] + way * 5;
    let v = -Math.abs(way) * 0.8;
    if (py < 3 || py > WIDE - 3) v -= 6;
    for (let d = SIDE; d < ALL; d++) {
      if (s.held[d] > 8 || s.x[d] < s.x[c] - 1) continue;
      const e = len(s.x[d] - px, s.y[d] - py);
      if (e < 8) v -= (8 - e) * 1.2;
    }
    if (v > top) {
      top = v;
      best = way;
    }
  }
  return best;
}

function juke(s: State, way: number) {
  if (s.ball !== 2 || s.juke !== 0) return;
  const c = s.carrier;
  const d = nearest(s, s.x[c] + 2, s.y[c]);
  let dir = Math.abs(way) > 0.2 ? Math.sign(way) : s.y[d] > s.y[c] ? -1 : 1;
  if (s.y[c] < 5) dir = 1;
  if (s.y[c] > WIDE - 5) dir = -1;
  s.juke = 1;
  s.jukeWay = dir;
  for (let k = SIDE; k < ALL; k++)
    if (gap(s, k, c) < 4.5) s.held[k] = Math.max(s.held[k], sec(isRun(s) ? 0.35 : 0.6));
}
const JUKE = 9;

const fieldX = (s: State, p: Pad) => s.cam + p.x / UNIT;
const fieldY = (p: Pad) => p.y / UNIT;

function carry(s: State, pad: Pad, cmd: number) {
  const c = s.carrier;
  s.ran++;
  let way = 0;
  let pace = 1;
  let steering = false;
  if (pad.pointing) {
    const dy = fieldY(pad) - s.y[c];
    way = clampTo(dy / 4, -1, 1);
    steering = true;
  } else if (pad.x !== 0 || pad.y !== 0) {
    way = pad.y;
    if (pad.x < 0) pace = 0.6;
    steering = true;
  }
  if (cmd === CMD.juke || pad.pressed) juke(s, steering ? way : 0);
  if (steering) s.steer = 1;
  const speed = CARRY * pace * (isRun(s) ? RUN_PACE : 1);
  if (s.juke > 0 && s.juke <= JUKE) {
    s.juke++;
    push(s, c, speed * 0.55, s.jukeWay * 13, 0.6);
    return;
  }
  // A run follows its path to the line unless steered hard.
  if (isRun(s) && s.x[c] < s.los + 1 && s.ran < sec(2)) {
    const hard = steering && Math.abs(way) > 0.5 && s.ran > sec(0.7);
    if (!hard && follow(s, c, speed)) return;
  }
  if (!steering) way = s.steer && !s.level[s.poss] ? 0 : lane(s) * 0.8;
  const side = way * 0.9;
  const fwd = 1 - Math.abs(way) * 0.25;
  const n = len(fwd, side);
  push(s, c, (fwd / n) * speed, (side / n) * speed, 0.3);
}

function chase(s: State, d: number, speed: number) {
  const c = s.carrier;
  const e = gap(s, d, c);
  const t = Math.min(1, e / 12) * 0.8;
  go(s, d, s.x[c] + s.vx[c] * t, s.y[c] + s.vy[c] * t, speed, 0.22);
}

function cover(s: State, d: number, i: number) {
  // Separation opens as the route develops and closes again late.
  const open = clampTo(s.t / sec(0.9), 0.3, 1) * clampTo(1.6 - (s.t - s.pocket) / sec(1.5), 0.5, 1);
  const off = s.slack[d - SIDE] * open;
  const v = len(s.vx[i], s.vy[i]);
  // Defenders play beside their man, so separation holds while the ball is in the air.
  let ux = v > 2 ? -s.vy[i] / v : 0.3;
  let uy = v > 2 ? s.vx[i] / v : 1;
  if (uy * (MID - s.y[i]) < 0) {
    ux = -ux;
    uy = -uy;
  }
  ux += s.look === 2 ? 0.6 : -0.3;
  const n = len(ux, uy) || 1;
  const [ax, ay] = ahead(s, i, 3);
  go(s, d, ax + (ux / n) * off, ay + (uy / n) * off, SPEED * 1.4, 0.4);
}

function defend(s: State, d: number) {
  const k = d - SIDE;
  const guard = [1, 0.95, 1, 1.03][s.level[1 - s.poss]];
  if (s.ball === 2) {
    // Long runs wear the carrier down.
    const from = isRun(s) ? [1.4, 1.5, 1.6][s.look] : 0;
    const late = Math.min(6, Math.max(0, s.ran - sec(from)) / sec(isRun(s) ? 0.4 : 0.3));
    const edge = isRun(s)
      ? -EDGE.run[s.look] * 1 + 1.5
      : 3.6 - EDGE[PLAYS[s.play].kind][s.look] * 0.8;
    const wake = isRun(s) ? sec([0.9, 1.2, 1.3][s.look]) : 0;
    if (s.ran < wake && k >= 2) return push(s, d, 0, 0, 0.2);
    return chase(s, d, (CHASE + late + edge) * guard * (isRun(s) ? RUN_PACE : 1));
  }
  const rushes = k < 2 || (k === 5 && s.look === 1);
  if (rushes) {
    if (s.ball === 1) return push(s, d, 0, 0, 0.2);
    const free = k === 5 ? s.t > s.pocket - sec(0.9) : s.t > s.pocket - (k ? sec(0.5) : 0);
    if (free) return go(s, d, s.x[QB], s.y[QB], 7.5 * guard);
    return go(s, d, s.los - 1.5 - (s.t / s.pocket) * 1.5, s.y[d], 1.5);
  }
  const kind = PLAYS[s.play].kind;
  const edge = EDGE[kind][s.look];
  if (
    s.ball === 1 &&
    (COVERS[k] === s.target ||
      (k === 6 && (kind === 'deep' || s.tx - s.los > 13)) ||
      len(s.x[d] - s.tx, s.y[d] - s.ty) < 4)
  ) {
    const react = k === 6 ? sec(0.4 + edge * 0.35) : sec(0.1 + s.slack[k] * 0.06) + s.flight * 0.3;
    if (s.air > react) return go(s, d, s.tx, s.ty, SPEED * 0.95 * guard);
    return push(s, d, s.vx[d], s.vy[d]);
  }
  if (k === 6) {
    // The safety shades the deepest threat.
    let deep = 2;
    for (let i = 3; i <= 4; i++) if (s.x[i] > s.x[deep]) deep = i;
    const floor = s.los + [14, 15, 16][s.look];
    const lean = [0.3, 0.5, 0.7][s.look];
    return go(
      s,
      d,
      Math.min(108, Math.max(floor, s.x[deep] + 6 + edge * 2)),
      MID + (s.y[deep] - MID) * lean,
      SPEED * 0.9,
      0.15,
    );
  }
  cover(s, d, COVERS[k]);
}

function live(s: State, off: Pad, offCmd: number, def: Pad, random: Random) {
  for (let i = 0; i < ALL; i++) if (s.held[i] > 0) s.held[i]--;

  if (s.ball === 0) {
    if (offCmd > CMD.pass && offCmd <= CMD.pass + 4) throwTo(s, offCmd - CMD.pass);
  }

  // Offense.
  for (let i = 0; i < SIDE; i++) {
    if (s.ball === 2 && i === s.carrier) carry(s, off, offCmd);
    else if (i === QB) {
      if (s.ball === 0) go(s, i, s.los - 7, s.y[i], 4);
      else push(s, i, 0, 0);
    } else if (s.ball === 2) {
      if (s.held[i] > 0) push(s, i, 0, 0);
      else block(s, i, random);
    } else if (i > 4) go(s, i, s.x[i + 2] - 1.3, s.y[i + 2], 5);
    else if (s.ball === 1 && i === s.target) {
      const left = Math.max(1, s.flight - s.air) * DT;
      push(s, i, (s.tx - s.x[i]) / left, (s.ty - s.y[i]) / left, 1);
    } else if (!follow(s, i, SPEED)) push(s, i, 0, 0);
  }

  // Defense.
  const human = !s.level[1 - s.poss];
  const steering = human && (def.pointing || def.x !== 0 || def.y !== 0);
  if (steering) s.mine = FREE;
  for (let d = SIDE; d < ALL; d++) {
    if (s.held[d] > 0) {
      push(s, d, 0, 0, 0.3);
      continue;
    }
    if (d === s.mine && steering) {
      const v = CHASE + 0.8;
      if (def.pointing) go(s, d, fieldX(s, def), fieldY(def), v);
      else {
        const n = Math.max(1, len(def.x, def.y));
        push(s, d, (def.x / n) * v, (def.y / n) * v);
      }
      continue;
    }
    defend(s, d);
  }

  // The ball.
  if (s.ball === 1) {
    s.air++;
    const u = s.air / s.flight;
    s.bx = r2(s.fx + (s.tx - s.fx) * u);
    s.by = r2(s.fy + (s.ty - s.fy) * u);
    if (s.air >= s.flight) land(s, random);
  } else {
    const c = s.carrier;
    s.bx = s.x[c];
    s.by = s.y[c];
    if (s.ball === 0) {
      for (let d = SIDE; d < ALL; d++) if (gap(s, d, QB) < REACH) return settle(s, s.x[QB], 'sack');
      if (s.t > sec(8)) return settle(s, s.los, 'incomplete');
    } else {
      if (s.x[c] >= 100) return settle(s, 100, 'touchdown');
      const safe = s.juke > 0 && s.juke <= JUKE;
      if (!safe && s.ran > 5)
        for (let d = SIDE; d < ALL; d++)
          if (s.held[d] === 0 && gap(s, d, c) < REACH) return settle(s, s.x[c] + 0.5, 'gain');
      if (s.ran > sec(14)) return settle(s, s.x[c], 'gain');
    }
  }
  const want = clampTo(Math.max(home(s), s.bx - 18), -10, 118 - SPAN);
  s.cam = r2(s.cam + (want - s.cam) * 0.12);
}

// One step

function command(s: State, raw: unknown, seat: number) {
  if (!Array.isArray(raw)) return 0;
  const level = raw[6];
  s.level[seat] = Number.isInteger(level) && level >= 0 && level <= 3 ? level : 0;
  s.quick[seat] = raw[7] === 1 ? 1 : 0;
  const n = raw[5];
  if (!Number.isInteger(n) || n < 0 || n > 1e6) return 0;
  const fresh = n !== s.counts[seat] && n !== 0;
  s.counts[seat] = n;
  return fresh && Number.isInteger(raw[4]) ? (raw[4] as number) : 0;
}

const DEAD = sec(1.5);
const SET = sec(1.1);
export const KICK = sec(1.6);

export function step(s: State, inputs: readonly unknown[], random: Random) {
  if (s.over) return;
  s.clock++;
  if (s.clock >= LENGTH - 1) {
    s.over = true;
    return;
  }
  const pads = [readPad(inputs[0], s.taps, 0), readPad(inputs[1], s.taps, 1)];
  const cmds = [command(s, inputs[0], 0), command(s, inputs[1], 1)];
  const o = s.poss;
  const d = 1 - o;
  s.t++;

  switch (s.phase) {
    case 'pick': {
      if (s.quick[d] && s.level[o] && s.left === MOST_PLAYS) {
        s.phase = 'plan';
        s.t = 0;
        return;
      }
      const look = cmds[d] - CMD.look;
      if (look >= 0 && look < LOOKS.length) {
        s.look = look;
        s.called = 1;
        lineUp(s);
      }
      let slot = cmds[o] - CMD.pick;
      if (cmds[o] === CMD.kick && canKick(s)) {
        s.phase = 'kick';
        s.t = 0;
        s.outcome = random.next() < kickOdds(s) ? 3 : 0;
        s.gain = 0;
        return;
      }
      if (s.t >= PICK_TIME) slot = 1;
      if (slot >= 0 && slot < s.menu.length) {
        s.play = s.menu[slot];
        s.phase = 'set';
        s.t = 0;
      }
      return;
    }
    case 'set':
      if (s.t >= (s.level[o] ? sec(0.6) : SET) || (s.t > 6 && pads[o].pressed)) snap(s, random);
      return;
    case 'live':
      return live(s, pads[o], cmds[o], pads[d], random);
    case 'kick': {
      const u = Math.min(1, s.t / (KICK * 0.7));
      s.bx = r2(s.los - 6 + (113 - s.los) * u);
      s.by = r2(MID + (s.outcome ? 0 : 8 * u));
      s.cam = r2(s.cam + (clampTo(s.bx - 30, s.cam, Math.max(s.cam, 118 - SPAN)) - s.cam) * 0.15);
      if (s.t >= KICK) {
        if (s.outcome) score(s, 3, 'kick');
        else turnover(s, 'miss');
      }
      return;
    }
    case 'dead':
      if (s.t >= (s.ended ? sec(2) : DEAD)) {
        if (s.ended) nextDrive(s, random);
        else nextDown(s, random);
      }
      return;
    case 'plan': {
      let plan = cmds[d] - CMD.plan;
      if (s.t >= PLAN_TIME) plan = 1;
      if (plan >= 0 && plan < LOOKS.length) brief(s, plan, random);
      return;
    }
    case 'quick': {
      const n = Math.min(s.path.length - 1, Math.floor(s.t / BRIEF_STEP));
      const u = Math.min(1, (s.t % BRIEF_STEP) / BRIEF_STEP);
      const to = s.path[Math.min(s.path.length - 1, n + 1)];
      s.bx = r2(s.path[n] + (to - s.path[n]) * u);
      if (s.t >= (s.path.length - 1) * BRIEF_STEP) {
        s.los = Math.min(99, s.path[s.path.length - 1]);
        s.first = Math.min(100, s.los + 10);
        s.gain = 0;
        s.ball = 4;
        if (s.outcome > 0) score(s, s.outcome, s.outcome === 7 ? 'touchdown' : 'kick');
        else turnover(s, s.outcome < 0 ? 'picked' : 'stopped');
      }
      return;
    }
  }
}
