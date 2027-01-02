import {
  type Body,
  clampTo,
  court,
  drawLuck,
  outlineWalls,
  type Pad,
  type Random,
  roundTo,
  type SportHooks,
  type SportSide,
  type SportState,
  type SquadStart,
  sway,
  teamSport,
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
const SHOT = 980;
const ROCKET = 1250;
/** How close a goalie stops the puck. */
export const REACH = 27;

export const secondsFor = (goal: number) => (goal <= 3 ? 90 : goal <= 5 ? 150 : 210);

const RINK = court({
  width: W,
  height: H,
  corner: CORNER,
  line: LINE,
  // Skaters stay off the nets and out of the creases.
  blocks: [{ from: 0, to: LINE + 62, half: MOUTH + SIZE }],
  tight: true,
});
export const { way, at, depth } = RINK;
/** The goal line `side` shoots at. */
export const target = (side: SportSide) => at(1 - side, LINE);

const net = (side: SportSide): Wall[] => {
  const x = (d: number) => at(side, d);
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

export interface Keeper {
  x: number;
  y: number;
  /** Steps before the goalie reacts to a shot. */
  lag: number;
}

export interface State extends SportState {
  k: Keeper[];
  /** The height on the goal line each side's shot would aim at. */
  aim: number[];
}

export const sport = teamSport<State>({
  court: RINK,
  rate: RATE,
  size: 3,
  squad: {
    about: {
      switch: 'You can switch to any computer teammate, and you take over whoever gets the puck.',
    },
    extra: 'Each side also has a computer goalie.',
  },
  radius: SIZE,
  speed: 250,
  grip: 0.1,
  ready: 50 / 60,
  pause: 100 / 60,
  overtime: 45,
  ball: {
    r: R,
    arena: RINK.arena({ radius: R, cushion: 0.7, walls: [...net(0), ...net(1)] }),
  },
  lineup: (_, att) => [
    [CX - (att ? 40 : 190), 0],
    [CX - (att ? 150 : 230), -160],
    [CX - (att ? 150 : 230), 160],
  ],
  shape: { wide: 165, ahead: [150, 40], range: [260, W - LINE - 150], most: 560 },
});
export const teamOf = sport.sideOf;

function faceoff(s: State, side: SportSide, random: Random) {
  sport.restart(s, side, random);
  lineUp(s, side);
}
function lineUp(s: State, side: SportSide) {
  s.k = [0, 1].map((i) => ({ x: at(i, LINE + 26), y: MID, lag: 0 }));
  s.aim = [MID, MID];
  s.aim[side] = aimFor(s, side, 0);
}

export function start(goal: number, random: Random, seats = 2, squad?: SquadStart): State {
  const s = {
    ...sport.start({ goal, seconds: secondsFor(goal), sides: seats, squad }, random),
    k: [],
    aim: [],
  };
  lineUp(s, 0);
  return s;
}

/** Where on the goal line `side` aims. `lean` from -1 to 1 picks a side. */
export function aimFor(s: State, side: SportSide, lean: number) {
  const edge = MOUTH - 17;
  if (Math.abs(lean) > 0.3) return MID + Math.sign(lean) * edge;
  const k = s.k[1 - side];
  // The open side is the one the goalie leaves, seen from the puck.
  const b = s.ball;
  const span = target(side) - b.x;
  const u = Math.abs(span) < 1 ? 1 : (k.x - b.x) / span;
  const up = b.y + (MID - edge - b.y) * u;
  const down = b.y + (MID + edge - b.y) * u;
  return Math.abs(up - k.y) > Math.abs(down - k.y) ? MID - edge : MID + edge;
}

function aim(s: State, seat: number, pad: Pad) {
  const side = s.seats[seat].side;
  let lean = 0;
  // Pointing into a corner of the net aims there.
  if (pad.pointing && depth(1 - side, pad.x) < LINE + 120 && Math.abs(pad.y - MID) < MOUTH + 60)
    lean = (pad.y - MID) / 40;
  s.aim[side] = aimFor(s, side, lean);
}

function shoot(s: State, seat: number, _: Pad, random: Random) {
  const t = s.seats[seat];
  const side = t.side;
  const b = s.ball;
  const quick = sport.quick(s) || (t.queued && b.fed);
  t.queued = false;
  const gx = target(side);
  const far = Math.sqrt((gx - b.x) ** 2 + (MID - b.y) ** 2);
  const out = W - LINE - depth(side, b.x);
  const steep = clampTo(Math.abs(b.y - MID) / Math.max(60, out) - 0.8, 0, 2);
  const spread = (10 + far * 0.07 + steep * 14) * (quick ? 0.6 : 1);
  const y = s.aim[side] + sway(random) * spread * 1.7;
  sport.send(s, gx, y, quick ? ROCKET : SHOT, quick ? 'quick' : 'shot');
  // Goalies read some shots sooner than others.
  s.k[1 - side].lag = Math.round((quick ? 6 : 3) + random.next() * 12);
  s.luck = drawLuck(random);
}

function guard(s: State, side: SportSide) {
  const k = s.k[side];
  const b = s.ball;
  const gx = at(side, LINE);
  const out = Math.max(20, depth(side, b.x) - LINE);
  const off = b.y - MID;
  const d = Math.sqrt(out * out + off * off);
  let x = gx + way(side) * Math.max(16, (out / d) * 34);
  let y = MID + clampTo((off / d) * 50, -MOUTH + 20, MOUTH - 20);
  let speed = 150;
  const coming = b.has < 0 && b.vx * way(side) < -300;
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

function save(s: State, side: SportSide, random: Random, v = 0) {
  const k = s.k[side];
  const b = s.ball;
  const shot = b.flight === 'shot' || b.flight === 'quick';
  let dir = b.y < k.y ? -1 : 1;
  if (Math.abs(b.y - k.y) < 4) dir = random.next() < 0.5 ? -1 : 1;
  sport.drop(s);
  b.by = -1;
  b.side = side;
  b.age = 0;
  for (const t of s.seats) t.lock = 0;
  s.luck = drawLuck(random);
  b.x = roundTo(k.x + way(side) * (REACH + 2));
  if (!shot || random.next() < 0.5) {
    // Play it out to the most open teammate.
    let best = side * 3;
    let top = -1;
    for (const i of sport.members(side)) {
      const q = s.p[i];
      const room = sport.lane(s, side, b, q) + sport.space(s, side, q);
      if (room > top) {
        top = room;
        best = i;
      }
    }
    const q = s.p[best];
    const d = Math.sqrt((q.x - b.x) ** 2 + (q.y - b.y) ** 2) || 1;
    b.vx = roundTo(((q.x - b.x) / d) * 600);
    b.vy = roundTo(((q.y - b.y) / d) * 600);
    b.flight = 'pass';
    b.recv = best;
    return;
  }
  const out = Math.max(260, v * 0.38);
  const spread = 0.5 + random.next() * 0.8;
  const n = Math.sqrt(1 + spread * spread);
  b.vx = roundTo((way(side) * out) / n);
  b.vy = roundTo((dir * spread * out) / n);
}

const HOOKS: SportHooks<State> = {
  aim,
  shoot,
  restart: (s, random) => faceoff(s, 1 - s.last, random),
  moved(s) {
    guard(s, 0);
    guard(s, 1);
  },
  meet(s, look, body: Body) {
    const b = s.ball;
    for (let g = 0; g < 2; g++) {
      const k = s.k[g];
      const ours = b.side === g && b.by < 0 && b.age < 30;
      if (!ours && body.vx * way(g) <= 0) look.circle(k.x, k.y, REACH, 6 + g);
      // Crossing the goal line between the posts.
      look.cross(at(g, LINE - R), -way(g), MID - MOUTH, MID + MOUTH, 8 + g);
    }
  },
  met(s, index, pace, random) {
    if (index < 8) save(s, index - 6, random, pace);
    else sport.score(s, 1 - (index - 8), 1, s.ball.flight === 'quick' ? 'quick' : 'goal');
  },
  flown(s, random) {
    const b = s.ball;
    // A puck that dies behind or beside a net comes back out front.
    if (!b.flight && Math.abs(b.vx) + Math.abs(b.vy) < 60) {
      const g = RINK.half(b.x);
      if (depth(g, b.x) < LINE + 40 && Math.abs(b.y - MID) < MOUTH + 40) save(s, g, random);
    }
  },
};

export const step = (s: State, inputs: unknown[], random: Random) =>
  sport.tick(s, inputs, random, HOOKS);
