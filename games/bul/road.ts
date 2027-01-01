// A road of ten spaces. Seat 0 walks from index 0 up and seat 1 walks down.
// A position `at` counts from the mover's own home: 0 is home, 1-10 are
// spaces, and 11 is off the far end.
import { stepAlong } from 'zolvery';

export const SPACES = 10;
export const PIECES = 5;
export const DICE = 4;
export const HOME = 0;
export const OFF = SPACES + 1;
/** Moves after which the side with more free pieces wins. */
export const LIMIT = 200;

/** A stack on the road. The piece on top belongs to `seat`. */
export interface Stack {
  seat: number;
  /** The owner's own pieces underneath, rescued on the way. */
  friends: number;
  /** Enemy pieces held underneath. */
  foes: number;
}

export interface Field {
  road: (Stack | null)[];
  /** Pieces waiting at each home. */
  home: number[];
  /** Enemy pieces each seat has carried off. */
  taken: number[];
}

export const opening = (): Field => ({
  road: Array<Stack | null>(SPACES).fill(null),
  home: [PIECES, PIECES],
  taken: [0, 0],
});

export const copy = (f: Field): Field => ({
  road: f.road.slice(),
  home: f.home.slice(),
  taken: f.taken.slice(),
});

/** The road index of a seat's position. */
export const indexOf = (seat: number, at: number) => (seat === 0 ? at - 1 : SPACES - at);
/** How far along its own way a seat's piece at road index `i` stands. */
export const along = (seat: number, i: number) => (seat === 0 ? i + 1 : SPACES - i);

export function free(f: Field, seat: number): number {
  let n = f.home[seat];
  for (let i = 0; i < SPACES; i++) if (f.road[i]?.seat === seat) n++;
  return n;
}

/** The seat's pieces still on the road beneath another piece. */
export function held(f: Field, seat: number): number {
  let n = 0;
  for (const s of f.road) if (s) n += s.seat === seat ? s.friends : s.foes;
  return n;
}

export function winner(f: Field): number {
  if (!free(f, 1)) return 0;
  if (!free(f, 0)) return 1;
  return -1;
}

const owns = (f: Field, seat: number, at: number) =>
  at === HOME ? f.home[seat] > 0 : f.road[indexOf(seat, at)]?.seat === seat;

/** Where a piece at `from` lands, or -1. */
export function landing(f: Field, seat: number, from: number, by: number): number {
  if (by < 1 || from < HOME || from >= OFF || !owns(f, seat, from)) return -1;
  const to = stepAlong(from, by, OFF, false);
  return to < OFF && owns(f, seat, to) ? -1 : to;
}

export function choices(f: Field, seat: number, by: number): number[] {
  const out: number[] = [];
  for (let from = HOME; from < OFF; from++) if (landing(f, seat, from, by) >= 0) out.push(from);
  return out;
}

/**
 * Moves a piece in place. On the road it returns the stack it landed on. Off
 * the far end it returns the stack that left.
 */
export function advance(f: Field, seat: number, from: number, to: number): Stack | null {
  let mine: Stack = { seat, friends: 0, foes: 0 };
  if (from === HOME) f.home[seat]--;
  else {
    const i = indexOf(seat, from);
    mine = f.road[i]!;
    f.road[i] = null;
  }
  if (to === OFF) {
    f.home[seat] += 1 + mine.friends;
    f.taken[seat] += mine.foes;
    return mine;
  }
  const j = indexOf(seat, to);
  const under = f.road[j];
  f.road[j] = under
    ? { seat, friends: mine.friends + under.foes, foes: mine.foes + 1 + under.friends }
    : mine;
  return under;
}
