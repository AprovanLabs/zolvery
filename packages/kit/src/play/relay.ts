// Work passed around a table: every seat starts a page, and each round all
// pages move one seat on once everyone has added to the page they hold.
import type { Seat } from '../api';
import { DRAWING } from './drawing';
import { type Ballot, seatOrder, votesBySeat } from './roles';
import { fillEntries, submitEntry } from './submissions';

/** Pages passed around the table. Keep it in state. */
export interface Relay<T = string> {
  /** Rounds finished. */
  round: number;
  /** What was added to each page, in order. Page `i` began with seat `i`. */
  pages: T[][];
  /**
   * This round's entries, held back until all are in. Use them as any
   * round's entries: `awaitingVotes` for `turn` and `entriesSeen` for `view`.
   */
  entries: Ballot<T>[];
}

/** Starts a relay with one empty page for each seat. */
export function newRelay<T = string>(seats: number): Relay<T> {
  return { round: 0, pages: seatOrder(seats).map(() => []), entries: [] };
}

const wrap = (i: number, n: number) => ((i % n) + n) % n;

/** The page `seat` holds in `round`, this round by default. */
export const pageHeld = (r: Relay<unknown>, seat: Seat, round = r.round): number =>
  wrap(seat - round, r.pages.length);

/** The seat that added entry `round` to `page`. */
export const pageAuthor = (seats: number, page: number, round: number): Seat =>
  wrap(page + round, seats);

/**
 * The latest entry on the page `seat` holds, or null on a fresh page.
 * Entries `skipped` marks are passed over.
 */
export function passedTo<T>(r: Relay<T>, seat: Seat, skipped?: (entry: T) => boolean): T | null {
  const page = r.pages[pageHeld(r, seat)];
  for (let i = page.length - 1; i >= 0; i--) if (!skipped?.(page[i])) return page[i];
  return null;
}

function passOn<T>(r: Relay<T>) {
  const n = r.pages.length;
  const all = votesBySeat(r.entries, n);
  for (let i = 0; i < n; i++) r.pages[pageHeld(r, i)].push(all[i] as T);
  r.entries = [];
  r.round++;
}

/**
 * Adds `seat`'s entry to the page it holds. Once every seat has, the pages
 * move on and this returns true. Refuses a second entry in one round.
 */
export function addToRelay<T>(r: Relay<T>, seat: Seat, entry: T): boolean {
  if (!submitEntry(r.entries, seat, entry, seatOrder(r.pages.length))) return false;
  passOn(r);
  return true;
}

/**
 * Ends the round without the seats still to add, as in `carryOn.play`. Each
 * of their pages gets `fill(seat)`, and every page moves on. Returns the
 * seats filled in.
 */
export function fillRelay<T>(r: Relay<T>, fill: (seat: Seat) => T): Seat[] {
  const missing = fillEntries(r.entries, seatOrder(r.pages.length), fill);
  passOn(r);
  return missing;
}

/** Characters all drawings of one match may take together, about half of what state holds. */
export const DRAWINGS_ROOM = 120_000;

/**
 * Limits that keep `count` drawings within one match. Pass them to both
 * `useSketchPad` and `readDrawing`. `most` caps each drawing.
 */
export function drawingBudget(count: number, most: number = DRAWING.size): { size: number } {
  const share = Math.floor(DRAWINGS_ROOM / Math.max(1, count));
  return { size: Math.max(100, Math.min(most, DRAWING.most, share)) };
}
