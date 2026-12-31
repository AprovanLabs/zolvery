import {
  approach,
  arena,
  type Body,
  clampTo,
  outlineWalls,
  type Pad,
  type Point,
  type Random,
  readPad,
  roundTo,
  type Seat,
  sway,
  type Wall,
} from 'zolvery';

export const RATE = 60;
const DT = 1 / RATE;
export const W = 1000;
export const H = 580;
export const CX = W / 2;
export const MID = H / 2;
/** Radius of the rink's corners. */
export const CORNER = 150;
/** Distance of each goal line from the end boards. */
export const LINE = 72;
export const DEEP = 40;
/** Half the width of a net. */
export const MOUTH = 64;
export const R = 9;
export const SIZE = 20;
export const SKATE = 250;
const PASS = 760;
const SHOT = 980;
const ROCKET = 1250;
/** Steps after catching a pass in which a shot is a one-timer. */
export const QUICK = 40;
const READY = 50;
const PAUSE = 100;
const EXTRA = 45 * RATE;
const DASH = 13;
const REST = 90;
/** Steps after a switch in which another press moves on to the next skater. */
const CYCLE = 100;
/** How close a goalie stops the puck. */
export const REACH = 27;
/** Longest match: the clock, overtime, and every stoppage. */
export const LENGTH = RATE * 300;

export const clockFor = (goal: number) => (goal <= 3 ? 90 : goal <= 5 ? 150 : 210) * RATE;

const ARC: Point[] = [
  [1, 0],
  [0.924, 0.383],
  [Math.SQRT1_2, Math.SQRT1_2],
  [0.383, 0.924],
  [0, 1],
];
function boards(): Point[] {
  const out: Point[] = [];
  const c = CORNER;
  for (const [a, b] of ARC) out.push([W - c + a * c, c - b * c]);
  for (const [a, b] of ARC) out.push([c - b * c, c - a * c]);
  for (const [a, b] of ARC) out.push([c - a * c, H - c + b * c]);
  for (const [a, b] of ARC) out.push([W - c + b * c, H - c + a * c]);
  return out;
}
const net = (seat: Seat): Wall[] => {
  const x = (d: number) => (seat ? W - d : d);
  return outlineWalls(
    [
      [x(LINE), MID - MOUTH],
      [x(LINE - DEEP), MID - MOUTH],
      [x(LINE - DEEP), MID + MOUTH],
      [x(LINE), MID + MOUTH],
    ],
    false,
    0.4,
  );
};

const ICE = arena({
  width: W,
  height: H,
  radius: R,
  cushion: 0.7,
  edges: 'none',
  walls: [...outlineWalls(boards()), ...net(0), ...net(1)],
});

export interface Skater extends Body {
  /** Facing, a unit vector. */
  fx: number;
  fy: number;
  /** Steps before this skater may touch the puck again. */
  cool: number;
  /** Steps left of a check. */
  dash: number;
  /** Steps before the next check. */
  rest: number;
  /** Steps since this skater last passed or shot. */
  hit: number;
}

export interface Keeper {
  x: number;
  y: number;
  /** Steps before the goalie reacts to a shot. */
  lag: number;
}

export interface Team {
  /** The skater this seat controls. */
  on: number;
  /** The teammate a pass would go to. */
  to: number;
  /** The height on the goal line a shot would aim at. */
  aim: number;
  /** Steps of contact with the other side's carrier. */
  press: number;
  /** A shot asked for while a pass is on its way. */
  queued: boolean;
  /** Steps before control may switch by itself. */
  lock: number;
  /** Steps left in a run of quick switches. */
  cycle: number;
  /** Where a mouse pointed when passing, ignored until it moves. */
  stale: [number, number] | null;
}

export type Flight = '' | 'pass' | 'shot' | 'quick';
export type Call = '' | 'goal' | 'quick' | 'extra';

export interface State {
  goal: number;
  scores: number[];
  /** Steps left on the clock. */
  clock: number;
  extra: boolean;
  phase: 'ready' | 'play' | 'pause';
  wait: number;
  p: Skater[];
  k: Keeper[];
  team: Team[];
  puck: Body;
  /** The skater carrying the puck, or -1. */
  has: number;
  /** The skater who touched it last, or -1. */
  by: number;
  /** The seat that touched it last. */
  side: Seat;
  flight: Flight;
  /** Who a pass is meant for, or -1. */
  recv: number;
  /** Steps since the puck was caught or sent. */
  age: number;
  /** Whether the carrier just caught a pass. */
  fed: boolean;
  /** Steps the carrier can't be robbed. */
  safe: number;
  last: Seat;
  call: Call;
  /** Steps the call still shows. */
  show: number;
  taps: number[];
  alts: number[];
  swaps: number[];
  /** Chance for computer players, drawn afresh whenever the puck changes hands. */
  luck: [number, number, number];
  t: number;
  over: boolean;
}

