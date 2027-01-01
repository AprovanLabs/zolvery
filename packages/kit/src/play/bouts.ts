// Games of attack and defense, where one card answers another and players
// drop out as their hands empty. Runs in rules and views.
import type { Result, Seat } from '../api';
import { beats, type PlayingCard, type Suit, sortHand, suitOf, type TrickRules } from './cards';

/** One attack on the table and the card that answered it. */
export interface Bout<T extends string = PlayingCard> {
  /** The attacking card. Null for a defense laid with nothing to answer, as on a free lead. */
  attack: T | null;
  /** The card that beat it. Null or absent while the attack stands. */
  defense?: T | null;
  /**
   * Draws the defense face down, for a card its player laid unseen. In a
   * `reply` layout a known `defense` still shows, faded, to the one who laid it.
   */
  hidden?: boolean;
  /** The seat that attacked. */
  by?: Seat;
  /** The seat that answered. */
  foe?: Seat;
}

/** Whether `card` beats `attack`: a higher card of its suit, or a trump over another suit. */
export const beatsAttack = (card: PlayingCard, attack: PlayingCard, rules: TrickRules = {}) =>
  beats(card, attack, (rules.suit ?? suitOf)(attack), rules);

const SUIT_ORDER: Suit[] = ['S', 'H', 'C', 'D'];

/** A hand sorted low to high by suit, with trumps last. */
export const sortByTrump = (hand: readonly PlayingCard[], trump: Suit | null) =>
  sortHand(hand, {
    low: true,
    suits: trump ? [...SUIT_ORDER.filter((s) => s !== trump), trump] : SUIT_ORDER,
  });

/** Whether an attack still waits for an answer. */
export const isOpenBout = (b: Bout<string>) => b.defense == null && !b.hidden;

/** Indexes of the attacks still waiting for an answer. */
export function openBouts(bouts: readonly Bout<string>[]): number[] {
  const out: number[] = [];
  bouts.forEach((b, i) => {
    if (isOpenBout(b)) out.push(i);
  });
  return out;
}

/** Every known card in `bouts`, each attack before its defense. */
export function boutCards<T extends string>(bouts: readonly Bout<T>[]): T[] {
  const out: T[] = [];
  for (const b of bouts) {
    if (b.attack != null) out.push(b.attack);
    if (b.defense != null) out.push(b.defense);
  }
  return out;
}

/** Indexes of the open attacks that `card` can answer. */
export function boutTargets<T extends string>(
  bouts: readonly Bout<T>[],
  card: T,
  can: (card: T, attack: T, index: number) => boolean,
): number[] {
  return openBouts(bouts).filter((i) => {
    const a = bouts[i].attack;
    return a != null && can(card, a, i);
  });
}

/**
 * One card of `hand` for each attack, or null when they can't all be
 * answered. Cards earlier in `hand` are tried first, so sort it cheapest first.
 */
export function coverAttacks<T extends string>(
  hand: readonly T[],
  attacks: readonly T[],
  can: (card: T, attack: T) => boolean,
): T[] | null {
  if (attacks.length > hand.length) return null;
  const fits = attacks.map((a) => hand.flatMap((c, i) => (can(c, a) ? [i] : [])));
  const owner = hand.map(() => -1);
  const place = (a: number, seen: boolean[]): boolean => {
    for (const i of fits[a]) {
      if (seen[i]) continue;
      seen[i] = true;
      if (owner[i] < 0 || place(owner[i], seen)) {
        owner[i] = a;
        return true;
      }
    }
    return false;
  };
  const order = attacks.map((_, a) => a).sort((x, y) => fits[x].length - fits[y].length);
  for (const a of order) if (!place(a, [])) return null;
  const out: T[] = [];
  owner.forEach((a, i) => {
    if (a >= 0) out[a] = hand[i];
  });
  return out;
}

// Going out. `out` lists the seats that have left play, first out first.

/** The seats still in play, once around the table from `first`. */
export function seatsInPlay(seats: number, out: readonly Seat[], first: Seat = 0): Seat[] {
  const list: Seat[] = [];
  for (let k = 0; k < seats; k++) {
    const s = (((first + k) % seats) + seats) % seats;
    if (!out.includes(s)) list.push(s);
  }
  return list;
}

/** The next seat in play after `seat`, or `seat` itself when nobody else is left. */
export function nextInPlay(seat: Seat, seats: number, out: readonly Seat[]): Seat {
  for (let k = 1; k < seats; k++) {
    const s = (seat + k) % seats;
    if (!out.includes(s)) return s;
  }
  return seat;
}

/** `seat` when it is still in play, otherwise the next seat that is. */
export const stillInPlay = (seat: Seat, seats: number, out: readonly Seat[]): Seat =>
  out.includes(seat) ? nextInPlay(seat, seats, out) : seat;

/**
 * Adds every seat whose hand is empty to `out`, in place, going around the
 * table from `first`. Returns the seats just added.
 */
export function markOut(out: Seat[], left: readonly number[], first: Seat = 0): Seat[] {
  const gone = seatsInPlay(left.length, out, first).filter((s) => left[s] === 0);
  for (const s of gone) out.push(s);
  return gone;
}

/** 1 for the first seat out, and 0 for a seat still in play. */
export const shedPlace = (out: readonly Seat[], seat: Seat) => out.indexOf(seat) + 1;

/** `'1st'`, `'2nd'`, `'3rd'`, `'4th'`. */
export function shedOrdinal(n: number): string {
  const teen = n % 100 >= 11 && n % 100 <= 13;
  return `${n}${teen ? 'th' : (['th', 'st', 'nd', 'rd'][n % 10] ?? 'th')}`;
}

const resultOf = (winners: Seat[], label?: string): Result =>
  label === undefined ? { winners } : { winners, label };

/**
 * The result once at most one seat is left in play, or null before then.
 * The first seat out wins, since the platform counts several winners as a
 * draw. With `all`, every seat that got out is named. When the last seats go
 * out together and nobody is left, it is a draw at a two-seat table.
 */
export function shedResult(
  out: readonly Seat[],
  seats: number,
  o: { all?: boolean; label?: string } = {},
): Result | null {
  const left = seatsInPlay(seats, out);
  if (left.length > 1) return null;
  if (!out.length || (!left.length && (o.all || seats <= 2))) return resultOf([], o.label);
  return resultOf(o.all ? out.slice().sort((a, b) => a - b) : [out[0]], o.label);
}

/**
 * Ends a game called off early. The first seat out wins, or else the one seat
 * holding the fewest cards. A tie for the fewest is a draw.
 */
export function fewestWins(left: readonly number[], out: readonly Seat[] = [], label?: string) {
  if (out.length) return resultOf([out[0]], label);
  const least = Math.min(...left);
  const best = left.flatMap((n, s) => (n === least ? [s] : []));
  return resultOf(best.length === 1 ? best : [], label);
}
