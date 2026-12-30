import {
  deal,
  deck,
  draw,
  euchreRules,
  followSuit,
  isCard,
  type Play,
  type PlayingCard,
  RANKS,
  type Random,
  refuse,
  type Seat,
  SUITS,
  type Suit,
  type TrickRules,
  trickWinner,
  without,
} from 'zolvery';

export const SEATS = 4;
export const HAND = 5;
export const START = 10;
export const MAX_HANDS = 15;

/** 28 cards, eight to ace: five for each seat, five for the widow, and three left out. */
const KIND = { ranks: RANKS.slice(6) };
export const PACK = deck(KIND);

export const RULES = Object.fromEntries(SUITS.map((s) => [s, euchreRules(s)])) as Record<
  Suit,
  Required<TrickRules>
>;

export interface Trick {
  plays: Play[];
  winner: Seat;
}

export interface Scored {
  bidder: Seat;
  bid: number;
  trump: Suit;
  tricks: number[];
  change: number[];
}

interface Table {
  hand: number;
  phase: 'bid' | 'trump' | 'play' | 'over';
  scores: number[];
  /** The seat that bids first. */
  first: Seat;
  turn: Seat;
  /** Each seat's bid: null before it speaks, 0 for a pass. */
  bids: (number | null)[];
  bid: number;
  bidder: Seat | null;
  /** True when everyone passed and the first seat had to take a bid of 1. */
  forced: boolean;
  swapped: boolean;
  trump: Suit | null;
  trick: Play[];
  /** Every card played this hand, in order. */
  history: Play[];
  lastTrick: Trick | null;
  tricks: number[];
  last: Scored | null;
}

export interface State extends Table {
  hands: PlayingCard[][];
  widow: PlayingCard[];
}

export interface View extends Table {
  /** The viewer's own cards. Empty for spectators. */
  cards: PlayingCard[];
  /** How many cards each seat holds. */
  held: number[];
}

export const nextSeat = (s: Seat) => (s + 1) % SEATS;

export const trumpsIn = (cards: readonly PlayingCard[], trump: Suit) =>
  cards.filter((c) => RULES[trump].suit(c) === trump).length;

export const legal = (cards: readonly PlayingCard[], trick: readonly Play[], trump: Suit) =>
  followSuit(cards, trick, RULES[trump]);

/** How each score changes after a hand. */
export const changes = (tricks: readonly number[], bidder: Seat, bid: number) =>
  tricks.map((t, i) => (i === bidder ? (t >= bid ? -bid : bid) : t > 0 ? -t : 1));

function dealHand(s: State, random: Random) {
  const { hands, rest } = deal(deck(KIND, random), SEATS, HAND);
  s.hands = hands.map((_, i) => hands[(i - s.first + SEATS) % SEATS]);
  s.widow = draw(rest, HAND).drawn;
  s.phase = 'bid';
  s.turn = s.first;
  s.bids = [null, null, null, null];
  s.bid = 0;
  s.bidder = null;
  s.forced = false;
  s.swapped = false;
  s.trump = null;
  s.trick = [];
  s.history = [];
  s.lastTrick = null;
  s.tricks = [0, 0, 0, 0];
}

export function open(random: Random): State {
  const s = { hand: 1, scores: [START, START, START, START], first: 0, last: null } as State;
  dealHand(s, random);
  return s;
}

function spoke(s: State, seat: Seat) {
  if (s.bid < HAND && nextSeat(seat) !== s.first) {
    s.turn = nextSeat(seat);
    return;
  }
  if (s.bidder === null) {
    s.bidder = s.first;
    s.bid = 1;
    s.bids[s.first] = 1;
    s.forced = true;
  }
  s.phase = 'trump';
  s.turn = s.bidder;
}

export function bid(s: State, seat: Seat, n: unknown) {
  if (s.phase !== 'bid') refuse('Bidding is over');
  if (typeof n !== 'number' || !Number.isInteger(n) || n < 1 || n > HAND)
    refuse('Bid from 1 to 5 tricks');
  if (n <= s.bid) refuse(`Bid more than ${s.bid}`);
  s.bids[seat] = n;
  s.bid = n;
  s.bidder = seat;
  spoke(s, seat);
}

export function pass(s: State, seat: Seat) {
  if (s.phase !== 'bid') refuse('Bidding is over');
  s.bids[seat] = 0;
  spoke(s, seat);
}

export function swap(s: State, seat: Seat) {
  if (s.phase !== 'trump') refuse('The widow can be taken only before trump is named');
  if (s.swapped) refuse('The widow can be taken only once');
  [s.hands[seat], s.widow] = [s.widow, s.hands[seat]];
  s.swapped = true;
}

export function name(s: State, seat: Seat, suit: unknown) {
  if (s.phase !== 'trump') refuse('Trump is named after bidding');
  if (!SUITS.includes(suit as Suit)) refuse('Name one of the four suits');
  s.trump = suit as Suit;
  s.phase = 'play';
  s.turn = seat;
}

export function playCard(s: State, seat: Seat, card: unknown, random: Random) {
  if (s.phase !== 'play') refuse('Wait until trump is named');
  const hand = s.hands[seat];
  if (!isCard(card) || !hand.includes(card)) refuse('That card is not in your hand');
  const trump = s.trump!;
  if (!legal(hand, s.trick, trump).includes(card)) refuse('Follow suit');
  s.hands[seat] = without(hand, card);
  const played = { seat, card };
  s.trick.push(played);
  s.history.push(played);
  if (s.trick.length < SEATS) {
    s.turn = nextSeat(seat);
    return;
  }
  const winner = trickWinner(s.trick, RULES[trump])!.seat;
  s.tricks[winner]++;
  s.lastTrick = { plays: s.trick, winner };
  s.trick = [];
  s.turn = winner;
  if (s.history.length < SEATS * HAND) return;

  const bidder = s.bidder!;
  const change = changes(s.tricks, bidder, s.bid);
  s.scores = s.scores.map((v, i) => v + change[i]);
  s.last = { bidder, bid: s.bid, trump, tricks: s.tricks, change };
  if (Math.min(...s.scores) <= 0 || s.hand >= MAX_HANDS) {
    s.phase = 'over';
    return;
  }
  s.hand++;
  s.first = nextSeat(s.first);
  dealHand(s, random);
}

/** The lowest score wins. More tricks in the last hand breaks a tie; any tie left is shared. */
export function winners(s: Pick<State, 'scores' | 'last'>): Seat[] {
  const low = Math.min(...s.scores);
  const tied = s.scores.flatMap((v, i) => (v === low ? [i] : []));
  const took = (i: Seat) => s.last?.tricks[i] ?? 0;
  const most = Math.max(...tied.map(took));
  return tied.filter((i) => took(i) === most);
}

export function view(s: State, seat: Seat | null): View {
  const { hands, widow: _, ...table } = s;
  return {
    ...table,
    cards: seat === null ? [] : hands[seat],
    held: hands.map((h) => h.length),
  };
}