export const teamOf = (i: number) => (i < 3 ? 0 : 1);
export const way = (seat: Seat) => (seat ? -1 : 1);
/** The x at `d` from `seat`'s own end boards. */
export const at = (seat: Seat, d: number) => (seat ? W - d : d);
/** How far `x` is from `seat`'s own end boards. */
export const depth = (seat: Seat, x: number) => (seat ? W - x : x);
/** The goal line `seat` shoots at. */
export const target = (seat: Seat) => at(1 - seat, LINE);

export const dist = (ax: number, ay: number, bx: number, by: number) => {
  const dx = bx - ax;
  const dy = by - ay;
  return Math.sqrt(dx * dx + dy * dy);
};

/** How near the nearest opponent of `seat` stands to the line from a to b. */
export function lane(s: State, seat: Seat, ax: number, ay: number, bx: number, by: number) {
  const dx = bx - ax;
  const dy = by - ay;
  const len = dx * dx + dy * dy || 1;
  let near = 400;
  const o = (1 - seat) * 3;
  for (let i = o; i < o + 3; i++) {
    const q = s.p[i];
    const u = clampTo(((q.x - ax) * dx + (q.y - ay) * dy) / len, 0, 1);
    const d = dist(q.x, q.y, ax + dx * u, ay + dy * u);
    if (d < near) near = d;
  }
  return near;
}

/** Distance from (x, y) to the nearest opponent of `seat`. */
export function space(s: State, seat: Seat, x: number, y: number) {
  let near = 400;
  const o = (1 - seat) * 3;
  for (let i = o; i < o + 3; i++) near = Math.min(near, dist(x, y, s.p[i].x, s.p[i].y));
  return near;
}

const draw = (random: Random): [number, number, number] => [
  roundTo(random.next() * 2 - 1),
  roundTo(random.next()),
  roundTo(random.next()),
];

const skater = (seat: Seat, x: number, y: number): Skater => ({
  x,
  y,
  vx: 0,
  vy: 0,
  fx: way(seat),
  fy: 0,
  cool: 0,
  dash: 0,
  rest: 0,
  hit: 99,
});

function carry(s: State) {
  const p = s.p[s.has];
  s.puck.x = roundTo(p.x + p.fx * (SIZE + 12));
  s.puck.y = roundTo(p.y + p.fy * (SIZE + 12));
  s.puck.vx = 0;
  s.puck.vy = 0;
  fence(s.puck, R + 1);
}

function control(s: State, seat: Seat, i: number, pad?: Pad) {
  const t = s.team[seat];
  if (t.on === i) return;
  t.on = i;
  t.lock = 40;
  t.stale = pad?.pointing ? [pad.x, pad.y] : null;
}

function take(s: State, i: number, random: Random) {
  const seat = teamOf(i);
  s.fed = s.flight === 'pass' && s.side === seat && s.by !== i;
  s.has = i;
  s.by = i;
  s.side = seat;
  s.flight = '';
  s.recv = -1;
  s.age = 0;
  s.safe = 30;
  s.luck = draw(random);
  s.team[0].press = s.team[1].press = 0;
  s.team[1 - seat].queued = false;
  s.team[1 - seat].lock = 0;
  s.team[seat].cycle = 0;
  const p = s.p[i];
  p.dash = 0;
  p.fx = way(seat);
  p.fy = 0;
  control(s, seat, i);
  carry(s);
}

function faceoff(s: State, seat: Seat, random: Random) {
  s.p = [];
  for (const side of [0, 1]) {
    const m = way(side);
    s.p.push(
      skater(side, at(side, side === seat ? CX - 40 : CX - 190), MID),
      skater(side, at(side, CX - (side === seat ? 150 : 230)), MID - 160 * m),
      skater(side, at(side, CX - (side === seat ? 150 : 230)), MID + 160 * m),
    );
  }
  s.k = [0, 1].map((i) => ({ x: at(i, LINE + 26), y: MID, lag: 0 }));
  s.team = [0, 1].map((i) => ({
    on: i * 3,
    to: i * 3 + 1,
    aim: MID,
    press: 0,
    queued: false,
    lock: 0,
    cycle: 0,
    stale: null,
  }));
  s.flight = '';
  take(s, seat * 3, random);
  s.safe = 90;
  s.phase = 'ready';
  s.wait = READY;
  s.team[seat].to = pickMate(s, seat, 0, 0);
  s.team[seat].aim = aimFor(s, seat, 0);
}

