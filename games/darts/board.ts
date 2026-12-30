// The dartboard, centered on (0, 0) with y growing down.
import type { Point } from 'zolvery';

/** Numbers clockwise from the top. */
export const ORDER = [20, 1, 18, 4, 13, 6, 10, 15, 2, 17, 3, 19, 7, 16, 8, 11, 14, 9, 12, 5];

/** Radii of the rings. The thin rings are a little wider than on a real board. */
export const BULL = 14;
export const OUTER = 32;
export const TREBLE = [112, 132];
export const DOUBLE = [184, 204];
export const EDGE = 260;

// Sines of multiples of 18 degrees, so rules need no trigonometry.
const SIN = [0, 0.309017, 0.587785, 0.809017, 0.951057, 1];
const sine = (k: number) => {
  const i = ((k % 20) + 20) % 20;
  if (i <= 5) return SIN[i];
  if (i <= 10) return SIN[10 - i];
  if (i <= 15) return -SIN[i - 10];
  return -SIN[20 - i];
};

/** Unit direction to the middle of wedge `i`. */
export const heading = (i: number): Point => [sine(i), -sine(i + 5)];

export interface Hit {
  /** 1 to 20, 25 for the bull, or 0 for a miss. */
  n: number;
  times: number;
}

export const value = (h: Hit) => h.n * h.times;

export function hitAt([x, y]: Point): Hit {
  const d = Math.sqrt(x * x + y * y);
  if (d <= BULL) return { n: 25, times: 2 };
  if (d <= OUTER) return { n: 25, times: 1 };
  if (d > DOUBLE[1]) return { n: 0, times: 0 };
  let best = 0;
  let top = -Infinity;
  for (let i = 0; i < 20; i++) {
    const [hx, hy] = heading(i);
    const dot = x * hx + y * hy;
    if (dot > top) {
      top = dot;
      best = i;
    }
  }
  const times = d >= DOUBLE[0] ? 2 : d >= TREBLE[0] && d <= TREBLE[1] ? 3 : 1;
  return { n: ORDER[best], times };
}

/** The middle of the bed that scores `h`. */
export function spotFor(h: Hit): Point {
  if (h.n === 25) return h.times === 2 ? [0, 0] : [0, -(BULL + OUTER) / 2];
  const [hx, hy] = heading(ORDER.indexOf(h.n));
  const r =
    h.times === 3
      ? (TREBLE[0] + TREBLE[1]) / 2
      : h.times === 2
        ? (DOUBLE[0] + DOUBLE[1]) / 2
        : (TREBLE[1] + DOUBLE[0]) / 2;
  return [hx * r, hy * r];
}

export function nameOf(h: Hit) {
  if (!h.n) return 'Miss';
  if (h.n === 25) return h.times === 2 ? 'Bull' : '25';
  return `${h.times === 3 ? 'T' : h.times === 2 ? 'D' : ''}${h.n}`;
}
