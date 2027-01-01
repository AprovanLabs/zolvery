// A path of 19 squares that both sides walk the same way. `path[i]` holds the
// seat of the piece on square i, or -1. The two places after the last square
// count the pieces each seat has brought home.
import { stepAlong } from 'zolvery';

export const COLS = 5;
export const ROWS = 4;
/** The last cell of the board is the finish. */
export const SQUARES = COLS * ROWS - 1;
export const PIECES = 4;
/** Pieces home that win. */
export const GOAL = 3;
export const DICE = 4;
/** Where a piece goes when it leaves the path. */
export const OFF = SQUARES;
export const WATER = 14;
/** Where a piece that fell in the water comes back. */
export const LOTUS = 8;
/** Moves after which the side with more pieces home wins. */
export const LIMIT = 200;

export type Path = number[];

/** Pieces take turns along the path, with the front two traded to offset moving second. */
const LINEUP = [0, 1, 0, 1, 0, 1, 1, 0];

export function opening(): Path {
  const p = Array<number>(SQUARES + 2).fill(-1);
  LINEUP.forEach((seat, i) => {
    p[i] = seat;
  });
  p[SQUARES] = 0;
  p[SQUARES + 1] = 0;
  return p;
}

export const home = (p: Path, seat: number) => p[SQUARES + seat];

export function winner(p: Path): number {
  if (p[SQUARES] >= GOAL) return 0;
  if (p[SQUARES + 1] >= GOAL) return 1;
  return -1;
}

/** Whether the piece on square i stands beside another of its own. */
export function paired(p: Path, i: number): boolean {
  const s = p[i];
  return s >= 0 && ((i > 0 && p[i - 1] === s) || (i < SQUARES - 1 && p[i + 1] === s));
}

/** Where the piece on `from` lands, or -1 when it can't move. */
export function landing(p: Path, seat: number, from: number, by: number): number {
  if (by < 1 || from < 0 || from >= SQUARES || p[from] !== seat) return -1;
  const to = stepAlong(from, by, OFF, false);
  if (to === OFF || p[to] < 0) return to;
  return p[to] === seat || paired(p, to) ? -1 : to;
}

export function choices(p: Path, seat: number, by: number): number[] {
  const out: number[] = [];
  for (let i = 0; i < SQUARES; i++) if (p[i] === seat && landing(p, seat, i, by) >= 0) out.push(i);
  return out;
}

/** The lotus, or the nearest free square behind it. */
export function shore(p: Path): number {
  let i = LOTUS;
  while (p[i] >= 0) i--;
  return i;
}

/** Whether a piece hit on square i falls in the water. */
export const sinks = (i: number) => i > WATER && i < OFF;

/**
 * Moves a piece in place. Returns whether it hit an enemy, which earns
 * another throw.
 */
export function advance(p: Path, from: number, to: number): boolean {
  const seat = p[from];
  p[from] = -1;
  if (to === OFF) {
    p[SQUARES + seat]++;
    return false;
  }
  if (to === WATER) {
    p[shore(p)] = seat;
    return false;
  }
  const hit = p[to];
  p[to] = seat;
  if (hit < 0) return false;
  p[sinks(to) ? shore(p) : from] = hit;
  return true;
}

/** Squares a seat still has to travel. */
export function left(p: Path, seat: number): number {
  let n = 0;
  for (let i = 0; i < SQUARES; i++) if (p[i] === seat) n += OFF - i;
  return n;
}

/** The grid cell of square i, or of the finish. The path winds up from the bottom left. */
export function cellOf(i: number): number {
  const row = Math.floor(i / COLS);
  const col = row % 2 ? COLS - 1 - (i % COLS) : i % COLS;
  return (ROWS - 1 - row) * COLS + col;
}