export function start(goal: number, random: Random): State {
  const s: State = {
    goal,
    scores: [0, 0],
    clock: clockFor(goal),
    extra: false,
    phase: 'ready',
    wait: 0,
    p: [],
    k: [],
    team: [],
    puck: { x: CX, y: MID, vx: 0, vy: 0 },
    has: -1,
    by: -1,
    side: 0,
    flight: '',
    recv: -1,
    age: 0,
    fed: false,
    safe: 0,
    last: -1,
    call: '',
    show: 0,
    taps: [0, 0],
    alts: [0, 0],
    swaps: [0, 0],
    luck: [0, 0, 0],
    t: 0,
    over: false,
  };
  faceoff(s, 0, random);
  return s;
}

/** Keeps something inside the boards. */
function fence(b: { x: number; y: number }, r: number) {
  b.x = clampTo(b.x, r, W - r);
  b.y = clampTo(b.y, r, H - r);
  const cx = clampTo(b.x, CORNER, W - CORNER);
  const cy = clampTo(b.y, CORNER, H - CORNER);
  const dx = b.x - cx;
  const dy = b.y - cy;
  const most = CORNER - r;
  const d2 = dx * dx + dy * dy;
  if (d2 > most * most) {
    const f = most / Math.sqrt(d2);
    b.x = cx + dx * f;
    b.y = cy + dy * f;
  }
}

/** Keeps a skater off the nets and out of the creases. */
function keepOut(b: { x: number; y: number }) {
  fence(b, SIZE);
  const seat = b.x < CX ? 0 : 1;
  const front = LINE + 62;
  const d = depth(seat, b.x);
  const off = Math.abs(b.y - MID);
  const half = MOUTH + SIZE;
  if (d < front && off < half) {
    if (front - d < half - off) b.x = at(seat, front);
    else b.y = MID + (b.y < MID ? -half : half);
  }
}

/** The teammate `seat`'s carrier would pass to, steering along (dx, dy). */
export function pickMate(s: State, seat: Seat, dx: number, dy: number, point?: Point) {
  const p = s.p[s.has];
  let best = -1;
  let top = -Infinity;
  for (let i = seat * 3; i < seat * 3 + 3; i++) {
    if (i === s.has) continue;
    const q = s.p[i];
    const d = dist(p.x, p.y, q.x, q.y) || 1;
    const clear = lane(s, seat, p.x, p.y, q.x, q.y);
    let v =
      Math.min(120, clear) * 1.6 -
      (clear < 36 ? 250 : 0) +
      Math.min(160, space(s, seat, q.x, q.y)) * 0.6 +
      (q.x - p.x) * way(seat) * 0.35 -
      Math.max(0, d - 380) * 0.5;
    if (point) v -= dist(point[0], point[1], q.x, q.y) * 1.5;
    else if (dx || dy) v += (((q.x - p.x) * dx + (q.y - p.y) * dy) / d) * 180;
    if (i === s.team[seat].to) v += 30;
    if (v > top) {
      top = v;
      best = i;
    }
  }
  return best;
}

/** Where on the goal line `seat` aims. `lean` from -1 to 1 picks a side. */
export function aimFor(s: State, seat: Seat, lean: number) {
  const edge = MOUTH - 17;
  if (Math.abs(lean) > 0.3) return MID + Math.sign(lean) * edge;
  const k = s.k[1 - seat];
  // The open side is the one the goalie leaves, seen from the puck.
  const b = s.puck;
  const gx = target(seat);
  const span = gx - b.x;
  const u = Math.abs(span) < 1 ? 1 : (k.x - b.x) / span;
  const up = b.y + (MID - edge - b.y) * u;
  const down = b.y + (MID + edge - b.y) * u;
  return Math.abs(up - k.y) > Math.abs(down - k.y) ? MID - edge : MID + edge;
}

export const isQuick = (s: State) => s.has >= 0 && s.fed && s.age <= QUICK;

function send(s: State, x: number, y: number, speed: number, flight: Flight) {
  const i = s.has;
  const p = s.p[i];
  const b = s.puck;
  const d = dist(p.x, p.y, x, y) || 1;
  p.fx = roundTo((x - p.x) / d);
  p.fy = roundTo((y - p.y) / d);
  carry(s);
  const e = dist(b.x, b.y, x, y) || 1;
  b.vx = roundTo(((x - b.x) / e) * speed);
  b.vy = roundTo(((y - b.y) / e) * speed);
  p.cool = 18;
  p.hit = 0;
  s.by = i;
  s.has = -1;
  s.flight = flight;
  s.age = 0;
  s.fed = false;
  s.recv = -1;
}

