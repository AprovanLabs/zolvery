// How a thrown disc travels: fast off the hand, slowing as it glides in.
import { clampTo, type SportSpot } from 'zolvery';

export const W = 1000;
export const H = 580;
export const RATE = 60;
/** Longest throw. */
export const RANGE = 430;
/** Shortest throw. */
export const NEAR = 70;
/** Height the disc leaves the hand and arrives at. */
export const HAND = 24;
/** Highest a standing player reaches. */
export const HIGH = 62;

/** A throw: [from x, from y, to x, to y, bow, steps to arrive, peak height]. */
export type Flight = [number, number, number, number, number, number, number];

/** How much faster the disc leaves than its average pace. */
const EASE = 0.45;

export const len = (x: number, y: number) => Math.sqrt(x * x + y * y);

/** Seconds a throw of length `d` takes to arrive. */
export function flightTime(d: number, curved: boolean, quick = false) {
  // Long throws hang, which gives defenders time to close.
  const hang = Math.max(0, d - 220) / 800;
  const t = (curved ? 0.36 + d / 520 : 0.22 + d / 620) + hang;
  return quick ? t * 0.86 : t;
}

/** How far a curved throw of length `d` bows out. */
export const bowFor = (d: number) => clampTo(d * 0.24, 32, 92);

/** Plans a throw. `bow` is how far the path swings to the right of travel, 0 for straight. */
export function plan(a: SportSpot, b: SportSpot, bow: number, quick = false): Flight {
  const d = len(b.x - a.x, b.y - a.y);
  const curved = bow !== 0;
  const far = clampTo((d - 120) / 260, 0, 1);
  // Longer throws climb over the middle of the field and come down to be caught.
  const peak = curved ? 42 + far * 60 : 36 + far * 70;
  return [
    Math.round(a.x),
    Math.round(a.y),
    Math.round(b.x),
    Math.round(b.y),
    Math.round(bow),
    Math.max(8, Math.round(flightTime(d, curved, quick) * RATE)),
    Math.round(peak),
  ];
}

/** Steps a disc glides on past its mark before it lands. */
export const tail = (f: Flight) => Math.round(14 + f[5] * 0.22);

/** The point `u` of the way along the path, from 0 to 1. */
export function along(f: Flight, u: number): SportSpot {
  const [ax, ay, bx, by, bow] = f;
  const dx = bx - ax;
  const dy = by - ay;
  let x = ax + dx * u;
  let y = ay + dy * u;
  if (bow) {
    const d = len(dx, dy) || 1;
    // A disc breaks late: it swings out early and comes back in.
    const k = 4 * bow * u * (1 - u) * (1.15 - 0.3 * u);
    x -= (dy / d) * k;
    y += (dx / d) * k;
  }
  return { x, y };
}

/** Share of the path covered after `steps`. */
export function covered(f: Flight, steps: number) {
  const t = clampTo(steps / f[5], 0, 1);
  return t * (1 + EASE - EASE * t);
}

/** Where the disc is `steps` after release. */
export function discAt(f: Flight, steps: number): { x: number; y: number; z: number } {
  const n = f[5];
  if (steps <= n) {
    const u = covered(f, steps);
    const p = along(f, u);
    const t = steps / n;
    return { x: p.x, y: p.y, z: HAND + (f[6] - HAND) * 4 * t * (1 - t) };
  }
  const end = along(f, 1);
  const before = along(f, 0.95);
  const ex = end.x - before.x;
  const ey = end.y - before.y;
  const e = len(ex, ey) || 1;
  const v = ((e / 0.05) * (1 - EASE)) / n;
  const m = tail(f);
  const k = Math.min(m, steps - n);
  const go = v * (k - (0.4 * k * k) / m);
  return {
    x: clampTo(end.x + (ex / e) * go, 14, W - 14),
    y: clampTo(end.y + (ey / e) * go, 14, H - 14),
    z: HAND * (1 - (k / m) * (k / m)),
  };
}

/** Whether a standing player can reach the disc `steps` after release. */
export function reachable(f: Flight, steps: number) {
  if (steps >= f[5]) return true;
  const t = steps / f[5];
  return HAND + (f[6] - HAND) * 4 * t * (1 - t) <= HIGH;
}
