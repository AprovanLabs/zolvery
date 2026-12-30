// Each side is 16 counts along its own path: 0 waits off the board, 1-14 are
// squares, and 15 has finished. Squares 5-12 are the shared middle row.
import { stepAlong } from 'zolvery';

export const PIECES = 7;
export const START = 0;
export const HOME = 15;
export const DICE = 4;

export const isRosette = (at: number) => at === 4 || at === 8 || at === 14;
export const isShared = (at: number) => at >= 5 && at <= 12;
export const isSafe = (at: number) => !isShared(at) || at === 8;

export function opening(): number[][] {
  const side = () => [PIECES, ...Array<number>(HOME).fill(0)];
  return [side(), side()];
}

/**
 * Where square `at` of a path lies on the board: `along` runs 0-7 from the
 * end with the long block, and `lane` is 0 for the mover's own edge or 1 for
 * the middle.
 */
export function cellOf(at: number): { along: number; lane: number } {
  if (at <= 4) return { along: 4 - at, lane: 0 };
  if (at <= 12) return { along: at - 5, lane: 1 };
  return { along: 20 - at, lane: 0 };
}

/** Where a piece at `from` lands with `roll`, or -1. */
export function landing(sides: number[][], seat: number, from: number, roll: number): number {
  if (roll < 1 || from < START || from >= HOME || sides[seat][from] < 1) return -1;
  const to = stepAlong(from, roll, HOME);
  if (to < 0 || to === HOME) return to;
  if (sides[seat][to] > 0) return -1;
  if (to === 8 && sides[1 - seat][to] > 0) return -1;
  return to;
}

export function choices(sides: number[][], seat: number, roll: number): number[] {
  const out: number[] = [];
  if (roll < 1) return out;
  for (let from = START; from < HOME; from++)
    if (landing(sides, seat, from, roll) >= 0) out.push(from);
  return out;
}

/** Moves a piece in place. Returns true on a capture. */
export function advance(sides: number[][], seat: number, from: number, to: number): boolean {
  sides[seat][from]--;
  sides[seat][to]++;
  const other = sides[1 - seat];
  if (isShared(to) && other[to] > 0) {
    other[to] = 0;
    other[START]++;
    return true;
  }
  return false;
}

export function retreat(sides: number[][], seat: number, from: number, to: number, hit: boolean) {
  sides[seat][from]++;
  sides[seat][to]--;
  if (hit) {
    sides[1 - seat][to] = 1;
    sides[1 - seat][START]--;
  }
}