function pass(s: State, seat: Seat, pad: Pad) {
  const t = s.team[seat];
  const q = s.p[t.to];
  const b = s.puck;
  const time = dist(b.x, b.y, q.x, q.y) / PASS;
  const spot = { x: q.x + q.vx * time * 0.8, y: q.y + q.vy * time * 0.8 };
  keepOut(spot);
  send(s, spot.x, spot.y, PASS, 'pass');
  s.recv = t.to;
  t.queued = false;
  control(s, seat, t.to, pad);
}

function shoot(s: State, seat: Seat, random: Random) {
  const t = s.team[seat];
  const quick = isQuick(s) || (t.queued && s.fed);
  t.queued = false;
  const b = s.puck;
  const gx = target(seat);
  const far = dist(b.x, b.y, gx, MID);
  const out = W - LINE - depth(seat, b.x);
  const steep = clampTo(Math.abs(b.y - MID) / Math.max(60, out) - 0.8, 0, 2);
  const spread = (10 + far * 0.07 + steep * 14) * (quick ? 0.6 : 1);
  const y = t.aim + sway(random) * spread * 1.7;
  send(s, gx, y, quick ? ROCKET : SHOT, quick ? 'quick' : 'shot');
  // Goalies read some shots sooner than others.
  s.k[1 - seat].lag = Math.round((quick ? 6 : 3) + random.next() * (quick ? 12 : 12));
  s.luck = draw(random);
}

function say(s: State, call: Call, seat: Seat, steps: number) {
  s.call = call;
  s.last = seat;
  s.show = steps;
}

function score(s: State, seat: Seat) {
  s.scores[seat]++;
  say(s, s.flight === 'quick' ? 'quick' : 'goal', seat, PAUSE);
  s.has = -1;
  s.recv = -1;
  s.flight = '';
  s.phase = 'pause';
  s.wait = PAUSE;
  if (s.scores[seat] >= s.goal || s.extra || s.clock <= 0) s.over = true;
}

/** The push the controls give skater `p`, each axis from -1 to 1. */
function push(t: Team, p: Skater, pad: Pad): Point {
  if (!pad.pointing) {
    t.stale = null;
    const d = Math.sqrt(pad.x * pad.x + pad.y * pad.y);
    return d > 1 ? [pad.x / d, pad.y / d] : [pad.x, pad.y];
  }
  if (t.stale) {
    if (dist(pad.x, pad.y, t.stale[0], t.stale[1]) < 30) return [0, 0];
    t.stale = null;
  }
  const dx = pad.x - p.x;
  const dy = pad.y - p.y;
  const d = Math.sqrt(dx * dx + dy * dy);
  if (d < 8) return [0, 0];
  const f = Math.min(1, (d - 8) / 40) / d;
  return [dx * f, dy * f];
}

function glide(p: Skater, dx: number, dy: number, speed: number, grip = 0.1) {
  p.vx += (dx * speed - p.vx) * grip;
  p.vy += (dy * speed - p.vy) * grip;
  p.x += p.vx * DT;
  p.y += p.vy * DT;
  const v = Math.sqrt(p.vx * p.vx + p.vy * p.vy);
  if (v > 40) {
    const fx = p.fx + (p.vx / v - p.fx) * 0.15;
    const fy = p.fy + (p.vy / v - p.fy) * 0.15;
    const f = Math.sqrt(fx * fx + fy * fy);
    if (f > 0.2) {
      p.fx = fx / f;
      p.fy = fy / f;
    } else {
      p.fx = p.vx / v;
      p.fy = p.vy / v;
    }
  }
}

function toward(p: Skater, x: number, y: number, speed: number) {
  const spot = { x, y };
  keepOut(spot);
  const dx = spot.x - p.x;
  const dy = spot.y - p.y;
  const d = Math.sqrt(dx * dx + dy * dy);
  if (d < 2) return glide(p, 0, 0, 0);
  const f = Math.min(1, d / 60) / d;
  glide(p, dx * f, dy * f, speed);
}

/** Where a loose puck can be met by `p`. */
export function meet(s: State, p: Skater): Point {
  const b = s.puck;
  const time = Math.min(0.6, dist(p.x, p.y, b.x, b.y) / (SKATE + 300));
  const spot = { x: b.x + b.vx * time, y: b.y + b.vy * time };
  fence(spot, R);
  return [spot.x, spot.y];
}

