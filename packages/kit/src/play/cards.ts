// Playing cards as short strings, such as 'AS' or 'TH'. Runs in rules and views.
import type { Random, Seat } from '../api';

export type Suit = 'C' | 'D' | 'H' | 'S';
export type Rank = '2' | '3' | '4' | '5' | '6' | '7' | '8' | '9' | 'T' | 'J' | 'Q' | 'K' | 'A';
/** Rank then suit: `'AS'` is the ace of spades, `'TH'` the ten of hearts. */
export type PlayingCard = `${Rank}${Suit}`;

/** Clubs, diamonds, hearts, spades. */
export const SUITS: readonly Suit[] = ['C', 'D', 'H', 'S'];
/** Two up to ace. */
export const RANKS: readonly Rank[] = [
  '2',
  '3',
  '4',
  '5',
  '6',
  '7',
  '8',
  '9',
  'T',
  'J',
  'Q',
  'K',
  'A',
];

const RANK_TEXT = '23456789TJQKA';
const SUIT_TEXT = 'CDHS';
const RANK_NAMES = [
  'Two',
  'Three',
  'Four',
  'Five',
  'Six',
  'Seven',
  'Eight',
  'Nine',
  'Ten',
  'Jack',
  'Queen',
  'King',
  'Ace',
];
const SUIT_NAMES: Record<Suit, string> = { C: 'clubs', D: 'diamonds', H: 'hearts', S: 'spades' };
const SYMBOLS: Record<Suit, string> = { C: '♣', D: '♦', H: '♥', S: '♠' };

export const rankOf = (card: PlayingCard) => card[0] as Rank;
export const suitOf = (card: PlayingCard) => card[1] as Suit;
/** 2 for a two up to 14 for an ace. */
export const rankValue = (card: PlayingCard) => RANK_TEXT.indexOf(card[0]) + 2;
export const isRed = (card: PlayingCard | Suit) => /[DH]$/.test(card);
/** `'10'` for a ten, otherwise the rank letter. */
export const rankLabel = (card: PlayingCard) => (card[0] === 'T' ? '10' : card[0]);
/** `'hearts'` */
export const suitName = (suit: Suit) => SUIT_NAMES[suit];
/** `'♥'` */
export const suitSymbol = (suit: Suit) => SYMBOLS[suit];
/** `'Ten of hearts'` */
export const cardName = (card: PlayingCard) =>
  `${RANK_NAMES[rankValue(card) - 2]} of ${SUIT_NAMES[suitOf(card)]}`;

/** Checks a value from a player. */
export function isCard(value: unknown): value is PlayingCard {
  return (
    typeof value === 'string' &&
    value.length === 2 &&
    RANK_TEXT.includes(value[0]) &&
    SUIT_TEXT.includes(value[1])
  );
}

/** Reads `'AS 10h Td'` for tests and setup. Throws on anything else. */
export function parseCards(text: string): PlayingCard[] {
  return text
    .toUpperCase()
    .split(/[\s,]+/)
    .filter(Boolean)
    .map((t) => {
      const c = t.replace(/^10/, 'T');
      if (!isCard(c)) throw new Error(`"${t}" is not a card`);
      return c;
    });
}

export type DeckKind =
  'standard' | 'euchre' | { ranks?: readonly Rank[]; suits?: readonly Suit[]; copies?: number };

/** An ordered deck. `euchre` is the 24 cards from nine to ace. Pass `random` to shuffle it. */
export function deck(kind: DeckKind = 'standard', random?: Random): PlayingCard[] {
  const o = typeof kind === 'string' ? { ranks: kind === 'euchre' ? RANKS.slice(7) : RANKS } : kind;
  const out: PlayingCard[] = [];
  for (let n = o.copies ?? 1; n > 0; n--)
    for (const s of o.suits ?? SUITS) for (const r of o.ranks ?? RANKS) out.push(`${r}${s}`);
  return random ? random.shuffle(out) : out;
}

/** A shuffled copy of any list. */
export const shuffle = <T>(items: readonly T[], random: Random): T[] => random.shuffle(items);

