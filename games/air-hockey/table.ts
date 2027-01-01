import {
  type Body,
  clampTo,
  drawLuck,
  type Mallet,
  malletTable,
  type Pad,
  type Random,
  readPad,
  roundTo,
  type SportFlow,
  type SportSide,
  sportClock,
} from 'zolvery';

export const RATE = 60;
export const W = 1000;
export const H = 560;
export const CORNER = 80;
export const MOUTH = 120;
export const R = 22;
export const M = 33;
/** How far from its own end a mallet waits and a puck is served. */
export const HOME = 90;
export const SERVE = 320;
/** Seconds a puck may stay in one half, and how many of the last are shown. */
export const HOLD = 7;
export const WARN = 3;

export const table = malletTable({
  width: W,
  height: H,
  corner: CORNER,
  mouth: MOUTH,
  puck: R,
  mallet: M,
  rate: RATE,
  keys: 720,
  fastest: 1750,
  bounce: 0.6,
  power: 1.7,
  carry: 0.25,
  cushion: 0.97,
  drag: 0.25,
});
export const { way, at, depth, cx: CX, mid: MID } = table.court;
export const OVERTIME = 30;
export const clock = sportClock({ rate: RATE, ready: 0.6, pause: 1.3, overtime: OVERTIME });
export const secondsFor = (goal: number) => (goal <= 3 ? 90 : goal <= 7 ? 180 : 240);

export interface State extends SportFlow {
  m: Mallet[];
  puck: Body;
  /** The half the puck is in, and for how many steps. */
  half: SportSide;
  held: number;
  /** Steps the puck has crawled. */
  slow: number;
  /** Who struck last, or -1, and steps since. */
  by: number;
  age: number;
  /** How hard the latest strike and rail hit were, in hundredths. */
  hit: number;
  rail: number;
  post: boolean;
  /** Strikes since the last goal. */
  rally: number;
  /** Whether the puck has come off a long rail since the last strike. */
  banked: boolean;
  taps: number[];
  /** Steps left of each mallet's lunge, and its direction. */
  lunge: number[];
  lx: number[];
  ly: number[];
  luck: [number, number, number];
}

const LUNGE = 7;
const LUNGE_SPEED = 1700;
const SLOW = 160;

export function start(goal: number, random: Random): State {
  const first = random.int(0, 1);
  return {
    ...clock.start({ goal, seconds: secondsFor(goal) }),
    m: [0, 1].map((i) => table.place({ x: at(i, HOME), y: MID })),
    puck: table.rest({ x: at(first, SERVE), y: MID }),
    half: first,
    held: 0,
    slow: 0,
    by: -1,
    age: 0,
    hit: 0,
    rail: 0,
    post: false,
    rally: 0,
    banked: false,
    taps: [0, 0],
    lunge: [0, 0],
    lx: [0, 0],
    ly: [0, 0],
    luck: drawLuck(random),
  };
}

/** Sets the puck down in `side`'s half, clear of their mallet. */
export function serve(s: State, side: SportSide, random: Random) {
  const m = s.m[side];
  const spots = [
    [SERVE, 0],
    [SERVE, -130],
    [SERVE, 130],
    [SERVE + 90, 0],
    [SERVE - 90, 0],
  ];
  let spot = { x: at(side, SERVE), y: MID };
  for (const [d, o] of spots) {
    const p = { x: at(side, d), y: MID + o };
    if (Math.sqrt((p.x - m.x) ** 2 + (p.y - m.y) ** 2) > table.reach + 40) {
      spot = p;
      break;
    }
  }
  s.puck = table.rest(spot);
  s.half = side;
  s.held = s.slow = s.age = s.rally = s.hit = s.rail = 0;
  s.post = s.banked = false;
  s.by = -1;
  s.lunge = [0, 0];
  s.luck = drawLuck(random);
}

/** With keys, the action button lunges through a nearby puck or straight ahead. */
function steer(s: State, i: number, pad: Pad): Pad {
  const m = s.m[i];
  if (pad.pressed && !pad.pointing && !s.lunge[i] && s.phase === 'play') {
    let dx = pad.x;
    let dy = pad.y;
    const px = s.puck.x - m.x;
    const py = s.puck.y - m.y;
    const d = Math.sqrt(px * px + py * py) || 1;
    const pushed = dx !== 0 || dy !== 0;
    const k = Math.sqrt(dx * dx + dy * dy) || 1;
    if (d < 220 && px * way(i) > 0 && (!pushed || (px * dx + py * dy) / (d * k) > 0.6)) {
      // Lean the strike a little the way the keys push.
      dx = px / d + (dx / k) * 0.3;
      dy = py / d + (dy / k) * 0.3;
    } else if (!pushed) dx = way(i);
    const n = Math.sqrt(dx * dx + dy * dy) || 1;
    s.lx[i] = roundTo(dx / n);
    s.ly[i] = roundTo(dy / n);
    s.lunge[i] = LUNGE;
  }
  if (s.lunge[i] > 0) {
    s.lunge[i]--;
    const by = LUNGE_SPEED / RATE;
    return { ...pad, x: m.x + s.lx[i] * by, y: m.y + s.ly[i] * by, pointing: true };
  }
  return pad;
}