/** Where the puck will cross the nearest point to `p` along its path. */
function onPath(s: State, p: Skater): Point {
  const b = s.puck;
  const v2 = b.vx * b.vx + b.vy * b.vy;
  if (v2 < 100) return [b.x, b.y];
  const u = Math.max(0, ((p.x - b.x) * b.vx + (p.y - b.y) * b.vy) / v2);
  return [b.x + b.vx * u, b.y + b.vy * u];
}

/** The skater of `seat` nearest the puck, skipping `skip`. */
export function nearest(s: State, seat: Seat, skip = -1) {
  let best = -1;
  let near = Infinity;
  for (let i = seat * 3; i < seat * 3 + 3; i++) {
    if (i === skip) continue;
    const d = dist(s.p[i].x, s.p[i].y, s.puck.x, s.puck.y);
    if (d < near) {
      near = d;
      best = i;
    }
  }
  return best;
}

/** The skater after `i` on the same team. */
const after = (i: number) => teamOf(i) * 3 + ((i + 1) % 3);

/**
 * The skater a press of Switch takes: the one nearest the puck, then each in
 * turn while presses come quickly.
 */
export function nextUp(s: State, seat: Seat) {
  const t = s.team[seat];
  if (t.cycle > 0) return after(t.on);
  return nearest(s, seat, t.on);
}

/** The teammate a tap picked, or -1. */
const chosen = (s: State, seat: Seat, pad: Pad) => {
  const i = pad.pick ?? -1;
  return i >= 0 && i < s.p.length && teamOf(i) === seat && i !== s.team[seat].on ? i : -1;
};

const LANES = [-165, 0, 165];

/** Moves a skater nobody controls. */
function support(s: State, i: number) {
  const seat = teamOf(i);
  const p = s.p[i];
  const b = s.puck;
  const t = s.team[seat];
  const lead = s.p[t.on];
  const speed = SKATE * 0.9;
  // Rank among the two helpers, so each takes its own job.
  let rank = 0;
  for (let j = seat * 3; j < i; j++) if (j !== t.on) rank++;

  if (s.side === seat && (s.has >= 0 || s.flight === 'pass')) {
    const ahead = clampTo(depth(seat, lead.x) + (rank ? 40 : 150), 260, W - LINE - 150);
    // Take the lanes the leader isn't in.
    const mine = lead.y < MID - 70 ? 0 : lead.y > MID + 70 ? 2 : 1;
    const free = [0, 1, 2].filter((l) => l !== mine);
    let other = seat * 3;
    while (other === i || other === t.on) other++;
    const upper = p.y < s.p[other].y || (p.y === s.p[other].y && i < other);
    let y = MID + LANES[free[upper ? 0 : 1]];
    let x = at(seat, ahead);
    // Drift away from a defender in the lane.
    const o = (1 - seat) * 3;
    for (let j = o; j < o + 3; j++) {
      const q = s.p[j];
      if (dist(q.x, q.y, x, y) < 90) {
        y += q.y < y ? 60 : -60;
        x += way(seat) * (depth(seat, q.x) < ahead ? 50 : -50);
      }
    }
    // Give the carrier room.
    if (Math.abs(y - lead.y) < 130) y = lead.y + (upper ? -130 : 130);
    return toward(p, x, clampTo(y, 60, H - 60), speed);
  }

  const gx = at(seat, LINE);
  const [mx, my] = meet(s, p);
  const leadFar = dist(lead.x, lead.y, b.x, b.y);
  if (s.has < 0 && nearest(s, seat) === i && leadFar > 160) return toward(p, mx, my, speed);

  // Guard the opponent this helper is assigned, staying between them and the net.
  const foes: number[] = [];
  for (let j = (1 - seat) * 3; j < (1 - seat) * 3 + 3; j++) if (j !== s.has) foes.push(j);
  if (foes.length === 3) foes.splice(foes.indexOf(nearest(s, 1 - seat)), 1);
  foes.sort((m, n) => s.p[m].y - s.p[n].y);
  let other = seat * 3;
  while (other === i || other === t.on) other++;
  const upper = p.y < s.p[other].y || (p.y === s.p[other].y && i < other);
  const q = s.p[foes[upper ? 0 : 1]];
  if (leadFar > 260 && nearest(s, seat) === i) {
    // The controlled skater is out of the play, so step up.
    return toward(p, b.x + (gx - b.x) * 0.15, b.y + (MID - b.y) * 0.15, speed);
  }
  const share = 0.3;
  let x = q.x + (gx - q.x) * share;
  const y = q.y + (MID - q.y) * share;
  // Don't chase far up the ice.
  if (depth(seat, x) > 560) x = at(seat, 560);
  toward(p, x, y, speed);
}

