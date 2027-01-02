// Bids, auctions, and the words for scores. Runs in rules and views.
import type { Seat } from '../api';
import { refuse } from '../core';

/** Every bid from `min` to `max` in steps of `step`, such as `bidRange(0, 13)`. */
export function bidRange(min: number, max: number, step = 1): number[] {
  const out: number[] = [];
  if (!(step > 0)) return out;
  for (let i = 0; min + i * step <= max && i < 2000; i++) out.push(min + i * step);
  return out;
}

/** Reads a bid from a player. Refuses anything that isn't one of `bids`. */
export function readBid(
  value: unknown,
  bids: readonly number[],
  why = "You can't bid that",
): number {
  if (typeof value !== 'number' || !bids.includes(value)) refuse(why);
  return value;
}

/** An auction where each bid must beat the last and passing drops out. Plain data for state. */
export interface Auction {
  /** Bids on offer, lowest first. */
  bids: number[];
  /** The seat to bid next, or null once the auction is over. */
  turn: Seat | null;
  /** The highest bid and who made it. Both null while nobody has bid. */
  high: number | null;
  leader: Seat | null;
  /** Each seat's latest bid, or null. */
  made: (number | null)[];
  passed: boolean[];
  /** True when everyone bids at most once. */
  once: boolean;
  /** True when the last seat left must take the lowest bid after everyone else passed. */
  forced: boolean;
}

/**
 * Opens an auction for `seats` seats, starting with `first`. It ends when one
 * bidder is left or the top bid is made. `once` gives each seat a single turn.
 * `forced` makes the last seat take the lowest bid when all others passed.
 */
export function openAuction(
  seats: number,
  bids: readonly number[],
  o: { first?: Seat; once?: boolean; forced?: boolean } = {},
): Auction {
  const a: Auction = {
    bids: bids.slice().sort((x, y) => x - y),
    turn: o.first ?? 0,
    high: null,
    leader: null,
    made: Array<number | null>(seats).fill(null),
    passed: Array<boolean>(seats).fill(false),
    once: !!o.once,
    forced: !!o.forced,
  };
  settle(a);
  return a;
}

/** The bids that would beat the highest so far. */
export const openBids = (a: Auction): number[] =>
  a.turn === null ? [] : a.bids.filter((n) => a.high === null || n > a.high);

const left = (a: Auction) => a.passed.filter((p) => !p).length;

function settle(a: Auction) {
  if (a.turn === null) return;
  if (!a.bids.length) {
    a.turn = null;
    return;
  }
  if (a.high !== null && a.high === a.bids[a.bids.length - 1]) {
    a.turn = null;
    return;
  }
  if (!left(a) || (a.leader !== null && left(a) === 1)) {
    a.turn = null;
    return;
  }
  if (a.once && a.made[a.turn] !== null) {
    a.turn = null;
    return;
  }
  if (a.forced && a.high === null && left(a) === 1) {
    a.high = a.bids[0];
    a.leader = a.turn;
    a.made[a.turn] = a.high;
    a.turn = null;
    return;
  }
}

function onward(a: Auction) {
  const n = a.made.length;
  let s = a.turn!;
  for (let i = 0; i < n; i++) {
    s = (s + 1) % n;
    if (!a.passed[s]) break;
  }
  a.turn = s;
  settle(a);
}

/** Makes a bid in place for the seat whose turn it is. */
export function raiseBid(a: Auction, seat: Seat, value: unknown) {
  if (a.turn === null) refuse('Bidding is over');
  if (a.turn !== seat) refuse("It isn't your turn to bid");
  const n = readBid(value, openBids(a), a.high === null ? undefined : `Bid more than ${a.high}`);
  a.made[seat] = n;
  a.high = n;
  a.leader = seat;
  onward(a);
}

/** Drops the seat whose turn it is out of the auction. */
export function passBid(a: Auction, seat: Seat) {
  if (a.turn === null) refuse('Bidding is over');
  if (a.turn !== seat) refuse("It isn't your turn to bid");
  a.passed[seat] = true;
  onward(a);
}

/** A score with a true minus sign, such as `−3`. */
export const plainScore = (n: number) => (n < 0 ? `−${-n}` : String(n));

/** A change in score with its sign, such as `+3`, `−2`, or `0`. */
export const signedScore = (n: number) => (n > 0 ? `+${n}` : plainScore(n));
