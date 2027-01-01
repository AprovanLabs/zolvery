// Rules and movement of a short game of sketched football. No DOM.
import {
  alternateSides,
  clampTo,
  gapToLine,
  type Pad,
  type Random,
  readPad,
  roundTo,
  teamSeats,
  toPad,
} from 'zolvery';
import {
  ALL,
  ATTACKS,
  attackOf,
  BACK,
  BOOK,
  bend,
  bookPlay,
  COVERS,
  copyPlan,
  coverOf,
  edgeOf,
  GUARD,
  type Job,
  job,
  LINEUP,
  MID,
  NONE,
  PATH,
  type Plan,
  pack,
  QB,
  RUSH,
  SIDE,
  type Spot,
  unpack,
  WIDE,
  ZONE,
} from './plan';

export const RATE = 20;
export const LENGTH = 18_000;
const DT = 1 / RATE;
export const sec = (n: number) => Math.round(n * RATE);

export const START = 65;
export const EXTRA = 75;
const OVERTIMES = 2;
export const MOST_PLAYS = 5;
export const KICK_FROM = 72;
export const PLAN_TIME = sec(30);
export const REVEAL = sec(1.7);
export const DEAD = sec(1.5);
export const KICK = sec(1.6);

const SPEED = 8;
const CARRY = 7.6;
const CHASE = 8.2;
const REACH = 1.6;
export const ARM = 42;
export const ZONE_R = 6.5;

/**
 * Controls, then a command with a count that rises for each new one, the
 * level of a computer player, and the command's payload.
 */
export type Input = [number, number, number, number, number, number, number, string];

export const CMD = {
  /** Payload: `<down>:<packed plan>`. Shares a draft with teammates. */
  draft: 1,
  ready: 2,
  /** Payload: `<x>,<y>,<power 0-100>,<receiver>`. */
  throw: 3,
};

/**
 * A draft or ready command that also carries the ready-made play a captain
 * called for the team. `nth` rises with each call, so a later command can
 * repeat it without applying it twice.
 */
export const withCall = (cmd: number, code: number, nth: number) =>
  code < 0 ? cmd : cmd + 10 * (1 + code + 16 * (nth % 1000));

export type Phase = 'plan' | 'reveal' | 'live' | 'kick' | 'dead';

export interface State {
  phase: Phase;
  t: number;
  clock: number;
  over: boolean;
  /** The side each seat plays for. */
  team: number[];
  /** The seat that calls this down's play for the offense and the defense. */
  lead: number[];
  /** The seat that plans for each player. */
  own: number[];
  /** Downs each side has played on offense and on defense, to pass the call around. */
  turns: number[];
  /** The ready-made play each captain last called, and the players sketched by hand. */
  called: number[];
  drawn: number[];
  scores: number[];
  each: number;
  drive: number;
  poss: number;
  /** Counts downs, so a late plan can't land on the next one. */
  n: number;
  los: number;
  /** Where the play under way began. */
  snap: number;
  first: number;
  down: number;
  left: number;
  /** Packed plans of the offense and the defense. */
  plans: string[];
  ready: number[];
  /** The player each seat controls, or -1. */
  ctrl: number[];
  /** Whether each seat has taken the controls this play. */
  took: number[];
  used: number[];
  atk: number;
  cov: number;
  edge: number;
  /** Recent calls of each side, newest last, for reading habits. */
  past: number[][];
  x: number[];
  y: number[];
  vx: number[];
  vy: number[];
  /** Next corner of a route, or steps left in a defender's dive. */
  wp: number[];
  held: number[];
  mark: number[];
  /** Yards of separation each defender gives up. */
  slack: number[];
  pocket: number;
  /** 0 in the pocket, 1 in the air, 2 carried, 3 intercepted. */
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
  /** 0 lob, 1 spiral, 2 bullet. */
  arc: number;
  ran: number;
  dash: number;
  dashWay: number;
  /** A receiver calling for the ball. */
  want: number;
  call: string;
  gain: number;
  mood: number;
  ended: number;
  outcome: number;
  taps: number[];
  counts: number[];
  level: number[];
  luck: number;
  /** Fixed for the match, so each computer has its own habits. */
  style: number;
  /** Present when each person keeps one position all game. */
  fixed?: 1;
}

const r2 = (v: number) => roundTo(v, 2);
const r1 = (v: number) => roundTo(v, 1);
const len = (x: number, y: number) => Math.sqrt(x * x + y * y);
export const gap = (s: State, a: number, b: number) => len(s.x[a] - s.x[b], s.y[a] - s.y[b]);
const zeros = (n: number, v = 0) => Array.from({ length: n }, () => v);

export const input = (
  pad: Partial<Pad> & { taps?: number },
  cmd = 0,
  count = 0,
  level = 0,
  body = '',
): Input => {
  const p = toPad(pad);
  return [p[0], p[1], p[2], p[3], cmd, count, level, body];
};

// Teams

export const mates = (s: State, side: number) => teamSeats(side, s.team.length, s.team);
export const attacking = (s: State, seat: number) => s.team[seat] === s.poss;
export const base = (s: State, seat: number) => (attacking(s, seat) ? 0 : SIDE);
/** Whether anyone on `side` is a person. */
export const human = (s: State, side: number) => mates(s, side).some((i) => !s.level[i]);
/** The seat that calls runs and kicks and sets the team's play this down. */
export const captain = (s: State, side: number) => s.lead[side === s.poss ? 0 : 1];

/** Who plans for whom, captain first, by the number of people on a side. */
const SHARES = [
  [
    [[0, 1, 2, 3, 4]],
    [
      [0, 1, 4],
      [2, 3],
    ],
    [[0, 1], [2, 4], [3]],
  ],
  [
    [[4, 2, 3, 1, 0]],
    [
      [4, 1, 0],
      [2, 3],
    ],
    [[4, 0], [2, 1], [3]],
  ],
];