function guard(s: State, seat: Seat) {
  const k = s.k[seat];
  const b = s.puck;
  const gx = at(seat, LINE);
  const out = Math.max(20, depth(seat, b.x) - LINE);
  const off = b.y - MID;
  const d = Math.sqrt(out * out + off * off);
  let x = gx + way(seat) * Math.max(16, (out / d) * 34);
  let y = MID + clampTo((off / d) * 50, -MOUTH + 20, MOUTH - 20);
  let speed = 150;
  const coming = s.has < 0 && b.vx * way(seat) < -300;
  if (coming) {
    if (k.lag > 0) {
      k.lag--;
      return;
    }
    const cross = b.y + (b.vy * (k.x - b.x)) / b.vx;
    if (Math.abs(cross - MID) < MOUTH + 30) {
      x = k.x;
      y = clampTo(cross, MID - MOUTH + 10, MID + MOUTH - 10);
      speed = 200;
    }
  }
  const dx = x - k.x;
  const dy = y - k.y;
  const e = Math.sqrt(dx * dx + dy * dy);
  const most = speed * DT;
  const f = e > most ? most / e : 1;
  k.x = roundTo(k.x + dx * f);
  k.y = roundTo(k.y + dy * f);
}

function save(s: State, seat: Seat, random: Random, v = 0) {
  const k = s.k[seat];
  const b = s.puck;
  const shot = s.flight === 'shot' || s.flight === 'quick';
  let side = b.y < k.y ? -1 : 1;
  if (Math.abs(b.y - k.y) < 4) side = random.next() < 0.5 ? -1 : 1;
  s.flight = '';
  s.recv = -1;
  s.by = -1;
  s.side = seat;
  s.age = 0;
  s.team[0].queued = s.team[1].queued = false;
  s.team[0].lock = s.team[1].lock = 0;
  s.luck = draw(random);
  b.x = roundTo(k.x + way(seat) * (REACH + 2));
  if (!shot || random.next() < 0.5) {
    // Play it out to the most open teammate.
    let best = seat * 3;
    let top = -1;
    for (let i = seat * 3; i < seat * 3 + 3; i++) {
      const q = s.p[i];
      const room = lane(s, seat, b.x, b.y, q.x, q.y) + space(s, seat, q.x, q.y);
      if (room > top) {
        top = room;
        best = i;
      }
    }
    const q = s.p[best];
    const d = dist(b.x, b.y, q.x, q.y) || 1;
    b.vx = roundTo(((q.x - b.x) / d) * 600);
    b.vy = roundTo(((q.y - b.y) / d) * 600);
    s.flight = 'pass';
    s.recv = best;
    return;
  }
  const out = Math.max(260, v * 0.38);
  const spread = 0.5 + random.next() * 0.8;
  const n = Math.sqrt(1 + spread * spread);
  b.vx = roundTo((way(seat) * out) / n);
  b.vy = roundTo((side * spread * out) / n);
}

/** How near the puck must come for skater `i` to take it. */
function reachOf(s: State, i: number) {
  if (s.p[i].cool > 0) return 0;
  if (i === s.recv) return 44;
  const mine = teamOf(i) === s.side;
  if (s.flight === 'pass') return mine ? 0 : 22;
  if (s.flight) return mine ? 0 : 20;
  return 34;
}

