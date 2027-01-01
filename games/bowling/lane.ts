// A bowling lane and the bodies on it. Lengths are centimeters: x runs across
// the lane from its middle and y runs from the foul line toward the pins.
// Like the kit's arena, this uses only arithmetic and `Math.sqrt`, so a view
// replays exactly what the rules computed.
import { type Body, clampTo, type Impact, type Point, refuse } from 'zolvery';

/** Half the width of the lane. */
export const HALF = 52.5;
/** Width of each gutter. */
export const GUTTER = 20;
/** Distance from the foul line to the head pin. */
export const HEAD = 1000;
/** Where the pin deck ends and the pit begins. */
export const PIT = HEAD + 110;
export const BALL = 11;
export const PIN = 6.5;
/** Gap between neighboring pins. */
export const GAP = 30.5;

/** The ten pin spots, head pin first, each row from left to right. */
export const SPOTS: Point[] = [];
for (let row = 0; row < 4; row++)
  for (let k = 0; k <= row; k++) SPOTS.push([(k - row / 2) * GAP, HEAD + row * 26.4]);

export const FULL = 1023;
export const up = (rack: number, i: number) => ((rack >> i) & 1) === 1;
export function count(rack: number) {
  let n = 0;
  for (let i = 0; i < 10; i++) if (up(rack, i)) n++;
  return n;
}

/** One throw. Every field is a whole number. */
export interface Throw {
  /** Where the ball leaves the foul line, in tenths of a centimeter. */
  at: number;
  /** Where it crosses the head pin's line, in tenths of a centimeter. */
  to: number;
  /** Sideways curve, from -100 (bends left) to 100 (bends right). */
  hook: number;
  /** From 0 to 100. */
  power: number;
}

export const MOST_AT = 440;
export const MOST_TO = 700;

export function toThrow(at: number, to: number, hook: number, power: number): Throw {
  return {
    at: Math.round(clampTo(at * 10, -MOST_AT, MOST_AT)) + 0,
    to: Math.round(clampTo(to * 10, -MOST_TO, MOST_TO)) + 0,
    hook: Math.round(clampTo(hook, -100, 100)) + 0,
    power: Math.round(clampTo(power, 0, 100)) + 0,
  };
}

const whole = (v: unknown, lo: number, hi: number) =>
  Number.isInteger(v) && (v as number) >= lo && (v as number) <= hi;

export function checkThrow(value: unknown): Throw {
  const v = value as Throw;
  if (!v || typeof v !== 'object') refuse('Aim a throw first');
  if (!whole(v.at, -MOST_AT, MOST_AT)) refuse('Start on the lane');
  if (!whole(v.to, -MOST_TO, MOST_TO)) refuse('Aim down the lane');
  if (!whole(v.hook, -100, 100)) refuse('That hook is not possible');
  if (!whole(v.power, 0, 100)) refuse('That throw has no strength');
  return { at: v.at + 0, to: v.to + 0, hook: v.hook + 0, power: v.power + 0 };
}

/** Speed of the ball in centimeters a second. */
export const speedOf = (power: number) => 560 + power * 5.4;

/** How far a hooked path bows out from the straight line. Faster balls bend less. */
const bow = (t: Throw) => (t.hook / 100) * 34 * (1.25 - t.power * 0.005);

/** The share of the bend still ahead at `u` (0 at the foul line, 1 at the head pin). */
const bend = (u: number) => u * u * u;

/** The `to` that carries a throw through (x, y) on the pin deck. */
export function through(at: number, x: number, y: number, hook: number, power: number) {
  const k = bow({ at: 0, to: 0, hook, power });
  const past = (y - HEAD) / HEAD;
  return (x - (2 * k - at) * past) / (1 + past);
}

/** Where across the lane the ball is `y` down it, before it meets anything. */
export function pathX(t: Throw, y: number): number {
  const a = t.at / 10;
  const b = t.to / 10;
  const u = y / HEAD;
  const k = bow(t);
  if (u > 1) return b + (b - a + 2 * k) * (u - 1);
  return a + (b - a) * u + k * (bend(u) - u);
}

/** Sideways travel per centimeter down the lane at the head pin. */
export const entry = (t: Throw) => ((t.to - t.at) / 10 + 2 * bow(t)) / HEAD;

/** How far down the lane the ball drops into a gutter, or -1. */
export function gutterAt(t: Throw): number {
  for (let y = 10; y <= PIT; y += 10) {
    const x = pathX(t, y);
    if (x > HALF || x < -HALF) return y;
  }
  return -1;
}

/** A small, repeatable nudge for each pin of a rack, so no two racks stand quite alike. */
function nudge(seed: number, i: number): number {
  let h = (Math.imul(seed, 2654435) + (i + 1) * 40503) >>> 0;
  h = Math.imul(h ^ (h >>> 15), 2246822507) >>> 0;
  h = Math.imul(h ^ (h >>> 13), 3266489909) >>> 0;
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296 - 0.5;
}

