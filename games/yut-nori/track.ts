// The 29 stations of a yut board. Each side is a list of counts:
// 0 waits off the board, 1-19 run around the edge, 20 is the corner the
// course began at, 21-29 are the diagonals, and 30 has finished.
import { type Odds, type Random, sumDice } from 'zolvery';

export const START = 0;
export const GATE = 20;
export const CENTER = 23;
export const HOME = 30;
export const STICKS = 4;

/** The traditional names of the throws, by steps. */
export const NAMES = ['', 'Do', 'Gae', 'Geol', 'Yut', 'Mo'];

/** A split stick lands flat side up a little more often than not. */
const FLAT = 0.6;

export function throwSticks(random: Random): number[] {
  const out: number[] = [];
  for (let i = 0; i < STICKS; i++) out.push(random.next() < FLAT ? 1 : 0);
  return out;
}

/** Steps for a throw: one per flat side, and five when none shows. */
export const stepsOf = (sticks: readonly number[]) => (sticks.length ? sumDice(sticks) || 5 : 0);

/** Yut and mo earn another throw. */
export const earnsThrow = (steps: number) => steps >= 4;

/** The chance of each number of steps, from 1 to 5. */
export const ODDS: Odds<number>[] = [1, 4, 6, 4, 1]
  .map((ways, k) => ({ value: k || 5, p: ways * FLAT ** k * (1 - FLAT) ** (4 - k) }))
  .sort((a, b) => a.value - b.value);

/** Where a piece goes when it passes through each station. */
const ONWARD: number[] = [];
/** Where a piece goes when it starts a move on each station. */
const LEAVE: number[] = [];
for (let i = 0; i <= HOME; i++) ONWARD.push(i + 1);
ONWARD[GATE] = HOME;
ONWARD[25] = 15;
ONWARD[27] = CENTER;
ONWARD[29] = GATE;
ONWARD[HOME] = HOME;
for (let i = 0; i <= HOME; i++) LEAVE.push(ONWARD[i]);
LEAVE[5] = 21;
LEAVE[10] = 26;
LEAVE[CENTER] = 28;

/** The stations a piece starting at `from` passes over and lands on. */
export function route(from: number, steps: number): number[] {
  const out: number[] = [];
  let at = LEAVE[from];
  out.push(at);
  let prev = from;
  for (let k = 1; k < steps && at !== HOME; k++) {
    // Passing through the center from the far corner goes straight on home.
    const next = at === CENTER && prev === 27 ? 28 : ONWARD[at];
    prev = at;
    at = next;
    out.push(at);
  }
  return out;
}

const LAND = new Int8Array(HOME * 6);
for (let i = 0; i < HOME; i++)
  for (let s = 1; s <= 5; s++) {
    const r = route(i, s);
    LAND[i * 6 + s] = r[r.length - 1];
  }

export const landing = (from: number, steps: number) => LAND[from * 6 + steps];

/** Stations where stopping turns a piece onto a shortcut. */
export const turnsOff = (at: number) => at === 5 || at === 10 || at === CENTER;
export const isBig = (at: number) => turnsOff(at) || at === 15 || at === GATE;

export function opening(pieces: number, seats = 2): number[][] {
  return Array.from({ length: seats }, () => [pieces, ...Array<number>(HOME).fill(0)]);
}

/** The seat with pieces on station `at`, or -1. */
export function holder(sides: number[][], at: number): number {
  for (let s = 0; s < sides.length; s++) if (sides[s][at] > 0) return s;
  return -1;
}

export function choices(sides: number[][], seat: number): number[] {
  const out: number[] = [];
  const mine = sides[seat];
  for (let i = START; i < HOME; i++) if (mine[i] > 0) out.push(i);
  return out;
}

/** Moves the piece or stack at `from` in place. Returns how many pieces it captured. */
export function advance(sides: number[][], seat: number, from: number, to: number): number {
  const mine = sides[seat];
  mine[to] += from === START ? 1 : mine[from];
  mine[from] -= from === START ? 1 : mine[from];
  if (to === HOME) return 0;
  for (let s = 0; s < sides.length; s++) {
    const other = sides[s];
    const hit = other[to];
    if (s === seat || !hit) continue;
    other[to] = 0;
    other[START] += hit;
    return hit;
  }
  return 0;
}

/**
 * Where station `at` lies on a square five units wide, with the start at the
 * bottom right and the course running counterclockwise.
 */
export function spotOf(at: number): [x: number, y: number] {
  if (at <= 5) return [5, 5 - at];
  if (at <= 10) return [10 - at, 0];
  if (at <= 15) return [0, at - 10];
  if (at <= GATE) return [at - 15, 5];
  const sixth = (k: number) => (k * 5) / 6;
  if (at <= 25) return [sixth(26 - at), sixth(at - 20)];
  const k = at < 28 ? at - 25 : at - 24;
  return [sixth(k), sixth(k)];
}
