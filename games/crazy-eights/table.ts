// Crazy Eights for two to four players.
import {
  deal,
  deck,
  isCard,
  type PlayingCard,
  pipValue,
  type Random,
  type Result,
  refuse,
  type Seat,
  SUITS,
  type Suit,
  suitName,
  suitOf,
  without,
} from 'zolvery';

/** Points that end a match, by setting. Zero plays a single hand. */
export const TARGETS: Record<string, number> = { one: 0, hundred: 100 };
/** Most cards drawn in one turn. */
export const MOST_DRAWN = 3;
/** Times the played cards go back under the stock in one hand. */
export const RESHUFFLES = 1;
/** Moves after which a hand is called off. */
export const MOST_TURNS = 150;
/** Hands after which a match ends whatever the scores. */
export const MOST_HANDS = 6;

export const isEight = (c: PlayingCard) => c[0] === '8';
export const worth = (c: PlayingCard) => (isEight(c) ? 50 : pipValue(c));
export const total = (cards: readonly PlayingCard[]) => cards.reduce((n, c) => n + worth(c), 0);
export const handSize = (seats: number) => (seats === 2 ? 7 : 5);

/** Whether `card` may go on `top` while `suit` is in play. */
export const fits = (card: PlayingCard, top: PlayingCard, suit: Suit) =>
  isEight(card) || card[1] === suit || card[0] === top[0];

export const playable = (cards: readonly PlayingCard[], top: PlayingCard, suit: Suit) =>
  cards.filter((c) => fits(c, top, suit));

/** One move as everyone at the table saw it: a draw, a pass, or a play. */
export interface Turn {
  seat: Seat;
  /** Cards drawn. */
  drew: number;
  /** The card played, or null for a draw or a pass. */
  card: PlayingCard | null;
  /** The suit in play afterward. */
  suit: Suit;
}

export interface Scored {
  winner: Seat;
  points: number;
  /** Whether play stopped before anyone went out. */
  stuck: boolean;
  hands: PlayingCard[][];
}

interface Table {
  target: number;
  /** Index of the current hand. */
  hand: number;
  turn: Seat;
  /** The card turned up to start the hand. */
  starter: PlayingCard;
  /** Played cards still on the table, top last. */
  pile: PlayingCard[];
  suit: Suit;
  turns: Turn[];
  reshuffles: number;
  /** Passes in a row with nothing left to draw. */
  passes: number;
  scores: number[];
  scored: Scored | null;
  ready: boolean[];
}

export interface State extends Table {
  hands: PlayingCard[][];
  stock: PlayingCard[];
  /** The card just drawn that fits, shown only to its owner. */
  found: PlayingCard | null;
}

export interface View extends Table {
  cards: PlayingCard[];
  left: number[];
  stock: number;
  found: PlayingCard | null;
}

export const topOf = (t: { pile: readonly PlayingCard[] }) => t.pile[t.pile.length - 1];

/** Whether more cards can be drawn. */
export const canDraw = (t: { pile: readonly PlayingCard[]; reshuffles: number }, stock: number) =>
  stock > 0 || (t.reshuffles < RESHUFFLES && t.pile.length > 1);

function fresh(s: State, random: Random) {
  const n = s.scores.length;
  const { hands, rest } = deal(deck('standard', random), n, handSize(n));
  const at = rest.findIndex((c) => !isEight(c));
  const starter = rest[at];
  s.hands = hands;
  s.stock = without(rest, starter);
  s.starter = starter;
  s.pile = [starter];
  s.suit = suitOf(starter);
  s.turn = s.hand % n;
  s.turns = [];
  s.found = null;
  s.reshuffles = 0;
  s.passes = 0;
  s.scored = null;
  s.ready = hands.map(() => false);
}

export function start(seats: number, target: number, random: Random): State {
  const s = { target, hand: 0, scores: Array<number>(seats).fill(0) } as State;
  fresh(s, random);
  return s;
}

export const acting = (s: State): Seat[] =>
  s.scored ? s.ready.flatMap((r, i) => (r ? [] : [i])) : [s.turn];