function fly(s: State, random: Random) {
  const b = s.puck;
  const pace = Math.sqrt(b.vx * b.vx + b.vy * b.vy);
  let caught = -1;
  let saved = -1;
  let goal = -1;
  ICE.fly(b, DT, {
    drag: s.flight ? 0.25 : 0.7,
    meet(body, within) {
      let found: { t: number; index: number; normal: Point } | null = null;
      let soon = within;
      const v2 = body.vx * body.vx + body.vy * body.vy;
      const test = (x: number, y: number, r: number, index: number) => {
        const dx = x - body.x;
        const dy = y - body.y;
        const c = dx * dx + dy * dy - r * r;
        let t = 0;
        if (c > 0) {
          const along = dx * body.vx + dy * body.vy;
          if (along <= 0) return;
          const disc = along * along - v2 * c;
          if (disc < 0) return;
          t = c / (along + Math.sqrt(disc));
          if (t > soon) return;
        }
        soon = t;
        found = { t, index, normal: [0, 0] };
      };
      for (let i = 0; i < 6; i++) {
        const r = reachOf(s, i);
        if (r) test(s.p[i].x, s.p[i].y, r, i);
      }
      for (let g = 0; g < 2; g++) {
        const k = s.k[g];
        const ours = s.side === g && s.by < 0 && s.age < 30;
        if (!ours && body.vx * way(g) <= 0) test(k.x, k.y, REACH, 6 + g);
        // Crossing the goal line between the posts.
        const line = at(g, LINE - R);
        const closing = -body.vx * way(g);
        if (closing > 0) {
          const gap = (body.x - line) * way(g);
          const t = gap / closing;
          if (gap >= 0 && t <= soon && Math.abs(body.y + body.vy * t - MID) < MOUTH) {
            soon = t;
            found = { t, index: 8 + g, normal: [0, 0] };
          }
        }
      }
      return found;
    },
    bump(body, hit) {
      if (hit.kind !== 'block') {
        if (s.flight && s.flight !== 'pass') s.flight = '';
        else if (s.flight === 'pass' && s.age > 20) {
          s.flight = '';
          s.recv = -1;
        }
        return;
      }
      body.vx = 0;
      body.vy = 0;
      if (hit.index < 6) caught = hit.index;
      else if (hit.index < 8) saved = hit.index - 6;
      else goal = hit.index - 8;
      return true;
    },
  });
  if (goal >= 0) return score(s, 1 - goal);
  if (caught >= 0) return take(s, caught, random);
  if (saved >= 0) return save(s, saved, random, pace);
  if (s.flight && s.age > 70) {
    s.flight = '';
    s.recv = -1;
    s.team[0].queued = s.team[1].queued = false;
  }
  // A puck that dies behind or beside a net comes back out front.
  if (!s.flight && Math.abs(b.vx) + Math.abs(b.vy) < 60) {
    const g = b.x < CX ? 0 : 1;
    if (depth(g, b.x) < LINE + 40 && Math.abs(b.y - MID) < MOUTH + 40) save(s, g, random);
  }
}

function contest(s: State, random: Random) {
  const c = s.p[s.has];
  const seat = teamOf(s.has);
  const t = s.team[1 - seat];
  if (s.safe > 0) {
    s.safe--;
    return;
  }
  let near = -1;
  let gap = Infinity;
  for (let i = (1 - seat) * 3; i < (1 - seat) * 3 + 3; i++) {
    const q = s.p[i];
    if (q.cool > 0) continue;
    const d = Math.min(dist(q.x, q.y, c.x, c.y), dist(q.x, q.y, s.puck.x, s.puck.y) + 8);
    if (q.dash > 0 && d < 54) {
      near = i;
      gap = -1;
      break;
    }
    if (d < gap) {
      gap = d;
      near = i;
    }
  }
  if (gap < 0 || (gap < 46 && ++t.press > (near === t.on ? 36 : 70))) {
    c.cool = 50;
    c.rest = Math.max(c.rest, 40);
    if (gap < 0) {
      const q = s.p[near];
      c.vx = q.vx * 0.8;
      c.vy = q.vy * 0.8;
      c.cool = 60;
    }
    take(s, near, random);
    s.safe = 60;
  } else if (gap >= 46) t.press = approach(t.press, 0, 1);
}

function separate(s: State) {
  const min = SIZE * 2;
  for (let i = 0; i < 6; i++)
    for (let j = i + 1; j < 6; j++) {
      const a = s.p[i];
      const b = s.p[j];
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const d2 = dx * dx + dy * dy;
      if (d2 >= min * min) continue;
      const d = Math.sqrt(d2) || 1;
      const m = (min - d) / 2 / d;
      a.x -= dx * m;
      a.y -= dy * m;
      b.x += dx * m;
      b.y += dy * m;
    }
}

function tidy(s: State) {
  for (const p of s.p) {
    keepOut(p);
    p.x = roundTo(p.x);
    p.y = roundTo(p.y);
    p.vx = roundTo(p.vx, 1);
    p.vy = roundTo(p.vy, 1);
    p.fx = roundTo(p.fx);
    p.fy = roundTo(p.fy);
  }
}