/** Keeps a crawling puck where it can be played. */
function liven(s: State) {
  const b = s.puck;
  const v = Math.sqrt(b.vx * b.vx + b.vy * b.vy);
  const along = Math.abs(b.vx);
  // A puck bouncing straight across drifts toward one end.
  if (v > SLOW && along < v * 0.12 && s.age > 20) b.vx = roundTo(b.vx + way(s.half) * 4, 1);
  if (v > SLOW) {
    s.slow = 0;
    return;
  }
  if (s.slow < 999) s.slow++;
  const off = b.x - CX;
  // Nothing rests on the middle line.
  if (Math.abs(off) < 70) {
    const to = Math.abs(off) < 1 ? (s.by >= 0 ? way(s.by) : 1) : Math.sign(off);
    b.vx = roundTo(b.vx + to * 9, 1);
  }
  // A puck crawling along the goal line drifts back out.
  if (
    v > 0 &&
    Math.abs(b.y - MID) < MOUTH + R &&
    depth(s.half, b.x) < R * 1.5 &&
    along < Math.abs(b.vy)
  )
    b.vx = roundTo(b.vx + way(s.half) * 12, 1);
  if (s.slow < 20) return;
  const r = table.offRail(b);
  const room = M * 2 + 20;
  const inFront = Math.abs(b.y - MID) < MOUTH && depth(s.half, b.x) < room;
  if (r.gap < room || inFront) {
    // Drift off the rails and corners toward open table.
    const tx = at(s.half, 250) - b.x;
    const ty = clampTo(b.y, 170, H - 170) - b.y;
    const d = Math.sqrt(tx * tx + ty * ty) || 1;
    b.vx = roundTo(b.vx + (tx / d) * 7, 1);
    b.vy = roundTo(b.vy + (ty / d) * 7, 1);
  }
}

export function step(s: State, inputs: unknown[], random: Random) {
  if (s.over) return;
  const pads = [0, 1].map((i) => steer(s, i, readPad(inputs[i], s.taps, i)));
  s.hit = s.rail = 0;
  s.post = false;
  const b = s.puck;
  const phase = clock.tick(s, Math.abs(b.vx) > 500 && s.age < 90);
  if (phase === 'over') return;
  if (phase === 'restart') {
    table.idle(s.m, pads);
    serve(s, 1 - s.last, random);
    clock.ready(s);
    return;
  }
  if (phase !== 'play') {
    table.idle(s.m, pads);
    if (phase === 'pause' && s.call !== 'held' && b.vx !== 0) {
      table.coast(b);
      if (depth(1 - s.last, b.x) < -R * 2) b.vx = b.vy = 0;
    }
    return;
  }
  const { vy } = b;
  const got = table.step(b, s.m, pads);
  s.age = Math.min(999, s.age + 1);
  s.rail = Math.round(got.rail * 100);
  s.post = got.post;
  if (got.rail > 0 && vy * b.vy < 0 && Math.abs(b.y - MID) > H / 2 - CORNER) s.banked = true;
  if (got.by >= 0 && got.force >= 0.08) {
    s.hit = Math.round(got.force * 100);
    if (got.by !== s.by || s.age > 12) {
      s.rally = Math.min(99, s.rally + 1);
      s.luck = drawLuck(random);
    }
    s.by = got.by;
    s.age = 0;
    s.banked = false;
    s.lunge[got.by] = 0;
  }
  if (got.into >= 0) {
    // Let the puck run on into the goal.
    b.vx = roundTo(-way(got.into) * 400, 1);
    b.vy = roundTo(vy * 0.3, 1);
    const bank = s.banked && s.by === 1 - got.into && s.age < 150;
    clock.score(s, 1 - got.into, 1, bank ? 'bank' : 'goal');
    return;
  }
  liven(s);
  const side = table.court.half(b.x);
  if (side !== s.half && Math.abs(b.x - CX) > R) {
    s.half = side;
    s.held = 0;
  } else if (++s.held >= HOLD * RATE) {
    clock.pause(s, 'held', s.half, 1);
  }
}

/** Steps left before the puck in this half passes over, or -1 while that is far off. */
export function holdLeft(s: State) {
  const left = HOLD * RATE - s.held;
  return s.phase === 'play' && !s.over && left <= WARN * RATE ? left : -1;
}