export function spotOf(seed: number, i: number): Point {
  return [SPOTS[i][0] + nudge(seed, i) * 2.2, SPOTS[i][1] + nudge(seed, i + 10) * 2.2];
}

interface Piece extends Body {
  /** -1 for the ball, else the pin. */
  i: number;
  r: number;
  m: number;
  /** Seconds into the roll when it was knocked, or -1. */
  fell: number;
  /** Direction it was knocked in. */
  dx: number;
  dy: number;
  hard: number;
  gone: number;
  wobble: number;
}

export interface Knocked {
  t: number;
  dx: number;
  dy: number;
  hard: number;
  gone: number;
}

export interface Rolled {
  /** Pins left standing. */
  left: number;
  knocked: number;
  gutter: boolean;
  /** Seconds until the ball reaches the head pin's line. */
  arrive: number;
  /** Seconds until everything has settled. */
  time: number;
  /** Body 0 is the ball and bodies 1 to 10 the pins. */
  hits: Impact[];
  cost: number;
  /** With `record`: frames of x, y for the ball and each pin, from `start` on. */
  frames: number[][];
  start: number;
  falls: (Knocked | null)[];
  /** Pins that rocked and stayed up, with when. */
  rocks: number[];
  sunk: number;
}

export const RATE = 120;
const DT = 1 / RATE;
const LONGEST = 1.7;

const BOUNCE = 0.7;
const PIN_BOUNCE = 0.6;
const GROW_IN = 0.12;
const DRAG = 260;
const WALL = 0.55;

/** How well a throw's power carries pins, from 0 up to 1 around 65. */
export function carry(power: number) {
  const off = (power - 65) / (power < 65 ? 65 : 50);
  return Math.max(0, 1 - off * off);
}