function act(s: State, seat: Seat, pad: Pad, random: Random) {
  const t = s.team[seat];
  const p = s.p[t.on];
  if (t.lock > 0) t.lock--;
  if (t.cycle > 0) t.cycle--;
  const [dx, dy] = push(t, p, pad);

  if (s.has === t.on) {
    const point: Point | undefined = pad.pointing ? [pad.x, pad.y] : undefined;
    const pointing = point && dist(point[0], point[1], p.x, p.y) > 60;
    t.to = pickMate(s, seat, dx, dy, pointing ? point : undefined);
    let lean = 0;
    if (pad.pointing) {
      // Pointing into a corner of the net aims there.
      if (depth(1 - seat, pad.x) < LINE + 120 && Math.abs(pad.y - MID) < MOUTH + 60)
        lean = (pad.y - MID) / 40;
    }
    t.aim = aimFor(s, seat, lean);
    if (pad.pressed || (t.queued && s.age >= 2)) return shoot(s, seat, random);
    if (pad.alt) return pass(s, seat, pad);
    const i = pad.swap ? chosen(s, seat, pad) : -1;
    if (i >= 0) {
      t.to = i;
      return pass(s, seat, pad);
    }
    glide(p, dx, dy, SKATE);
    return;
  }

  if (s.flight === 'pass' && s.recv === t.on) {
    if (pad.pressed) t.queued = true;
    const [x, y] = onPath(s, p);
    return toward(p, x, y, SKATE);
  }
  if (s.flight === 'pass' && s.side === seat && s.recv >= 0) {
    control(s, seat, s.recv);
    return;
  }

  if (pad.swap) {
    const i = chosen(s, seat, pad);
    if (i >= 0 || (pad.pick ?? -1) < 0) {
      control(s, seat, i >= 0 ? i : nextUp(s, seat), pad);
      t.lock = 150;
      t.cycle = CYCLE;
      return;
    }
  }
  if (t.lock === 0 && !p.dash) {
    const n = nearest(s, seat);
    if (
      n !== t.on &&
      dist(s.p[n].x, s.p[n].y, s.puck.x, s.puck.y) + 110 < dist(p.x, p.y, s.puck.x, s.puck.y)
    ) {
      control(s, seat, n);
      return;
    }
  }

  if (pad.pressed && p.rest === 0) {
    let ex = dx;
    let ey = dy;
    const c = s.has >= 0 ? s.p[s.has] : s.puck;
    const d = dist(p.x, p.y, c.x, c.y) || 1;
    const m = Math.sqrt(ex * ex + ey * ey);
    // A check near the puck homes in on it.
    if (m < 0.3 || d < 130) {
      ex = (c.x - p.x) / d;
      ey = (c.y - p.y) / d;
    } else {
      ex /= m;
      ey /= m;
    }
    p.dash = DASH;
    p.rest = REST;
    p.vx = ex * 560;
    p.vy = ey * 560;
  }
  if (p.dash > 0) {
    p.dash--;
    p.x += p.vx * DT;
    p.y += p.vy * DT;
    return;
  }
  const tired = p.rest > REST - 30 ? 0.55 : 1;
  if (s.has < 0 && !s.flight && !dx && !dy && dist(p.x, p.y, s.puck.x, s.puck.y) < 220) {
    const [x, y] = meet(s, p);
    return toward(p, x, y, SKATE * 0.8 * tired);
  }
  glide(p, dx, dy, SKATE * tired);
}

export function step(s: State, inputs: unknown[], random: Random) {
  if (s.over) return;
  s.t++;
  const pads = [0, 1].map((i) => readPad(inputs[i], s.taps, i, s.alts, s.swaps));
  if (s.t >= LENGTH - 1) {
    s.over = true;
    return;
  }
  if (s.show > 0 && --s.show === 0) s.call = '';
  for (const p of s.p) {
    if (p.hit < 99) p.hit++;
    if (p.cool > 0) p.cool--;
    if (p.rest > 0) p.rest--;
  }
  if (s.phase === 'pause') {
    for (const p of s.p) glide(p, 0, 0, 0, 0.06);
    tidy(s);
    if (--s.wait <= 0) faceoff(s, 1 - s.last, random);
    return;
  }
  if (s.phase === 'ready') {
    if (--s.wait <= 0) s.phase = 'play';
    return;
  }

  if (s.clock > 0) s.clock--;
  else if (!(s.flight === 'shot' || s.flight === 'quick')) {
    if (s.scores[0] !== s.scores[1] || s.extra) {
      s.over = true;
      return;
    }
    s.extra = true;
    s.clock = EXTRA;
    say(s, 'extra', -1, 90);
  }

  s.age++;
  act(s, 0, pads[0], random);
  act(s, 1, pads[1], random);
  for (let i = 0; i < 6; i++) if (s.team[teamOf(i)].on !== i) support(s, i);
  separate(s);
  tidy(s);
  guard(s, 0);
  guard(s, 1);
  if (s.has >= 0) {
    carry(s);
    contest(s, random);
  } else fly(s, random);
}
