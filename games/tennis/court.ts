import {
  arena,
  type Body,
  clampTo,
  type Pad,
  type Random,
  readPad,
  roundTo,
  type Seat,
  steerBy,
  sway,
} from 'zolvery';

export const RATE = 60;
export const LENGTH = RATE * 300;
const DT = 1 / RATE;
export const W = 1000;
export const H = 540;
export const NET = W / 2;
export const MID = H / 2;
/** Half the court's length and width, and how far the service line is from the net. */
export const LONG = 380;
export const WIDE = 180;
export const BOX = 205;
export const R = 10;
export const REACH = 64;
const NET_H = 28;
const G = 1000;
export const RUN = 300;
const BOUNCE = 0.7;
const SLOW = 0.85;
/** How far in front of a player the ball is struck. */
export const FRONT = 24;
export const SERVE_WAIT = 100;
const PAUSE = 70;
/** Where a player likes to meet the ball. */
export const HOME = LONG - 5;
/** Nearer the net than this, shots are hard. */
export const INSIDE = LONG - 60;

const AIR = arena({ width: W, height: H, radius: R, edges: 'none' });

export interface Player {
  x: number;
  y: number;
  /** A sideways direction held on the keys, from -1 to 1. */
  lean: number;
  /** Steps since the last hit. */
  hit: number;
}

export interface Ball extends Body {
  z: number;
  vz: number;
}

export type Call = '' | 'point' | 'out' | 'net' | 'ace' | 'game';

export interface State {
  /** Games needed, or 0 for a single tiebreak. */
  need: number;
  games: number[];
  points: number[];
  server: Seat;
  phase: 'serve' | 'rally' | 'pause';
  wait: number;
  p: Player[];
  ball: Ball;
  /** Who hit last. */
  by: Seat;
  bounces: number;
  hits: number;
  hard: boolean;
  /** Where the ball last bounced, and how long ago. */
  mark: { x: number; y: number; age: number };
  last: Seat;
  call: Call;
  /** Where the ball lands, and whether that is in. */
  spot: [number, number];
  good: boolean;
  /** Where the receiver best meets the ball. */
  meet: [number, number];
  /** Chance for computer players, drawn afresh with each shot. */
  luck: [number, number, number];
  t: number;
  over: boolean;
}

export const way = (seat: Seat) => (seat ? -1 : 1);
/** Distance from the net on `seat`'s own side. */
export const depth = (seat: Seat, x: number) => (NET - x) * way(seat);
export const at = (seat: Seat, d: number) => NET - d * way(seat);

/** Which way from the middle the server stands. */
export function side(s: State) {
  const n = s.points[0] + s.points[1];
  return (n % 2 ? -1 : 1) * way(s.server);
}

const draw = (random: Random): [number, number, number] => [
  roundTo(random.next() * 2 - 1),
  roundTo(random.next()),
  roundTo(random.next()),
];

function hold(s: State) {
  const p = s.p[s.server];
  s.ball = { x: p.x + way(s.server) * 26, y: p.y + 30 * way(s.server), z: 50, vx: 0, vy: 0, vz: 0 };
}

function place(s: State, random: Random) {
  const k = side(s);
  s.p = [0, 1].map((i) => ({
    x: at(i, LONG + (i === s.server ? 14 : 10)),
    y: MID + (i === s.server ? k * 80 : -k * 100),
    lean: 0,
    hit: 99,
  }));
  s.phase = 'serve';
  s.wait = SERVE_WAIT;
  s.by = s.server;
  s.bounces = 0;
  s.hits = 0;
  s.hard = false;
  s.good = true;
  s.call = '';
  s.luck = draw(random);
  hold(s);
}

export function start(need: number, random: Random): State {
  const s: State = {
    need,
    games: [0, 0],
    points: [0, 0],
    server: random.int(0, 1),
    phase: 'serve',
    wait: 0,
    p: [],
    ball: { x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0 },
    by: 0,
    bounces: 0,
    hits: 0,
    hard: false,
    mark: { x: 0, y: 0, age: 999 },
    last: -1,
    call: '',
    spot: [0, 0],
    good: true,
    meet: [0, 0],
    luck: [0, 0, 0],
    t: 0,
    over: false,
  };
  place(s, random);
  return s;
}

const fall = (b: Ball) => (b.vz + Math.sqrt(b.vz * b.vz + 2 * G * Math.max(0, b.z))) / G;

const inside = (seat: Seat, x: number, y: number) => {
  const d = depth(seat, x);
  return d >= 0 && d <= LONG + R / 2 && Math.abs(y - MID) <= WIDE + R / 2;
};