/** Rolls one throw at the pins in `rack`. */
export function roll(rack: number, t: Throw, seed = 0, record = false): Rolled {
  const v = speedOf(t.power);
  const arrive = HEAD / v;
  const g = gutterAt(t);
  const out: Rolled = {
    left: rack,
    knocked: 0,
    gutter: g >= 0 && g < HEAD,
    arrive,
    time: arrive + 0.5,
    hits: [],
    cost: 100,
    frames: [],
    start: arrive,
    falls: Array(10).fill(null),
    rocks: Array(10).fill(-1),
    sunk: PIT / v,
  };
  if (out.gutter) return out;

  const y0 = HEAD - 30;
  out.start = y0 / v;
  const slope = entry(t);
  const n = Math.sqrt(1 + slope * slope);
  // On the deck, speed varies less than on the lane, and `carry` does the rest.
  const w = 850 + (v - 850) * 0.3;
  const ball: Piece = {
    i: -1,
    x: pathX(t, y0),
    y: y0,
    vx: (w * slope) / n,
    vy: w / n,
    r: BALL,
    m: 3,
    fell: 0,
    dx: 0,
    dy: 1,
    hard: 0,
    gone: -1,
    wobble: -1,
  };
  // A hooked ball at a middling-fast pace drives through and scatters pins wider.
  const sweet = carry(t.power);
  const spin = Math.min(1, Math.abs(t.hook) / 70) * (0.3 + 0.7 * sweet);
  ball.m = 3 + 1.4 * spin + sweet;
  const grow = 1.5 + 2.5 * spin + 2 * sweet;
  const topple = 105 + 120 * (1 - sweet) - 24 * spin;
  const all: Piece[] = [ball];
  for (let i = 0; i < 10; i++) {
    if (!up(rack, i)) continue;
    const [x, y] = spotOf(seed, i);
    all.push({
      i,
      x,
      y,
      r: PIN,
      m: 1,
      vx: 0,
      vy: 0,
      fell: -1,
      dx: 0,
      dy: 0,
      hard: 0,
      gone: -1,
      wobble: -1,
    });
  }
  const snap = () => {
    const f: number[] = Array(22).fill(Number.NaN);
    for (const p of all) {
      if (p.gone >= 0) continue;
      f[(p.i + 1) * 2] = p.x;
      f[(p.i + 1) * 2 + 1] = p.y;
    }
    out.frames.push(f);
  };
  if (record) snap();

  const knock = (p: Piece, now: number, hard: number, byBall: boolean) => {
    if (p.i < 0 || p.fell >= 0) return;
    const s = Math.sqrt(p.vx * p.vx + p.vy * p.vy);
    if (s < (byBall ? 15 : topple)) {
      if (p.wobble < 0 && s > 8) p.wobble = now;
      p.vx = 0;
      p.vy = 0;
      return;
    }
    p.fell = now;
    p.dx = p.vx / s;
    p.dy = p.vy / s;
    p.hard = Math.max(hard, s);
  };

  const wall = HALF + GUTTER;
  const steps = Math.round(LONGEST * RATE);
  let step = 0;
  let lastHit = 0;
  for (; step < steps; step++) {
    const now = out.start + step * DT;
    let moving = false;
    for (const p of all) {
      if (p.gone >= 0 || p.fell < 0) continue;
      if (p.i >= 0) {
        const age = now - p.fell;
        p.r = PIN + grow * (age < GROW_IN ? age / GROW_IN : 1);
        const s = Math.sqrt(p.vx * p.vx + p.vy * p.vy);
        const slow = DRAG * DT;
        if (s <= slow + 10) {
          p.vx = 0;
          p.vy = 0;
          continue;
        }
        const k = (s - slow) / s;
        p.vx *= k;
        p.vy *= k;
      }
      moving = true;
      p.x += p.vx * DT;
      p.y += p.vy * DT;
      if (p.i < 0) {
        if (p.x > HALF || p.x < -HALF) {
          // Into the channel beside the deck.
          p.x = p.x > 0 ? HALF + GUTTER / 2 : -HALF - GUTTER / 2;
          p.vx = 0;
          p.r = 0;
        }
      } else if (p.x > wall - PIN || p.x < -wall + PIN) {
        const side = p.x > 0 ? 1 : -1;
        p.x = side * (wall - PIN);
        if (p.vx * side > 0) {
          if (record && p.vx * side > 80)
            out.hits.push({ body: p.i + 1, other: -1, t: now, force: (p.vx * side) / 900 });
          p.vx = -p.vx * WALL;
        }
      }
      if (p.y > PIT || p.y < HEAD - 200) {
        p.gone = now;
        if (p.i < 0) out.sunk = now;
      }
    }
    for (let a = 0; a < all.length; a++) {
      const A = all[a];
      if (A.gone >= 0 || A.fell < 0 || A.r === 0) continue;
      for (let b = 0; b < all.length; b++) {
        const B = all[b];
        if (b === a || B.gone >= 0 || B.r === 0) continue;
        if (B.fell >= 0 && b < a) continue;
        const dx = B.x - A.x;
        const dy = B.y - A.y;
        const reach = A.r + B.r;
        const d2 = dx * dx + dy * dy;
        out.cost++;
        if (d2 >= reach * reach || d2 === 0) continue;
        const d = Math.sqrt(d2);
        const nx = dx / d;
        const ny = dy / d;
        const closing = (A.vx - B.vx) * nx + (A.vy - B.vy) * ny;
        if (closing <= 0) continue;
        const e = A.i < 0 || B.i < 0 ? BOUNCE : PIN_BOUNCE;
        const j = ((1 + e) * closing) / (1 / A.m + 1 / B.m);
        A.vx -= (j / A.m) * nx;
        A.vy -= (j / A.m) * ny;
        B.vx += (j / B.m) * nx;
        B.vy += (j / B.m) * ny;
        knock(A, now, closing, false);
        knock(B, now, closing, A.i < 0);
        if (closing > 40) {
          lastHit = now;
          if (record)
            out.hits.push({ body: A.i + 1, other: B.i + 1, t: now, force: closing / 900 });
        }
      }
    }
    if (record) snap();
    if (!moving || (ball.gone >= 0 && now - lastHit > 0.7)) break;
  }
  out.time = out.start + (step + 1) * DT;
  for (const p of all) {
    if (p.i < 0) continue;
    if (p.fell >= 0) {
      out.left &= ~(1 << p.i);
      out.knocked++;
      out.falls[p.i] = { t: p.fell, dx: p.dx, dy: p.dy, hard: p.hard, gone: p.gone };
    } else out.rocks[p.i] = p.wobble;
  }
  return out;
}

/** Whether the pins left form a split: the head pin down and a gap between them. */
export function isSplit(rack: number): boolean {
  if (up(rack, 0) || count(rack) < 2) return false;
  const seen = [0, 0, 0, 0, 0, 0, 0, 0, 0, 0];
  const first = SPOTS.findIndex((_, i) => up(rack, i));
  const todo = [first];
  seen[first] = 1;
  let reached = 1;
  while (todo.length) {
    const a = SPOTS[todo.pop()!];
    for (let i = 0; i < 10; i++) {
      if (!up(rack, i) || seen[i]) continue;
      const dx = SPOTS[i][0] - a[0];
      const dy = SPOTS[i][1] - a[1];
      if (dx * dx + dy * dy < (GAP + 1) * (GAP + 1)) {
        seen[i] = 1;
        reached++;
        todo.push(i);
      }
    }
  }
  return reached < count(rack);
}
