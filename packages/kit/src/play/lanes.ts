// The lanes that pieces face each other across.
import type { Seat } from '../api';

/** A place on a board of lanes, where `sides[seat][lane]` holds a piece or null. */
export interface LaneSpot {
  seat: Seat;
  lane: number;
}

/**
 * Pieces picked out from one place: `here` is your piece in that lane,
 * `across` the rival's, `beside` your neighbors, `others` your other pieces,
 * `mine` and `theirs` a whole side, and `all` everyone.
 */
export type LaneAim = 'here' | 'across' | 'beside' | 'others' | 'mine' | 'theirs' | 'all';

/** The occupied places `aim` picks out for `seat` from `lane` on a two-sided board. */
export function laneTargets<P>(
  sides: readonly (readonly (P | null)[])[],
  seat: Seat,
  lane: number,
  aim: LaneAim,
): LaneSpot[] {
  const out: LaneSpot[] = [];
  const rival = 1 - seat;
  const take = (s: Seat, l: number) => {
    if (sides[s][l] != null) out.push({ seat: s, lane: l });
  };
  const n = sides[seat].length;
  if (aim === 'here') take(seat, lane);
  else if (aim === 'across') take(rival, lane);
  else if (aim === 'beside') {
    take(seat, lane - 1);
    take(seat, lane + 1);
  } else {
    if (aim !== 'theirs')
      for (let l = 0; l < n; l++) if (aim !== 'others' || l !== lane) take(seat, l);
    if (aim === 'theirs' || aim === 'all') for (let l = 0; l < n; l++) take(rival, l);
  }
  return out;
}

/** The empty lanes of one side. */
export function openLanes<P>(side: readonly (P | null)[]): number[] {
  const out: number[] = [];
  for (let l = 0; l < side.length; l++) if (side[l] == null) out.push(l);
  return out;
}

/** Whether `value` from a move names one of `count` lanes. */
export const isLane = (value: unknown, count: number): value is number =>
  typeof value === 'number' && Number.isInteger(value) && value >= 0 && value < count;

/**
 * Two pieces of strength `a` and `b` clash, and each loses the other's
 * strength. `guardA` and `guardB` soften the blow each takes. Returns what
 * each has left, never below 0.
 */
export function clash(a: number, b: number, guardA = 0, guardB = 0): [number, number] {
  return [Math.max(0, a - Math.max(0, b - guardA)), Math.max(0, b - Math.max(0, a - guardB))];
}
