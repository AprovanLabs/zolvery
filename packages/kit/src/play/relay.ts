// Work passed around a table: every seat starts a page, and each round all
// pages move one seat on once everyone has added to the page they hold.
import type { Seat } from '../api';
import { DRAWING } from './drawing';
import { type Ballot, seatOrder, votesBySeat } from './roles';
import { submitEntry } from './submissions';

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

/** The latest entry on the page `seat` holds, or null on a fresh page. */
export function passedTo<T>(r: Relay<T>, seat: Seat): T | null {
  const page = r.pages[pageHeld(r, seat)];
  return page.length ? page[page.length - 1] : null;
}

/**
 * Adds `seat`'s entry to the page it holds. Once every seat has, the pages
 * move on and this returns true. Refuses a second entry in one round.
 */
export function addToRelay<T>(r: Relay<T>, seat: Seat, entry: T): boolean {
  const n = r.pages.length;
  if (!submitEntry(r.entries, seat, entry, seatOrder(n))) return false;
  const all = votesBySeat(r.entries, n);
  for (let i = 0; i < n; i++) r.pages[pageHeld(r, i)].push(all[i] as T);
  r.entries = [];
  r.round++;
  return true;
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