/** Hands out this down's players. People plan for the computer players on their side. */
function deal(s: State) {
  for (let k = 0; k < 2; k++) {
    const side = k ? 1 - s.poss : s.poss;
    const all = mates(s, side);
    const people = all.filter((i) => !s.level[i]);
    const crew = people.length ? people : all;
    const first = s.fixed ? 0 : s.turns[side * 2 + k] % crew.length;
    const order = crew.map((_, i) => crew[(first + i) % crew.length]);
    s.lead[k] = order[0];
    const shares = SHARES[k][Math.min(order.length, 3) - 1];
    shares.forEach((list, i) => {
      for (const p of list) s.own[k * SIDE + p] = order[i];
    });
  }
}

/** The players of their side that `seat` plans for, as a bit mask. */
export function share(s: State, seat: number) {
  const b = base(s, seat);
  let mask = 0;
  for (let i = 0; i < SIDE; i++) if (s.own[b + i] === seat) mask |= 1 << i;
  return mask;
}
export const owns = (s: State, seat: number, p: number) => s.own[base(s, seat) + p] === seat;
/** Whether `seat` shares the sketching with teammates. */
export const shared = (s: State, seat: number) => share(s, seat) !== 31;

// The match

const drives = (s: State) => s.each * 2;
export const overtime = (s: State) => s.drive > drives(s);
const roundEnd = (s: State) => (overtime(s) ? s.drive + (s.drive % 2) : drives(s));
function count(side: number, from: number, to: number) {
  let n = 0;
  for (let d = from; d <= to; d++) if ((d - 1) % 2 === side) n++;
  return n;
}
export const drivesLeft = (s: State, side: number) => count(side, s.drive, roundEnd(s));
export const lastChance = (s: State) => s.down >= 4 || s.left <= 1;
export const canKick = (s: State) => s.los >= KICK_FROM && lastChance(s);
export const kickLength = (s: State) => 100 - s.los + 17;
export const kickOdds = (s: State) => clampTo(1.3 - kickLength(s) / 75, 0.45, 0.97);
export const toGo = (s: State) => s.first - s.los;

// Plans are read many times a step. This cache only saves work.
const seen = ['', ''];
const read: Plan[] = [];
export function planOf(s: State, k: number): Plan {
  if (seen[k] !== s.plans[k] || !read[k]) {
    seen[k] = s.plans[k];
    read[k] = unpack(s.plans[k])!.plan;
  }
  return read[k];
}
export const jobOf = (s: State, i: number): Job => planOf(s, i < SIDE ? 0 : 1).jobs[i % SIDE];
export const isRun = (s: State) => planOf(s, 0).run > 0;
export const eligible = (s: State, i: number) => i > 0 && i < SIDE && jobOf(s, i).kind === PATH;
export const spotAt = (s: State, p: Spot): Spot => [Math.min(s.snap + p[0], 108), p[1]];

/** The player a seat controls on `p` unless it picks another. */
export function usual(s: State, seat: number, p: Plan) {
  const k = attacking(s, seat) ? 0 : 1;
  const mine = SHARES[k][0][0].filter((i) => owns(s, seat, i));
  if (s.fixed) return mine[0] ?? -1;
  if (k || mine[0] === QB) return mine[0] ?? -1;
  if (p.run) return mine.includes(p.run) ? p.run : mine[0];
  return mine.find((i) => p.jobs[i].kind === PATH) ?? mine[0] ?? -1;
}

/** The sketch a seat starts the down with. */
export function opening(s: State, seat: number): Plan {
  const p = copyPlan(planOf(s, attacking(s, seat) ? 0 : 1));
  p.ctrl = usual(s, seat, p);
  return p;
}

function lineUp(s: State) {
  for (let i = 0; i < ALL; i++) {
    s.x[i] = Math.min(s.snap + LINEUP[i][0], 107);
    s.y[i] = LINEUP[i][1];
  }
  s.vx = zeros(ALL);
  s.vy = zeros(ALL);
  s.wp = zeros(ALL);
  s.held = zeros(ALL);
  s.mark = zeros(SIDE, -1);
  s.slack = zeros(SIDE);
  s.ball = 0;
  s.carrier = QB;
  s.target = -1;
  s.want = -1;
  s.bx = s.x[QB];
  s.by = s.y[QB];
  s.air = s.flight = s.ran = s.dash = s.dashWay = s.arc = 0;
}

function nextDown(s: State, random: Random) {
  s.phase = 'plan';
  s.t = 0;
  s.n++;
  s.snap = s.los;
  s.luck = random.int(0, 9999);
  const seats = s.team.length;
  s.ready = zeros(seats);
  s.ctrl = zeros(seats, -1);
  s.took = zeros(seats);
  s.used = zeros(seats);
  deal(s);
  s.called = [0, 0];
  s.drawn = [0, 0];
  const a = copyPlan(random.pick(BOOK[s.n % 2 ? 'quick' : 'deep']));
  const c = copyPlan(random.pick(BOOK[s.n % 2 ? 'man' : 'zone']));
  s.plans = [pack(a), pack(c)];
  s.call = '';
  s.gain = 0;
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
  nextDown(s, random);
}

export function start(each: number, random: Random, seats = 2, fixed = false): State {
  const s: State = {
    phase: 'plan',
    t: 0,
    clock: 0,
    over: false,
    team: alternateSides(seats),
    lead: [0, 1],
    own: zeros(ALL),
    turns: zeros(4),
    called: [0, 0],
    drawn: [0, 0],
    scores: [0, 0],
    each,
    drive: 0,
    poss: 0,
    n: 0,
    los: START,
    snap: START,
    first: START + 10,
    down: 1,
    left: MOST_PLAYS,
    plans: ['', ''],
    ready: [],
    ctrl: [],
    took: [],
    used: [],
    atk: 0,
    cov: 0,
    edge: 0,
    past: [[], [], [], []],
    x: zeros(ALL),
    y: zeros(ALL),
    vx: [],
    vy: [],
    wp: [],
    held: [],
    mark: [],
    slack: [],
    pocket: 0,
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
    arc: 0,
    ran: 0,
    dash: 0,
    dashWay: 0,
    want: -1,
    call: '',
    gain: 0,
    mood: 0,
    ended: 0,
    outcome: 0,
    taps: zeros(seats),
    counts: zeros(seats),
    level: zeros(seats),
    luck: 0,
    style: random.int(0, 9999),
  };
  if (fixed) s.fixed = 1;
  nextDrive(s, random);
  return s;
}

