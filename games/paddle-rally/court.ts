import {
  approach,
  arena,
  type Body,
  clampTo,
  type Pad,
  type Random,
  readPad,
  roundTo,
  type Seat,
} from 'zolvery';

export const RATE = 60;
export const LENGTH = RATE * 300;
export const W = 960;
export const H = 600;
export const R = 13;
/** Distance of each paddle's face from its end. */
export const FACE = 64;
export const THICK = 18;
export const HALF = 58;
const PADDLE = 760;
const SERVE = 470;
const FASTEST = 980;
const WAIT = 70;

export const COURT = arena({
  width: W,
  height: H,
  radius: R,
  cushion: 1,
  edges: 'none',
  walls: [
    { from: [-200, 0], to: [W + 200, 0] },
    { from: [-200, H], to: [W + 200, H] },
  ],
});

export interface State {
  goal: number;
  scores: number[];
  /** Height of each paddle's middle. */
  pads: number[];
  ball: Body;
  speed: number;
  hits: number;
  /** Steps until the ball is served. */
  wait: number;
  /** The seat the next serve goes toward. */
  to: Seat;
  /** The seat that scored last, or -1. */
  last: Seat;
  /** Where a computer player misjudges this shot. */
  miss: number;
  t: number;
  over: boolean;
}

export const faceOf = (seat: Seat) => (seat ? W - FACE : FACE);
export const way = (seat: Seat) => (seat ? -1 : 1);

export function start(goal: number, random: Random): State {
  return {
    goal,
    scores: [0, 0],
    pads: [H / 2, H / 2],
    ball: { x: W / 2, y: H / 2, vx: 0, vy: 0 },
    speed: SERVE,
    hits: 0,
    wait: 50,
    to: random.int(0, 1),
    last: -1,
    miss: 0,
    t: 0,
    over: false,
  };
}

/** Sends the ball toward `seat` at `slope`, from -1 (steeply up) to 1. */
function launch(s: State, seat: Seat, slope: number) {
  const k = clampTo(slope, -1, 1) * 1.25;
  const n = Math.sqrt(1 + k * k);
  s.ball.vx = roundTo((-way(seat) * s.speed) / n);
  s.ball.vy = roundTo((k * s.speed) / n);
}

function slide(y: number, pad: Pad) {
  const most = PADDLE / RATE;
  const next = pad.pointing ? approach(y, pad.y, most * 1.3) : y + pad.y * most;
  return roundTo(clampTo(next, HALF, H - HALF));
}

export function step(s: State, inputs: unknown[], random: Random) {
  if (s.over) return;
  s.t++;
  for (let i = 0; i < 2; i++) s.pads[i] = slide(s.pads[i], readPad(inputs[i]));
  if (s.t >= LENGTH - 1) {
    s.over = true;
    return;
  }
  if (s.wait > 0) {
    if (--s.wait > 0) return;
    s.speed = SERVE;
    s.hits = 0;
    s.miss = roundTo(random.next() * 2 - 1);
    launch(s, s.to, (random.next() < 0.5 ? -1 : 1) * (0.2 + random.next() * 0.4));
    return;
  }
  COURT.fly(s.ball, 1 / RATE, {
    meet(b, within) {
      const seat = b.vx < 0 ? 0 : 1;
      const line = faceOf(seat) + way(seat) * R;
      const gap = (line - b.x) * -way(seat);
      if (gap < -THICK || !b.vx) return null;
      const t = Math.max(0, gap / Math.abs(b.vx));
      if (t > within) return null;
      if (Math.abs(b.y + b.vy * t - s.pads[seat]) > HALF + R * 0.8) return null;
      return { t, index: seat, normal: [way(seat), 0] };
    },
    bump(b, hit) {
      if (hit.kind !== 'block') return;
      const seat = hit.index;
      const off = (b.y - s.pads[seat]) / (HALF + R * 0.5);
      s.hits++;
      s.speed = Math.min(FASTEST, Math.round(s.speed * 1.06 + 8));
      s.miss = roundTo(random.next() * 2 - 1);
      b.x = faceOf(seat) + way(seat) * R;
      launch(s, 1 - seat, Math.abs(off) < 0.08 ? (off < 0 ? -0.08 : 0.08) : off);
      return true;
    },
  });
  const out = s.ball.x < -R ? 1 : s.ball.x > W + R ? 0 : -1;
  if (out < 0) return;
  s.scores[out]++;
  s.last = out;
  s.to = 1 - out;
  s.ball = { x: W / 2, y: H / 2, vx: 0, vy: 0 };
  if (s.scores[out] >= s.goal) s.over = true;
  else s.wait = WAIT;
}

/** Where the ball crosses the line at `x`, counting bounces off the walls. */
export function crossing(b: Body, x: number) {
  if (!b.vx) return b.y;
  const span = H - 2 * R;
  const y = b.y - R + (b.vy * (x - b.x)) / b.vx;
  const m = ((y % (2 * span)) + 2 * span) % (2 * span);
  return R + (m > span ? 2 * span - m : m);
}