/** Sends the ball to land at (x, y) after `time` seconds, clearing the net unless `low`. */
function send(
  s: State,
  seat: Seat,
  x: number,
  y: number,
  time: number,
  random: Random,
  low = false,
) {
  const b = s.ball;
  const share = (NET - b.x) / (x - b.x);
  let t = time;
  let vz: number;
  if (low) {
    const u = t * share;
    vz = (NET_H * 0.4 - b.z) / u + 0.5 * G * u;
  } else {
    // Enough time in the air to clear the net.
    const need = NET_H + 16 - b.z * (1 - share);
    if (need > 0) t = Math.max(t, Math.sqrt(need / (0.5 * G * share * (1 - share))));
    vz = 0.5 * G * t - b.z / t;
  }
  b.vx = roundTo((x - b.x) / t);
  b.vy = roundTo((y - b.y) / t);
  b.vz = roundTo(vz);
  s.by = seat;
  s.bounces = 0;
  s.hits++;
  s.phase = 'rally';
  s.p[seat].hit = 0;

  const to = 1 - seat;
  const t1 = fall(b);
  const lx = b.x + b.vx * t1;
  const ly = b.y + b.vy * t1;
  s.spot = [roundTo(lx, 0), roundTo(ly, 0)];
  s.good = !low && inside(to, lx, ly);
  const up = (G * t1 - b.vz) * BOUNCE;
  const vx = b.vx * SLOW;
  const vy = b.vy * SLOW;
  const t2 = (2 * up) / G;
  const t3 = clampTo((at(to, HOME - FRONT) - lx) / vx, 0.12, t2 * 0.8);
  s.meet = [roundTo(lx + vx * t3, 0), roundTo(clampTo(ly + vy * t3, 50, H - 50), 0)];
  s.luck = draw(random);
}

/** Where the server's serve will land. */
export function serveTarget(s: State): [number, number] {
  const p = s.p[s.server];
  const k = side(s);
  // Standing wide serves wide, and standing near the middle serves down the middle.
  const out = clampTo(((p.y - MID) * k - 30) / (WIDE - 60), 0, 1);
  const across = p.lean ? 0.5 - Math.sign(p.lean) * k * 0.5 : out;
  return [at(1 - s.server, BOX - 40), MID - k * (26 + across * (WIDE - 52))];
}

/** Where `seat` would send a ball met at `y`. */
export function target(s: State, seat: Seat, y: number): [number, number] {
  const p = s.p[seat];
  const off = clampTo((y - p.y) / REACH, -1, 1);
  const aim = p.lean ? Math.sign(p.lean) : clampTo(off * 1.7, -1, 1);
  // A square hit goes back fairly straight.
  const straight = clampTo((y - MID) * 0.45, -80, 80);
  const edge = (WIDE - 26) * (aim < 0 ? -1 : 1);
  const far = depth(seat, p.x) < 220 ? LONG - 120 : LONG - 75;
  return [at(1 - seat, far), MID + straight + (edge - straight) * Math.abs(aim)];
}

/** The `y` at which the coming ball reaches `seat`. */
export function arrival(s: State, seat: Seat) {
  const b = s.ball;
  const x = s.p[seat].x + way(seat) * FRONT;
  return b.vx ? b.y + b.vy * Math.max(0, (x - b.x) / b.vx) : b.y;
}

function serve(s: State, random: Random) {
  const [x, y] = serveTarget(s);
  s.ball.z = 100;
  s.hard = false;
  send(s, s.server, x - way(s.server) * random.int(0, 30), y, 0.85, random);
}

function strike(s: State, seat: Seat, random: Random) {
  const p = s.p[seat];
  const b = s.ball;
  const off = Math.abs(b.y - p.y) / REACH;
  const strain = clampTo((off - 0.6) / 0.4, 0, 1);
  // Taking the ball early, inside the baseline, hits it harder.
  const hard = depth(seat, p.x) < INSIDE && strain < 0.7;
  const [tx, ty] = target(s, seat, b.y);
  const worn = Math.min(1, s.hits / 10);
  const spread = 10 + strain * 40 + (hard ? 10 : 0) + worn * 10;
  let y = ty + sway(random) * spread * 1.6;
  let d = depth(1 - seat, tx) + sway(random) * 40 - strain * 110 + (hard ? 20 : 0);
  // A stretched return now and then goes astray.
  const slip = random.next() < strain * 0.3 + worn * 0.03 + (hard ? 0.05 : 0);
  const low = slip && random.next() < 0.45;
  if (slip && !low) {
    if (random.next() < 0.5) d = LONG + 45;
    else y = MID + (y < MID ? -1 : 1) * (WIDE + 40);
  }
  if (low) d = 140;
  const far = depth(seat, b.x) + d;
  const quick = 1 - worn * 0.28;
  const pace = (hard ? 940 : 760) * (1 - strain * 0.3);
  const time = clampTo((far / pace) * quick, 0.6, 1.6);
  b.z = clampTo(b.z, 20, 90);
  s.hard = hard;
  send(s, seat, at(1 - seat, d), y, low ? 0.7 : time, random, low);
}

/** What a seat's points read as. */
export function score(s: State, seat: Seat): string {
  const a = s.points[seat];
  const b = s.points[1 - seat];
  if (!s.need) return String(a);
  if (a >= 3 && b >= 3) return a > b ? 'Ad' : '40';
  return ['0', '15', '30', '40'][Math.min(a, 3)];
}

