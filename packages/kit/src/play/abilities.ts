// Small fixed hands, drafts, character picks, and turn order for strategy games.
import type { Random, Seat } from '../api';
import { refuse } from '../core';

// Hands that are spent and taken back

/** A fixed set of cards. Each keeps its place, and a spent one waits to be taken back. */
export interface Loadout<Id extends string = string> {
  cards: Id[];
  /** Spent cards, the oldest first. */
  spent: Id[];
}

export const loadout = <Id extends string>(cards: readonly Id[]): Loadout<Id> => ({
  cards: cards.slice(),
  spent: [],
});

/** Whether `id` is in the loadout and unspent. */
export const isUnspent = <Id extends string>(hand: Loadout<Id>, id: unknown): id is Id =>
  hand.cards.includes(id as Id) && !hand.spent.includes(id as Id);

/** The unspent cards, in their order. */
export const unspent = <Id extends string>(hand: Loadout<Id>): Id[] =>
  hand.cards.filter((c) => !hand.spent.includes(c));

/** Spends a card in place, or refuses. */
export function spendCard<Id extends string>(hand: Loadout<Id>, id: unknown): Id {
  if (!isUnspent(hand, id))
    refuse(hand.spent.includes(id as Id) ? 'That card is spent' : "You don't have that card");
  hand.spent.push(id);
  return id;
}

/** Takes back the `count` cards spent longest ago, or all of them. Returns those taken. */
export const recoverCards = <Id extends string>(
  hand: Loadout<Id>,
  count = hand.spent.length,
): Id[] => hand.spent.splice(0, Math.max(0, count));

// Choosing

/** Up to `count` different entries of `pool` at random, leaving out `taken`, as for a draft. */
export function offerSome<T>(
  pool: readonly T[],
  count: number,
  random: Random,
  taken: readonly T[] = [],
): T[] {
  return random.shuffle(pool.filter((t) => !taken.includes(t))).slice(0, count);
}

/** Checks that `value` is one of `choices`, or refuses. */
export function readChoice<T>(
  choices: readonly T[],
  value: unknown,
  why = 'Choose one on offer',
): T {
  if (!choices.includes(value as T)) refuse(why);
  return value as T;
}

/** The entries of `pool` that no seat has claimed. */
export const unclaimed = <T>(pool: readonly T[], claims: readonly (T | null)[]): T[] =>
  pool.filter((t) => !claims.includes(t));

/**
 * Gives `seat` one entry of `pool` that nobody else has, such as a character,
 * in place. Start with one null per seat. When one seat is then left with a
 * single choice, it takes that.
 */
export function claimOne<T>(
  claims: (T | null)[],
  seat: Seat,
  pool: readonly T[],
  value: unknown,
): T {
  if (claims[seat] !== null) refuse('You have already chosen');
  if (!pool.includes(value as T)) refuse('There is no such choice');
  const got = readChoice(unclaimed(pool, claims), value, 'Someone else has that');
  claims[seat] = got;
  const left = unclaimed(pool, claims);
  const waiting = claims.indexOf(null);
  if (left.length === 1 && waiting >= 0 && claims.lastIndexOf(null) === waiting)
    claims[waiting] = left[0];
  return got;
}

/** The first seat still to choose, or -1 once all have. */
export const nextClaim = (claims: readonly unknown[]): Seat => claims.indexOf(null);

// Rounds

/**
 * Where a match stands after `turns` turns, when every seat takes one turn a
 * round. With `rotate`, the next seat leads each round.
 */
export function roundAt(turns: number, seats: number, rotate = true) {
  const round = Math.floor(turns / seats);
  const k = turns % seats;
  return {
    /** Counting from 0. */
    round,
    seat: ((rotate ? round : 0) + k) % seats,
    /** Whether this is the round's last turn. */
    last: k === seats - 1,
  };
}