function check(s: State, seat: Seat) {
  if (s.scored) refuse('This hand is over');
  if (seat !== s.turn) refuse("It isn't your turn");
}

function score(s: State, winner: Seat, stuck: boolean) {
  const points = s.hands.reduce((n, h, i) => (i === winner ? n : n + total(h)), 0);
  s.scores[winner] += points;
  s.scored = { winner, points, stuck, hands: s.hands.map((h) => h.slice()) };
}

/** The seat holding the fewest points. Ties go to whoever would play soonest. */
function lightest(s: State) {
  let best = s.turn;
  for (let k = 1; k < s.hands.length; k++) {
    const i = (s.turn + k) % s.hands.length;
    if (total(s.hands[i]) < total(s.hands[best])) best = i;
  }
  return best;
}

function advance(s: State, seat: Seat, moved: boolean) {
  s.found = null;
  s.passes = moved ? 0 : s.passes + 1;
  if (!s.hands[seat].length) return score(s, seat, false);
  s.turn = (seat + 1) % s.hands.length;
  if (s.passes >= s.hands.length || s.turns.length >= MOST_TURNS) score(s, lightest(s), true);
}

export interface PlayArgs {
  card: PlayingCard;
  /** The suit named with an eight. */
  suit?: Suit;
}

export function playCard(s: State, seat: Seat, args: unknown) {
  check(s, seat);
  const { card, suit } = (args && typeof args === 'object' ? args : {}) as PlayArgs;
  const hand = s.hands[seat];
  if (!isCard(card) || !hand.includes(card)) refuse("That card isn't in your hand");
  if (!fits(card, topOf(s), s.suit))
    refuse(`Match ${suitName(s.suit)} or the rank, or play an eight`);
  let named = suitOf(card);
  if (isEight(card) && hand.length > 1) {
    if (!SUITS.includes(suit as Suit)) refuse('Name a suit with your eight');
    named = suit!;
  }
  s.hands[seat] = without(hand, card);
  s.pile.push(card);
  s.suit = named;
  s.turns.push({ seat, drew: 0, card, suit: named });
  advance(s, seat, true);
}

/**
 * Draws up to three cards, stopping at the first that fits, or passes when
 * none are left. Only a player with nothing to play may draw.
 */
export function drawCards(s: State, seat: Seat, random: Random) {
  check(s, seat);
  const top = topOf(s);
  const hand = s.hands[seat];
  if (hand.some((c) => fits(c, top, s.suit))) refuse('You have a card to play');
  let drew = 0;
  let found = false;
  while (drew < MOST_DRAWN && !found && canDraw(s, s.stock.length)) {
    if (!s.stock.length) {
      s.stock = random.shuffle(s.pile.slice(0, -1));
      s.pile = [top];
      s.reshuffles++;
    }
    const c = s.stock.shift()!;
    hand.push(c);
    drew++;
    found = fits(c, top, s.suit);
  }
  s.turns.push({ seat, drew, card: null, suit: s.suit });
  if (found) s.found = hand[hand.length - 1];
  else advance(s, seat, drew > 0);
}

export function next(s: State, seat: Seat, random: Random) {
  if (!s.scored) refuse('Finish this hand first');
  if (s.ready[seat]) refuse("You're already ready");
  s.ready[seat] = true;
  if (!s.ready.every(Boolean)) return;
  s.hand++;
  fresh(s, random);
}

export function outcome(s: State): Result | null {
  if (!s.scored) return null;
  if (!s.target) return { winners: [s.scored.winner] };
  const best = Math.max(...s.scores);
  if (best < s.target && s.hand + 1 < MOST_HANDS) return null;
  const winners = s.scores.flatMap((p, i) => (p === best ? [i] : []));
  return { winners: winners.length > 1 ? [] : winners };
}

export function see({ hands, stock, found, ...table }: State, seat: Seat | null): View {
  return {
    ...table,
    cards: seat === null ? [] : hands[seat],
    left: hands.map((h) => h.length),
    stock: stock.length,
    found: seat === table.turn ? found : null,
  };
}
