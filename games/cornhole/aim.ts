// The lane as drawn from above, and the throw an aim on it makes. On the
// table x runs from the hand toward the board and y across it.
import { arena, clampTo, type Point, type Shot } from 'zolvery';
import { aimAt, HAND, L, R, type Style, type Throw, W } from './board';

/** Grass drawn between the hand and the board. The rules use a longer lane. */
const GAP = 250;
const FOOT = 50;
const BEHIND = 110;
const SIDE = 120;
const LANE = HAND[1] - L;

export const LENGTH = FOOT + GAP + L + BEHIND;
export const BREADTH = W + 2 * SIDE;
export const TABLE = arena({ width: LENGTH, height: BREADTH, radius: R, edges: 'open' });

/** How far along the table a depth on the lane is drawn. */
export const along = (y: number) =>
  y <= L ? FOOT + GAP + (L - y) : FOOT + GAP * (1 - (y - L) / LANE);

export const onTable = ([x, y]: Point): Point => [along(y), SIDE + x];
export const HAND_AT = onTable(HAND);

/** How far an aim wanders across and along the lane. */
export const DRIFT: Record<Style, Point> = { slide: [44, 95], lob: [42, 76] };
/** The nearest and farthest depth an aim reaches. */
const NEAR = 470;
const FAR = -120;
/** Widest an aim goes past either side of the board. */
const WIDE = 60;
/** How far the aim turns either way, in degrees. */
export const ARC = 30;

/** The mark a shot on the table aims at. */
export function markFor(shot: Shot): Point {
  const y = NEAR + ((FAR - NEAR) * shot.power) / 1000;
  const slope = shot.y / Math.max(1, shot.x);
  return [clampTo(HAND[0] + slope * (along(y) - FOOT), -WIDE, W + WIDE), y];
}

/** The direction and power on the table that aim at mark `p`. */
export function aimFor(p: Point): { toward: Point; power: number } {
  return {
    toward: [along(p[1]) - FOOT, p[0] - HAND[0]],
    power: clampTo((p[1] - NEAR) / (FAR - NEAR), 0.01, 1),
  };
}

/** Where an unsteady aim has wandered `t` seconds in, each way within -1 to 1. */
export function wander(t: number, seed: number): Point {
  const a = seed * 2.4;
  return [
    0.7 * Math.sin(t * 2.6 + a) + 0.3 * Math.sin(t * 4.3 + a * 1.7),
    0.75 * Math.sin(t * 2.1 + a * 0.6 + 1) + 0.25 * Math.sin(t * 3.9 + a * 2.3),
  ];
}

/** The throw released while the aim has wandered. */
export function released(at: Point, drift: Point, style: Style): Throw {
  const d = DRIFT[style];
  return aimAt([at[0] + drift[0] * d[0], at[1] + drift[1] * d[1]], style);
}