/** Takes up to `count` items off the front of a pile. */
export function draw<T>(pile: readonly T[], count = 1): { drawn: T[]; rest: T[] } {
  return { drawn: pile.slice(0, count), rest: pile.slice(count) };
}

/** Deals `each` items to every hand, one at a time around the table. */
export function deal<T>(pile: readonly T[], hands: number, each: number) {
  const out: T[][] = Array.from({ length: hands }, () => []);
  const n = Math.min(pile.length, hands * each);
  for (let i = 0; i < n; i++) out[i % hands].push(pile[i]);
  return { hands: out, rest: pile.slice(n) };
}

/** A copy without the first `item`. */
export function without<T>(items: readonly T[], item: T): T[] {
  const out = items.slice();
  const i = out.indexOf(item);
  if (i >= 0) out.splice(i, 1);
  return out;
}

// Tricks

export interface Play {
  seat: Seat;
  card: PlayingCard;
}

export interface TrickRules {
  trump?: Suit | null;
  /** The suit a card counts as. Defaults to its printed suit. */
  suit?: (card: PlayingCard) => Suit;
  /** Strength within a suit. Defaults to `rankValue`. */
  power?: (card: PlayingCard) => number;
  /**
   * Decides a trick that isn't empty in place of suits and trumps, with null
   * for a tie. `judgeTrick`, `useTrick`, and `miniTrick` follow it.
   */
  judge?: (trick: readonly Play[]) => Play | null;
}

const SAME_COLOR: Record<Suit, Suit> = { C: 'S', S: 'C', D: 'H', H: 'D' };

/** Euchre: both jacks of the trump color are trumps, the right bower above the left. */
export function euchreRules(trump: Suit | null): TrickRules {
  const bower = (c: PlayingCard) =>
    trump !== null && c[0] === 'J' && (c[1] === trump || c[1] === SAME_COLOR[trump]);
  return {
    trump,
    suit: (c) => (bower(c) ? trump! : suitOf(c)),
    power: (c) => (bower(c) ? (c[1] === trump ? 16 : 15) : rankValue(c)),
  };
}

/** The cards that follow the led suit, or the whole hand when none can. */
export function followSuit(
  hand: readonly PlayingCard[],
  trick: readonly Play[],
  rules: TrickRules = {},
): PlayingCard[] {
  if (!trick.length) return hand.slice();
  const suit = rules.suit ?? suitOf;
  const led = suit(trick[0].card);
  const same = hand.filter((c) => suit(c) === led);
  return same.length ? same : hand.slice();
}

/** Whether `card` beats `best`, the card now winning a trick led in `led`. */
export function beats(
  card: PlayingCard,
  best: PlayingCard,
  led: Suit,
  rules: TrickRules = {},
): boolean {
  const suit = rules.suit ?? suitOf;
  const power = rules.power ?? rankValue;
  const a = suit(card);
  const b = suit(best);
  if (a === b) return power(card) > power(best);
  if (rules.trump && a === rules.trump) return true;
  return a === led && b !== rules.trump;
}

/**
 * The play winning a trick so far, or null when it is empty. The earlier of
 * equal cards wins. Use `judgeTrick` for rules with a `judge`.
 */
export function trickWinner(trick: readonly Play[], rules: TrickRules = {}): Play | null {
  if (!trick.length) return null;
  const led = (rules.suit ?? suitOf)(trick[0].card);
  let best = trick[0];
  for (let i = 1; i < trick.length; i++)
    if (beats(trick[i].card, best.card, led, rules)) best = trick[i];
  return best;
}

/** A copy grouped by suit, high cards first unless `low`. */
export function sortHand(
  hand: readonly PlayingCard[],
  o: TrickRules & { suits?: readonly Suit[]; low?: boolean } = {},
): PlayingCard[] {
  const suit = o.suit ?? suitOf;
  const power = o.power ?? rankValue;
  const order = o.suits ?? ['S', 'H', 'C', 'D'];
  const key = (c: PlayingCard) => order.indexOf(suit(c)) * 1000 + (o.low ? power(c) : -power(c));
  return hand.slice().sort((a, b) => key(a) - key(b));
}