function award(s: State, seat: Seat, call: Call) {
  s.points[seat]++;
  s.last = seat;
  s.call = call;
  s.phase = 'pause';
  s.wait = PAUSE;
  const a = s.points[seat];
  const b = s.points[1 - seat];
  if (!s.need) {
    if ((a >= 7 && a - b >= 2) || a >= 9) s.over = true;
    else if ((a + b) % 2 === 1) s.server = 1 - s.server;
    return;
  }
  // At the second deuce the next point decides.
  if ((a >= 4 && a - b >= 2) || a >= 6) {
    s.games[seat]++;
    s.points = [0, 0];
    s.call = 'game';
    s.wait = PAUSE + 30;
    if (s.games[seat] >= s.need) s.over = true;
    else s.server = 1 - s.server;
  }
}

export const standing = (s: State) => [0, 1].map((i) => s.games[i] * 100 + s.points[i]);

function move(s: State, seat: Seat, pad: Pad) {
  const p = s.p[seat];
  if (p.hit < 99) p.hit++;
  // A direction held on the keys lingers briefly, so a tap just before the hit counts.
  if (pad.pointing) p.lean = 0;
  else if (Math.abs(pad.y) > 0.3) p.lean = pad.y < 0 ? -1 : 1;
  else if (p.lean) {
    const l = Math.abs(p.lean) - 0.05;
    p.lean = l < 0.5 ? 0 : roundTo(p.lean < 0 ? -l : l);
  }
  let box: [number, number, number, number];
  if (s.phase === 'serve' && seat === s.server) {
    const k = side(s);
    box = [p.x, k > 0 ? MID + 30 : MID - WIDE + 30, p.x, k > 0 ? MID + WIDE - 30 : MID - 30];
  } else {
    const near = at(seat, 70);
    const far = at(seat, NET - 35);
    box = [Math.min(near, far), 40, Math.max(near, far), H - 40];
  }
  [p.x, p.y] = steerBy(pad, p.x, p.y, RUN / RATE, box);
}

/** Moves the ball one step. True when it bounced. */
function fly(b: Ball, drag = 0) {
  AIR.fly(b, DT, drag ? { drag } : undefined);
  b.z += b.vz * DT - 0.5 * G * DT * DT;
  b.vz -= G * DT;
  let down = false;
  if (b.z <= 0) {
    b.z = 0;
    b.vz = -b.vz * BOUNCE;
    b.vx *= SLOW;
    b.vy *= SLOW;
    down = true;
  }
  b.z = roundTo(b.z);
  b.vz = roundTo(b.vz);
  return down;
}

export function step(s: State, inputs: unknown[], random: Random) {
  if (s.over) return;
  s.t++;
  if (s.mark.age < 999) s.mark.age++;
  const pads = [readPad(inputs[0]), readPad(inputs[1])];
  if (s.t >= LENGTH - 1) {
    s.over = true;
    return;
  }
  if (s.phase === 'pause') {
    fly(s.ball, 1.5);
    for (const p of s.p) if (p.hit < 99) p.hit++;
    if (--s.wait <= 0) place(s, random);
    return;
  }
  move(s, 0, pads[0]);
  move(s, 1, pads[1]);
  if (s.phase === 'serve') {
    hold(s);
    s.wait--;
    if (s.wait <= 0) serve(s, random);
    return;
  }

  const b = s.ball;
  const was = b.x;
  const down = fly(b);
  const by = s.by;
  const to = 1 - by;
  if (s.bounces === 0 && (was - NET) * (b.x - NET) <= 0 && was !== b.x && b.z < NET_H) {
    b.x = at(by, R);
    b.vx = roundTo(-b.vx * 0.15);
    b.vy = roundTo(b.vy * 0.3);
    b.vz = 0;
    return award(s, to, 'net');
  }
  const won = s.hits === 1 ? 'ace' : 'point';
  if (down) {
    s.mark = { x: b.x, y: b.y, age: 0 };
    if (s.bounces > 0) return award(s, by, won);
    if (depth(to, b.x) < 0) return award(s, to, 'net');
    if (!inside(to, b.x, b.y)) return award(s, to, 'out');
    s.bounces++;
  }
  if (b.x < -40 || b.x > W + 40 || b.y < -40 || b.y > H + 40)
    return s.bounces ? award(s, by, won) : award(s, to, 'out');

  // The receiver swings once the ball is within reach. A ball heading out is left alone.
  if (!s.good || (s.hits === 1 && s.bounces === 0)) return;
  if (depth(to, b.x) < 25 || b.z > 140) return;
  const p = s.p[to];
  const ahead = (b.x - p.x) * way(to);
  if (ahead <= FRONT && ahead > -REACH * 0.6 && Math.abs(b.y - p.y) <= REACH) strike(s, to, random);
}