// Taking in plans

function setJob(p: Plan, off: boolean, i: number, j: Job) {
  if (off) p.jobs[i] = i > QB && j.kind === PATH ? j : job();
  else if (j.kind === RUSH) p.jobs[i] = job(RUSH, [LINEUP[QB]]);
  else if (j.kind === GUARD) p.jobs[i] = job(GUARD, [LINEUP[j.on]], j.on);
  else if (j.kind === ZONE) p.jobs[i] = job(ZONE, [[Math.max(2, j.pts[0][0]), j.pts[0][1]]]);
}

/** The players a captain's call may change: all but those teammates sketched or locked in. */
export function callable(s: State, seat: number) {
  const k = attacking(s, seat) ? 0 : 1;
  let mask = 0;
  for (let i = 0; i < SIDE; i++) {
    const o = s.own[k * SIDE + i];
    if (o === seat || (!(s.drawn[k] & (1 << i)) && (!s.ready[o] || s.level[o]))) mask |= 1 << i;
  }
  return mask;
}

/** Lays a ready-made play over the players in `mask`. */
export function lay(p: Plan, from: Plan, mask: number, off: boolean) {
  for (let i = 0; i < SIDE; i++) if (mask & (1 << i)) setJob(p, off, i, from.jobs[i]);
  if (off) p.run = from.run;
}

function take(s: State, seat: number, body: string, lock: boolean, call: number) {
  if (s.ready[seat]) return;
  const cut = body.indexOf(':');
  if (cut < 1 || Number(body.slice(0, cut)) !== s.n) return;
  const got = unpack(body.slice(cut + 1));
  if (!got) return;
  const off = attacking(s, seat);
  const k = off ? 0 : 1;
  const p = copyPlan(planOf(s, k));
  if (s.level[seat] && human(s, s.team[seat])) {
    // Alongside people, a computer leaves the play to them.
    if (lock) s.ready[seat] = 1;
    return;
  }
  const boss = s.lead[k] === seat;
  if (call && boss && call !== s.called[k]) {
    const from = bookPlay(off, (call - 1) % 16);
    if (from) {
      lay(p, from, callable(s, seat), off);
      s.called[k] = call;
      s.drawn[k] &= ~share(s, seat);
    }
  }
  const mine = share(s, seat) & got.mask;
  for (let i = 0; i < SIDE; i++) if (mine & (1 << i)) setJob(p, off, i, got.plan.jobs[i]);
  s.drawn[k] |= mine;
  if (off) {
    if (boss) {
      // A captain's empty draft leaves the call's run alone.
      if (mine & (1 << BACK) || !shared(s, seat)) p.run = got.plan.run;
      p.kick = got.plan.kick && canKick(s);
    }
    if (p.run && p.jobs[p.run].kind !== PATH) p.run = 0;
  }
  s.plans[k] = pack(p);
  const c = s.fixed ? usual(s, seat, p) : got.plan.ctrl;
  s.ctrl[seat] = c >= 0 && owns(s, seat, c) ? base(s, seat) + c : -1;
  // While planning, marks that this seat has shared a draft.
  s.took[seat] = 1;
  if (lock) s.ready[seat] = 1;
}

/** A plan for `seat` to send. `mask` limits it to the players that seat changed. */
export const planBody = (s: State, seat: number, p: Plan, mask = 31) =>
  `${s.n}:${pack(p, share(s, seat) & mask)}`;

function remember(list: number[], v: number) {
  list.push(v);
  if (list.length > 4) list.shift();
}
/** Calls a side made lately on offense or defense. */
export const history = (s: State, side: number, offense: boolean) =>
  s.past[side * 2 + (offense ? 0 : 1)];

