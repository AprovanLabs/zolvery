// How the runner moves. Distances are in course units, heights rise from the
// ground, and time is counted in steps. The generator and the simulation share
// this, so what one promises the other delivers.

export const RATE = 60;
/** Each of the three stretches of a course lasts half a minute. */
export const ZONE = 30 * RATE;
export const ZONES = 3;
export const LENGTH = ZONE * ZONES;

export const SIZE = 36;
const SLOW = 5;
const GAIN = 3;

export const GRAVITY = 0.85;
const FLOAT = 0.42;
export const FALL = 13;
export const JUMP = 11;
export const HOP = 10;
export const SPRING = 19;
export const BOUNCE = 12.5;
export const HOLD = 16;
/** Even a tap floats this long. */
export const TAP = 5;
/** Steps of gliding in one flight, and how fast a glide sinks. */
export const GLIDE = 40;
export const SINK = 2.6;

export const speedAt = (t: number) => SLOW + (GAIN * Math.min(t, LENGTH)) / LENGTH;
/** Distance covered after `t` steps. */
export const distAt = (t: number) => SLOW * t + (GAIN * t * (t + 1)) / (2 * LENGTH);
/** Speed of the runner on reaching `x`. */
export const speedBy = (x: number) => Math.sqrt(SLOW * SLOW + (2 * GAIN * x) / LENGTH);
export const COURSE = Math.round(distAt(LENGTH));

/** What moves through the air. */
export interface Flight {
  y: number;
  vy: number;
  /** Steps of lighter gravity left while rising. */
  hold: number;
  /** Whether letting go may cut the rise short. */
  cut: boolean;
  glide: number;
  /** Whether holding now glides. */
  wings: boolean;
  gliding: boolean;
}

export function launch(f: Flight, vy: number, hold: number, cut: boolean, wings: boolean) {
  f.vy = vy;
  f.hold = hold;
  f.cut = cut;
  f.wings = wings;
  f.gliding = false;
}

/** One step through the air. */
export function fly(f: Flight, held: boolean) {
  if (f.cut && !held && f.hold <= HOLD - TAP) f.hold = 0;
  f.vy -= f.hold > 0 && f.vy > 0 ? FLOAT : GRAVITY;
  if (f.hold > 0) f.hold--;
  if (f.vy < -FALL) f.vy = -FALL;
  f.gliding = f.wings && held && f.glide > 0 && f.vy < -SINK;
  if (f.gliding) {
    f.vy = -SINK;
    f.glide--;
  }
  f.y += f.vy;
}

export const flight = (y: number, glide = GLIDE): Flight => ({
  y,
  vy: 0,
  hold: 0,
  cut: false,
  glide,
  wings: false,
  gliding: false,
});

/**
 * Heights on each step of a flight from `from` until it comes down to `to`.
 * `hopAt` adds a second hop on that step.
 */
export function trace(
  vy: number,
  held: boolean,
  from = 0,
  to = from,
  hopAt = 0,
  glide = 0,
  cut = true,
): number[] {
  const f = flight(from, glide);
  launch(f, vy, cut ? HOLD : 0, cut, glide > 0 && !hopAt);
  const out = [from];
  for (let t = 1; t < 160; t++) {
    if (t === hopAt) launch(f, HOP, HOLD, true, glide > 0);
    fly(f, held);
    if (f.vy <= 0 && f.y <= to) {
      out.push(to);
      break;
    }
    out.push(f.y);
  }
  return out;
}