function reveal(s: State, random: Random) {
  s.turns[s.poss * 2]++;
  s.turns[(1 - s.poss) * 2 + 1]++;
  const a = copyPlan(planOf(s, 0));
  const c = planOf(s, 1);
  s.team.forEach((_, seat) => {
    if (s.level[seat]) s.ctrl[seat] = -1;
    else if (!s.took[seat]) {
      const o = opening(s, seat);
      if (o.ctrl >= 0) s.ctrl[seat] = base(s, seat) + o.ctrl;
    }
    s.took[seat] = 0;
  });
  if (a.kick && canKick(s)) {
    s.phase = 'kick';
    s.t = 0;
    s.outcome = random.next() < kickOdds(s) ? 3 : 0;
    return;
  }
  // Somebody has to go out for a pass.
  if (!a.run && !a.jobs.some((j) => j.kind === PATH)) {
    a.jobs[2] = job(PATH, [[6, 8]]);
    a.jobs[3] = job(PATH, [[6, 28]]);
    s.plans[0] = pack(a);
  }
  // Someone who keeps one receiver always runs a route.
  if (!a.run && s.fixed)
    for (const c of s.ctrl)
      if (c > QB && c < SIDE && a.jobs[c].kind !== PATH) {
        a.jobs[c] = job(PATH, [[8, LINEUP[c][1]]]);
        s.plans[0] = pack(a);
      }
  // A teammate left on a blocker moves to one of their receivers.
  if (!a.run && !s.fixed)
    for (const seat of mates(s, s.poss)) {
      const c = s.ctrl[seat];
      if (c > QB && shared(s, seat) && a.jobs[c].kind !== PATH) s.ctrl[seat] = usual(s, seat, a);
    }
  const atk = attackOf(a);
  const cov = coverOf(c);
  s.atk = ATTACKS.indexOf(atk);
  s.cov = COVERS.indexOf(cov);
  s.edge = edgeOf(atk, cov);
  remember(history(s, s.poss, true), s.atk);
  remember(history(s, 1 - s.poss, false), s.cov);
  s.phase = 'reveal';
  s.t = 0;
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

// Snapping

/** Skill of the side's computer help: 0 for people, 1 to 3 for computers. */
const levelOf = (s: State, side: number) => (human(s, side) ? 0 : (s.level[captain(s, side)] ?? 0));
const SKILL = [0, -0.05, 0, 0.12];

function snap(s: State, random: Random) {
  s.phase = 'live';
  s.t = 0;
  const a = planOf(s, 0);
  const c = planOf(s, 1);
  const rushers = c.jobs.filter((j) => j.kind === RUSH).length;
  const blockers = a.jobs.filter((j, i) => i > 0 && j.kind === NONE).length;
  const help = SKILL[levelOf(s, s.poss)] - SKILL[levelOf(s, 1 - s.poss)];
  const time = 4.2 - Math.min(2, Math.max(0, rushers - 1)) * 0.8 + Math.min(2, blockers) * 0.3;
  s.pocket = sec(
    clampTo(time + s.edge * 0.6 + (rushers ? 0 : 1.5) + random.next() * 0.5, 2.3, 5.8),
  );

  const luck = random.int(1, 4);
  for (let d = 0; d < SIDE; d++) {
    const j = c.jobs[d];
    let v = 1 + random.next() * 0.9 + s.edge * 0.8 + help * 1.2;
    if (j.kind === GUARD) {
      // A sharp cut shakes a defender in man coverage.
      v += Math.min(1, bend(LINEUP[j.on], a.jobs[j.on].pts)) * 0.7;
      if (j.on === luck) v += 1.1;
      if (c.jobs.filter((o) => o.kind === GUARD && o.on === j.on).length > 1) v -= 0.8;
    }
    s.slack[d] = r1(clampTo(v, 0.5, 6));
  }
  if (a.run) {
    s.ball = 2;
    s.carrier = a.run;
    for (let d = 0; d < SIDE; d++) {
      const j = c.jobs[d];
      const late = (j.kind === RUSH ? 1.8 : 1.7) + s.edge * 0.55;
      s.held[SIDE + d] = sec(Math.max(0.3, late + random.next() * 0.5 + help));
    }
  }
  handOver(s);
}

const seatOf = (s: State, i: number) => s.ctrl.indexOf(i);

/** Whoever threw, or plays alone, takes the carrier unless a teammate has them. */
function handOver(s: State) {
  if (s.ball !== 2) return;
  let q = seatOf(s, s.carrier);
  if (q < 0) {
    if (s.fixed) return;
    const active = (i: number) => s.ctrl[i] >= 0;
    const owner = s.own[s.carrier];
    q = seatOf(s, QB);
    if (shared(s, owner)) {
      if (active(owner)) q = owner;
      else if (q < 0) q = mates(s, s.poss).find(active) ?? -1;
    } else if (q < 0 && active(owner)) q = owner;
    if (q < 0) return;
    s.ctrl[q] = s.carrier;
  }
  s.took[q] = 0;
  s.used[q] = 0;
}

// Movement

function push(s: State, i: number, vx: number, vy: number, grip = 0.4) {
  s.vx[i] = r1(s.vx[i] + (vx - s.vx[i]) * grip);
  s.vy[i] = r1(s.vy[i] + (vy - s.vy[i]) * grip);
  s.x[i] = r2(Math.min(109, s.x[i] + s.vx[i] * DT));
  s.y[i] = r2(clampTo(s.y[i] + s.vy[i] * DT, 1, WIDE - 1));
}
function go(s: State, i: number, tx: number, ty: number, speed: number, grip = 0.4) {
  const dx = tx - s.x[i];
  const dy = ty - s.y[i];
  const d = len(dx, dy);
  const k = d < 0.05 ? 0 : Math.min(speed, d * 6) / d;
  push(s, i, dx * k, dy * k, grip);
}

function follow(s: State, i: number, speed: number) {
  const pts = jobOf(s, i).pts;
  while (s.wp[i] < pts.length) {
    const [tx, ty] = spotAt(s, pts[s.wp[i]]);
    const dx = tx - s.x[i];
    const dy = ty - s.y[i];
    const d = len(dx, dy);
    if (d < 0.8) {
      s.wp[i]++;
      continue;
    }
    push(s, i, (dx / d) * speed, (dy / d) * speed, 0.55);
    return true;
  }
  return false;
}

const steered = (s: State, i: number) => {
  const seat = seatOf(s, i);
  return seat >= 0 && s.took[seat] === 1;
};

/** Where receiver `i` will be after `steps` more steps. */
function ahead(s: State, i: number, steps: number): Spot {
  let x = s.x[i];
  let y = s.y[i];
  if (steered(s, i)) {
    const t = Math.min(steps, 14) * DT;
    return [Math.min(108, x + s.vx[i] * t), clampTo(y + s.vy[i] * t, 1.5, WIDE - 1.5)];
  }
  const pts = jobOf(s, i).pts;
  let left = steps * SPEED * DT;
  for (let k = s.wp[i]; k < pts.length; k++) {
    const [tx, ty] = spotAt(s, pts[k]);
    const d = len(tx - x, ty - y);
    if (d >= left) return [x + ((tx - x) * left) / d, y + ((ty - y) * left) / d];
    left -= d;
    x = tx;
    y = ty;
  }
  return [x, y];
}

// Throwing

/** Milliseconds a throw takes to charge fully. Power runs from 0 to 100. */
export const CHARGE = 750;
export const SWEET = [40, 80];
export const ARCS = ['Lob', 'Spiral', 'Bullet'];
export const arcOf = (power: number) => (power < SWEET[0] ? 0 : power <= SWEET[1] ? 1 : 2);
const PACE = [20, 30, 42];

export const flightOf = (far: number, arc: number) =>
  Math.max(arc === 0 ? 12 : 6, Math.round((far / PACE[arc]) * RATE) + (arc === 0 ? 4 : 0));

/** Where a pass to `i` should land, and after how many steps. */
export function lead(s: State, i: number, arc = 1): [number, number, number] {
  let n = 10;
  let at: Spot = [s.x[i], s.y[i]];
  for (let k = 0; k < 3; k++) {
    at = ahead(s, i, n);
    n = flightOf(len(at[0] - s.x[QB], at[1] - s.y[QB]), arc);
  }
  return [r2(at[0]), r2(at[1]), n];
}

/** The receiver best placed to reach a throw at (x, y), and how far off they are. */
export function catcher(s: State, x: number, y: number, arc: number): [number, number] {
  let best = -1;
  let near = 1e9;
  for (let i = 1; i < SIDE; i++) {
    if (!eligible(s, i)) continue;
    const [lx, ly] = lead(s, i, arc);
    const d = Math.min(len(lx - x, ly - y), len(s.x[i] - x, s.y[i] - y));
    if (d < near) {
      near = d;
      best = i;
    }
  }
  return [best, near];
}
/** How near a receiver a throw must land to find their stride. */
export const MAGNET = 4.5;

/** Where a throw at (x, y) will go: [x, y, steps, receiver or -1]. */
export function aimAt(
  s: State,
  x: number,
  y: number,
  arc: number,
  to = -1,
): [number, number, number, number] {
  let dx = x - s.x[QB];
  let dy = y - s.y[QB];
  const far = len(dx, dy);
  if (far > ARM) {
    dx *= ARM / far;
    dy *= ARM / far;
    x = s.x[QB] + dx;
    y = s.y[QB] + dy;
  }
  x = Math.min(109, x);
  y = clampTo(y, 1, WIDE - 1);
  let n = flightOf(len(dx, dy), arc);
  if (!eligible(s, to)) to = catcher(s, x, y, arc)[0];
  if (to > 0) {
    const [lx, ly, ln] = lead(s, to, arc);
    const off = Math.min(len(lx - x, ly - y), len(s.x[to] - x, s.y[to] - y));
    // A throw near a receiver finds their stride. One into space makes them chase it.
    if (off < MAGNET) return [lx, ly, ln, to];
    const reach = len(s.x[to] - x, s.y[to] - y);
    if (arc === 0) n = Math.max(n, Math.min(n + 12, Math.ceil((reach / 10) * RATE)));
    if (reach > 2 + n * DT * 11) to = -1;
  }
  return [r2(x), r2(y), n, to];
}

/** The defender standing in the lane of a flat throw, or -1. */
function inLane(s: State, x: number, y: number, wide: number) {
  const a = { x: s.x[QB], y: s.y[QB] };
  const far = len(x - a.x, y - a.y);
  if (far < 10) return -1;
  const along = (k: number) => ({ x: a.x + ((x - a.x) * k) / far, y: a.y + ((y - a.y) * k) / far });
  const from = along(5);
  const to = along(far - 4);
  for (let d = SIDE; d < ALL; d++) {
    if (s.held[d] > 0 || jobOf(s, d).kind === RUSH) continue;
    if (gapToLine({ x: s.x[d], y: s.y[d] }, from, to) < wide) return d;
  }
  return -1;
}

export const throwBody = (x: number, y: number, power: number, to = -1) =>
  `${r1(x)},${r1(y)},${Math.round(clampTo(power, 0, 100))},${to}`;

/** Whether a defender in the lane gets a hand on this throw. */
export const blocked = (s: State, x: number, y: number, arc: number) =>
  arc === 2 ? inLane(s, x, y, 1.5) : -1;

function release(s: State, ax: number, ay: number, arc: number, pick: number) {
  if (s.ball !== 0) return;
  const [x, y, n, to] = aimAt(s, ax, ay, arc, pick);
  s.ball = 1;
  s.target = to;
  s.arc = arc;
  s.fx = s.x[QB];
  s.fy = s.y[QB];
  s.tx = r2(x);
  s.ty = r2(y);
  s.air = 0;
  s.flight = n;
  const d = blocked(s, x, y, arc);
  if (d >= 0) {
    s.target = -d - 1;
    s.tx = s.x[d];
    s.ty = s.y[d];
    s.flight = flightOf(len(s.tx - s.fx, s.ty - s.fy), arc);
  }
}

function nearest(s: State, x: number, y: number) {
  let best = SIDE;
  let d = 1e9;
  for (let i = SIDE; i < ALL; i++) {
    const e = len(s.x[i] - x, s.y[i] - y) + (s.held[i] > 0 ? 4 : 0);
    if (e < d) {
      d = e;
      best = i;
    }
  }
  return best;
}
/** Yards between receiver `i` and the nearest defender. */
export const room = (s: State, i: number) => gap(s, i, nearest(s, s.x[i], s.y[i]));

/** How a matchup shifts the chance of a catch, by attack and cover. */
const WINDOW = [
  [0, 0, 0],
  [0, 0.22, -0.25],
  [-0.22, 0.45, -0.18],
];
/** How much faster defenders close after a catch. */
const CLOSE = [
  [0, 0, 0],
  [2, 3.5, 7],
  [7, 2, 6.5],
];

/** The chance a pass is caught. */
export function odds(s: State, sep: number, far: number, arc: number) {
  const help = SKILL[levelOf(s, s.poss)] - SKILL[levelOf(s, 1 - s.poss)];
  const open = clampTo(0.2 + (sep - 0.8) * 0.2, 0.15, 0.85);
  return clampTo(
    open +
      WINDOW[s.atk][s.cov] -
      Math.max(0, far - 16) * 0.01 +
      [-0.04, 0.1, 0.04][arc] +
      help * 0.15,
    0.08,
    0.96,
  );
}

function pick(s: State, d: number) {
  s.carrier = d;
  s.ball = 3;
  turnover(s, 'picked');
}

function land(s: State, random: Random) {
  const i = s.target;
  if (i < -1) {
    if (random.next() < 0.25) return pick(s, -i - 1);
    return settle(s, s.los, 'tipped');
  }
  const d = nearest(s, s.tx, s.ty);
  const sep = len(s.x[d] - s.tx, s.y[d] - s.ty);
  if (i < 0 || len(s.x[i] - s.tx, s.y[i] - s.ty) > 3) {
    if (sep < 1.8 && random.next() < 0.35) return pick(s, d);
    return settle(s, s.los, 'incomplete');
  }
  const far = len(s.tx - s.fx, s.ty - s.fy);
  if (random.next() < odds(s, sep, far, s.arc)) {
    s.ball = 2;
    s.carrier = i;
    s.ran = 0;
    s.took = s.took.map((v, k) => (attacking(s, k) ? 0 : v));
    handOver(s);
    return;
  }
  if (sep < 2 && random.next() < [0.09, 0.07, 0.04][s.edge + 1]) return pick(s, d);
  settle(s, s.los, sep < 3 ? 'broken' : 'incomplete');
}

/** The computer's read of the field when nobody holds the passer. */
function autoThrow(s: State, random: Random) {
  const lvl = levelOf(s, s.poss);
  const noise = [2.5, 5, 3, 1.5][lvl];
  const wait = [0.9, 1.2, 1, 0.9][lvl] + (s.atk === 2 ? 0.6 : 0);
  if (s.t < sec(wait) || s.t % 3) return;
  let best = -1;
  let top = -99;
  let arc = 1;
  for (let i = 1; i < SIDE; i++) {
    if (!eligible(s, i)) continue;
    const [tx, ty, f] = lead(s, i, 1);
    let open = Math.min(room(s, i), 7);
    for (let d = SIDE; d < ALL; d++) {
      if (jobOf(s, d).kind !== ZONE) continue;
      open = Math.min(open, Math.max(0, len(s.x[d] - tx, s.y[d] - ty) - f * DT * 5));
    }
    const gain = tx - s.snap;
    let v = open * 2 + gain * 0.28 + (random.next() - 0.5) * noise;
    if (gain >= toGo(s)) v += 2;
    if (gain < 2) v -= 4;
    if (s.want === i) v += 8;
    else if ((s.team.length > 2 || s.fixed) && seatOf(s, i) >= 0) v += 3;
    if (v > top) {
      top = v;
      best = i;
      arc = lvl === 1 ? (s.luck % 2 ? 0 : 2) : lvl === 2 && s.luck % 3 ? 2 : lvl === 2 ? 0 : 1;
      if (blocked(s, tx, ty, arc) >= 0) arc = 0;
    }
  }
  const hurried = s.t > s.pocket - sec(0.2);
  if (best > 0 && (top > 12 - (1.5 * s.t) / RATE || hurried)) {
    const [tx, ty] = lead(s, best, arc);
    release(s, tx, ty, arc, best);
  }
}

// Running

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
      if (s.held[d] > 6 || s.x[d] < s.x[c] - 1) continue;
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

const DASH = 7;
function juke(s: State, way: number) {
  if (s.dash) return;
  const c = s.carrier;
  const d = nearest(s, s.x[c], s.y[c]);
  let dir = Math.abs(way) > 0.2 ? Math.sign(way) : s.y[d] > s.y[c] ? -1 : 1;
  if (s.y[c] < 5) dir = 1;
  if (s.y[c] > WIDE - 5) dir = -1;
  s.dash = 1;
  s.dashWay = dir;
  for (let k = SIDE; k < ALL; k++)
    if (gap(s, k, c) < 4.5) s.held[k] = Math.max(s.held[k], sec(0.5));
}

const pushing = (p: Pad) => p.pointing || p.x !== 0 || p.y !== 0;

function carry(s: State, pad: Pad | null, act: boolean) {
  const c = s.carrier;
  s.ran++;
  const seat = seatOf(s, c);
  let way = 0;
  const steering = !!pad && pushing(pad);
  if (pad && steering) {
    way = pad.pointing ? clampTo((pad.y - s.y[c]) / 4, -1, 1) : pad.y;
    s.took[seat] = 1;
  }
  if (act) juke(s, way);
  const speed = CARRY * (isRun(s) ? 0.85 : 1);
  if (s.dash > 0 && s.dash <= DASH) {
    s.dash++;
    return push(s, c, speed * 0.6, s.dashWay * 12, 0.7);
  }
  if (isRun(s) && !(steering && s.ran > sec(0.5)) && follow(s, c, speed)) return;
  if (!steering) {
    way = lane(s) * 0.8;
    if (seat < 0 && !s.dash) {
      const d = nearest(s, s.x[c], s.y[c]);
      const often = [6, 2, 5, 9][levelOf(s, s.poss)];
      if (gap(s, c, d) < 3 && s.held[d] === 0 && s.luck % 10 < often) juke(s, way);
    }
  }
  const side = way * 0.9;
  const fwd = 1 - Math.abs(way) * 0.25;
  const n = len(fwd, side);
  push(s, c, (fwd / n) * speed, (side / n) * speed, 0.4);
}

function block(s: State, i: number, random: Random) {
  let m = s.mark[i];
  if (m === -2) return push(s, i, 0, 0, 0.3);
  const run = isRun(s);
  if (m === -1) {
    let best = run ? 14 : 7;
    for (let d = SIDE; d < ALL; d++) {
      if (s.mark.includes(d) || s.x[d] < s.x[s.carrier] - 2) continue;
      const e = gap(s, i, d);
      if (e < best) {
        best = e;
        m = d;
      }
    }
    if (m === -1) return go(s, i, s.x[i] + 3, s.y[i], 4);
    s.mark[i] = m;
  }
  if (gap(s, i, m) < 2) {
    const t = run ? 1.2 + s.edge * 0.5 + random.next() : 0.2 + random.next() * 0.4;
    s.held[m] = Math.max(s.held[m], sec(Math.max(0.3, t)));
    s.held[i] = s.held[m];
    s.mark[i] = -2;
    return;
  }
  go(s, i, s.x[m], s.y[m], SPEED);
}

function steer(s: State, i: number, pad: Pad, v: number) {
  if (pad.pointing) return go(s, i, pad.x, pad.y, v);
  const n = Math.max(1, len(pad.x, pad.y));
  push(s, i, (pad.x / n) * v, (pad.y / n) * v, 0.5);
}

function offense(s: State, i: number, pads: Pad[], acts: boolean[], random: Random) {
  const seat = seatOf(s, i);
  const pad = seat >= 0 ? pads[seat] : null;
  const act = seat >= 0 && acts[seat];
  if (s.ball === 2 && i === s.carrier) return carry(s, pad, act);
  if (i === QB) {
    if (s.ball === 0) return go(s, i, s.snap - 7, s.y[i], 3);
    return push(s, i, 0, 0);
  }
  if (s.held[i] > 0) return push(s, i, 0, 0);
  if (s.ball === 2) {
    if (pad && pushing(pad) && s.mark[i] !== -2 && (mates(s, s.poss).length > 1 || s.fixed)) {
      // A teammate without the ball steers into a defender to block them.
      const d = nearest(s, s.x[i], s.y[i]);
      if (gap(s, i, d) < 2) {
        s.mark[i] = d;
        return block(s, i, random);
      }
      return steer(s, i, pad, SPEED);
    }
    return block(s, i, random);
  }
  if (!eligible(s, i)) {
    if (pad && pushing(pad)) return steer(s, i, pad, SPEED);
    // Picks up the nearest rusher.
    let m = -1;
    let near = 12;
    for (let d = SIDE; d < ALL; d++)
      if (jobOf(s, d).kind === RUSH && gap(s, i, d) < near) {
        near = gap(s, i, d);
        m = d;
      }
    if (m < 0) return go(s, i, s.snap - 3, MID + (s.y[i] - MID) * 0.6, 5);
    return go(s, i, s.x[m] + (s.x[QB] - s.x[m]) * 0.3, s.y[m] + (s.y[QB] - s.y[m]) * 0.3, 6);
  }
  if (s.ball === 1 && i === s.target) {
    const left = Math.max(1, s.flight - s.air) * DT;
    const vx = (s.tx - s.x[i]) / left;
    const vy = (s.ty - s.y[i]) / left;
    const k = Math.min(1, 13 / (len(vx, vy) || 1));
    return push(s, i, vx * k, vy * k, 1);
  }
  if (act) {
    // A burst to get open, calling for the ball.
    s.want = i;
    for (let d = SIDE; d < ALL; d++)
      if (gap(s, i, d) < 5) {
        s.slack[d - SIDE] = r1(Math.min(7, s.slack[d - SIDE] + 1.5));
        s.held[d] = Math.max(s.held[d], 5);
      }
  }
  if (pad && pushing(pad)) {
    s.took[seat] = 1;
    return steer(s, i, pad, SPEED * 1.05);
  }
  if (steered(s, i)) return push(s, i, 0, 0);
  if (!follow(s, i, SPEED)) push(s, i, 0, 0);
}

// Defense

function chase(s: State, d: number, speed: number) {
  const c = s.carrier;
  const t = Math.min(1, gap(s, d, c) / 12) * 0.8;
  go(s, d, s.x[c] + s.vx[c] * t, s.y[c] + s.vy[c] * t, speed, 0.3);
}

function shadow(s: State, d: number, i: number, off: number, speed: number) {
  const v = len(s.vx[i], s.vy[i]);
  let ux = v > 2 ? -s.vy[i] / v : 0.5;
  let uy = v > 2 ? s.vx[i] / v : 1;
  if (uy * (MID - s.y[i]) < 0) {
    ux = -ux;
    uy = -uy;
  }
  const n = len(ux, uy) || 1;
  const [ax, ay] = ahead(s, i, 2);
  go(s, d, ax + (ux / n) * off, ay + (uy / n) * off, speed, 0.5);
}

/** The receiver a zone defender watches. */
function threat(s: State, zx: number, zy: number) {
  let best = -1;
  let top = -1e9;
  for (let i = 1; i < SIDE; i++) {
    if (!eligible(s, i)) continue;
    const e = len(s.x[i] - zx, s.y[i] - zy);
    if (e > ZONE_R + 2) continue;
    const v = s.x[i] - e * 1.5;
    if (v > top) {
      top = v;
      best = i;
    }
  }
  return best;
}

function defend(s: State, d: number) {
  const k = d - SIDE;
  const j = jobOf(s, d);
  const guard = [1, 0.95, 1, 1.03][levelOf(s, 1 - s.poss)];
  const slack = s.slack[k];
  if (s.ball === 2) {
    const run = isRun(s);
    const late = Math.min(6, Math.max(0, s.ran - sec(run ? 2.6 : 0.1)) / sec(run ? 0.45 : 0.25));
    const edge = run ? 1.5 - s.edge * 1.1 : CLOSE[s.atk][s.cov];
    return chase(s, d, (CHASE + late + edge) * guard * (run ? 0.9 : 1));
  }
  if (j.kind === RUSH) {
    if (s.ball === 1) return push(s, d, 0, 0, 0.3);
    if (s.t > s.pocket - sec(0.6) + (k % 2) * 4) return go(s, d, s.x[QB], s.y[QB], 8.5 * guard);
    const u = Math.min(1, s.t / s.pocket);
    return go(s, d, s.snap + 1 - u * 3.5, s.y[d] + (MID - s.y[d]) * 0.05, 3);
  }
  const open = clampTo(s.t / sec(0.8), 0.4, 1) * clampTo(1.7 - (s.t - s.pocket) / sec(1.5), 0.6, 1);
  if (s.ball === 1) {
    const e = len(s.x[d] - s.tx, s.y[d] - s.ty);
    const mine = j.kind === GUARD && j.on === s.target;
    if (mine || e < (j.kind === ZONE ? 7 : s.cov === 0 ? 7 : 4)) {
      const react =
        sec(0.1 + slack * 0.06 + (j.kind === ZONE ? 0.15 : 0)) + s.flight * [0.2, 0.3, 0.45][s.arc];
      if (s.air > react) return go(s, d, s.tx, s.ty, SPEED * (1 - s.edge * 0.12) * guard);
      return push(s, d, s.vx[d], s.vy[d]);
    }
  }
  if (j.kind === GUARD) {
    if (!eligible(s, j.on)) return go(s, d, s.snap + 6, s.y[j.on], 4);
    return shadow(s, d, j.on, slack * open, SPEED * 1.35);
  }
  const [zx, zy] = spotAt(s, j.pts[0]);
  const i = threat(s, zx, zy);
  if (i > 0 && s.t > sec(0.4)) {
    const off = 1.6 + slack * 0.8 * open;
    // Sits between the receiver and the goal line, inside the zone.
    let tx = s.x[i] + off * 0.8 + s.vx[i] * 0.2;
    let ty = s.y[i] + (zy > s.y[i] ? 1 : -1) * off * 0.6;
    const e = len(tx - zx, ty - zy);
    const most = ZONE_R + 2;
    if (e > most) {
      tx = zx + ((tx - zx) / e) * most;
      ty = zy + ((ty - zy) / e) * most;
    }
    return go(s, d, tx, ty, SPEED * 1.1);
  }
  go(s, d, zx, zy, SPEED);
}

function live(s: State, pads: Pad[], acts: boolean[], thrown: string, random: Random) {
  for (let i = 0; i < ALL; i++) if (s.held[i] > 0) s.held[i]--;

  if (s.ball === 0) {
    if (thrown) {
      const v = thrown.split(',').map(Number);
      if (v.length === 4 && v.every((n) => Number.isFinite(n)))
        release(s, v[0], v[1], arcOf(v[2]), Math.round(v[3]));
    } else if (seatOf(s, QB) < 0) autoThrow(s, random);
  }

  for (let i = 0; i < SIDE; i++) offense(s, i, pads, acts, random);

  for (let d = SIDE; d < ALL; d++) {
    const seat = seatOf(s, d);
    if (seat >= 0 && acts[seat]) {
      // A dive at the ball.
      s.wp[d] = 8;
      s.held[d] = 0;
    }
    if (s.wp[d] > 0) {
      s.wp[d]--;
      const [gx, gy] = s.ball === 1 ? [s.tx, s.ty] : [s.x[s.carrier], s.y[s.carrier]];
      go(s, d, gx, gy, 14, 0.8);
      if (s.wp[d] === 0 && len(gx - s.x[d], gy - s.y[d]) > REACH + 0.8) s.held[d] = sec(0.5);
      continue;
    }
    if (s.held[d] > 0) {
      push(s, d, 0, 0, 0.4);
      continue;
    }
    if (seat >= 0 && pushing(pads[seat])) {
      s.took[seat] = 1;
      // A steered rusher still has to get through the line.
      const slow = s.ball === 0 && s.x[d] < s.snap && s.t < s.pocket - sec(0.6);
      steer(s, d, pads[seat], slow ? 2.5 : CHASE + 1);
      continue;
    }
    defend(s, d);
  }

  if (s.ball === 1) {
    s.air++;
    const u = s.air / s.flight;
    s.bx = r2(s.fx + (s.tx - s.fx) * u);
    s.by = r2(s.fy + (s.ty - s.fy) * u);
    if (s.air >= s.flight) land(s, random);
    return;
  }
  const c = s.carrier;
  s.bx = s.x[c];
  s.by = s.y[c];
  if (s.ball === 0) {
    for (let d = SIDE; d < ALL; d++) if (gap(s, d, QB) < REACH) return settle(s, s.x[QB], 'sack');
    if (s.t > sec(8)) return settle(s, s.los, 'incomplete');
    return;
  }
  if (s.x[c] >= 100) return settle(s, 100, 'touchdown');
  const safe = s.dash > 0 && s.dash <= DASH;
  if (!safe && s.ran > 4)
    for (let d = SIDE; d < ALL; d++)
      if (s.held[d] === 0 && gap(s, d, c) < REACH + (s.wp[d] > 0 ? 0.8 : 0))
        return settle(s, s.x[c] + 0.5, 'gain');
  if (s.ran > sec(14)) settle(s, s.x[c], 'gain');
}

/** Whether the player `seat` controls has a move to make. */
export function canAct(s: State, seat: number) {
  const c = s.ctrl[seat];
  if (c < 0) return false;
  if (c >= SIDE) return true;
  return s.ball === 2 ? c === s.carrier : s.ball === 0 && eligible(s, c);
}

// One step

const levelIn = (v: unknown) =>
  typeof v === 'number' && Number.isInteger(v) && v >= 0 && v <= 3 ? v : 0;

export function step(s: State, inputs: readonly unknown[], random: Random) {
  if (s.over) return;
  s.clock++;
  if (s.clock >= LENGTH - 1) {
    s.over = true;
    return;
  }
  const pads: Pad[] = [];
  const acts: boolean[] = [];
  let thrown = '';
  if (s.phase === 'plan' && s.t === 0 && s.team.length > 2) {
    // Learn who is a computer before dealing out the players.
    for (let seat = 0; seat < s.team.length; seat++) {
      const raw = inputs[seat];
      if (Array.isArray(raw)) s.level[seat] = levelIn(raw[6]);
    }
    deal(s);
  }
  for (let seat = 0; seat < s.team.length; seat++) {
    const raw = inputs[seat];
    const pad = readPad(raw, s.taps, seat);
    pads.push(pad);
    let cmd = 0;
    let body = '';
    if (Array.isArray(raw)) {
      s.level[seat] = levelIn(raw[6]);
      if (s.level[seat] && s.phase === 'live') s.ctrl[seat] = -1;
      const n = raw[5];
      if (Number.isInteger(n) && n >= 0 && n <= 1e6) {
        if (n !== s.counts[seat] && n !== 0 && Number.isInteger(raw[4])) {
          cmd = raw[4];
          body = typeof raw[7] === 'string' ? raw[7].slice(0, 80) : '';
        }
        s.counts[seat] = n;
      }
    }
    if (s.phase === 'plan' && cmd > 0 && cmd < 200_000) {
      const what = cmd % 10;
      if (what === CMD.draft || what === CMD.ready)
        take(s, seat, body, what === CMD.ready, Math.floor(cmd / 10));
    }
    let act = false;
    if (s.phase === 'live') {
      if (cmd === CMD.throw && s.ctrl[seat] === QB) thrown = body;
      if (pad.pressed && canAct(s, seat) && !s.used[seat]) {
        act = true;
        s.used[seat] = 1;
      }
    }
    acts.push(act);
  }
  s.t++;

  switch (s.phase) {
    case 'plan':
      if (s.t >= PLAN_TIME || s.ready.every((r) => r === 1) || (planOf(s, 0).kick && canKick(s)))
        reveal(s, random);
      return;
    case 'reveal':
      if (s.t >= REVEAL) snap(s, random);
      return;
    case 'live':
      return live(s, pads, acts, thrown, random);
    case 'kick': {
      const u = Math.min(1, s.t / (KICK * 0.7));
      s.bx = r2(s.los - 6 + (110 - s.los) * u);
      s.by = r2(MID + (s.outcome ? 0 : 8 * u));
      if (s.t >= KICK) {
        if (s.outcome) score(s, 3, 'kick');
        else turnover(s, 'miss');
      }
      return;
    }
    case 'dead':
      if (s.t >= (s.ended ? sec(2.2) : DEAD)) {
        if (s.ended) nextDrive(s, random);
        else nextDown(s, random);
      }
      return;
  }
}
