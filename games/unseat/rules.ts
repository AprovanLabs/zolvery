import {
  isCard,
  isRed,
  type Play,
  type PlayingCard,
  RANKS,
  type Random,
  type Result,
  rankValue,
  refuse,
  type Seat,
  SUITS,
  sortHand,
  without,
} from 'zolvery';

/** Two through nine in every suit. */
export const PACK_RANKS = RANKS.slice(0, 8);
export const HAND = PACK_RANKS.length;
/** Cards each pile starts with. */
export const OPENING = 2;
export const LENGTHS: Record<string, number> = { two: 2, four: 4 };
export const COLORS = ['Red', 'Black'];

/** Red cards go on pile 0 and black cards on pile 1. */
export const pileOf = (c: PlayingCard) => (isRed(c) ? 0 : 1);
export const topOf = (pile: readonly PlayingCard[]) => pile[pile.length - 1];
export const worth = (pile: readonly PlayingCard[]) =>
  pile.reduce((sum, c) => sum + rankValue(c), 0);
export const beats = (c: PlayingCard, pile: readonly PlayingCard[]) =>
  rankValue(c) > rankValue(topOf(pile));

/** Points `card` would take from `pile`. */
export const takes = (card: PlayingCard, pile: readonly PlayingCard[]) =>
  beats(card, pile) ? worth(pile) : 0;
const onto = (pile: readonly PlayingCard[], card: PlayingCard) =>
  beats(card, pile) ? [card] : [...pile, card];

/** The piles after the given plays. */
export function replay(opening: readonly PlayingCard[][], played: readonly Played[]) {
  const piles = opening.map((p) => p.slice());
  for (const { card } of played) piles[pileOf(card)] = onto(piles[pileOf(card)], card);
  return piles;
}

export const sorted = (cards: readonly PlayingCard[]) =>
  sortHand(cards, { suits: ['H', 'S'], suit: (c) => (isRed(c) ? 'H' : 'S'), low: true });

export interface Played extends Play {
  /** Points taken, or 0 when the card only covered the pile. */
  took: number;
}

interface Table {
  length: number;
  hand: number;
  over: boolean;
  turn: Seat;
  /** The cards each pile began with. */
  opening: PlayingCard[][];
  /** Cards in each pile now, top last. */
  piles: PlayingCard[][];
  played: Played[];
  taken: number[];
  scores: number[];
  history: number[][];
  ready: boolean[];
}

export interface State extends Table {
  hands: PlayingCard[][];
}

export interface View extends Table {
  cards: PlayingCard[];
  left: number[];
}

/** The fewest cards of either color a hand starts with. */
export const FEWEST = 2;

/** Each seat gets one card of every rank. */
function deal(random: Random) {
  for (;;) {
    const hands: PlayingCard[][] = [[], []];
    const rest: PlayingCard[] = [];
    for (const r of PACK_RANKS) {
      const [a, b, c, d] = random.shuffle(SUITS);
      hands[0].push(`${r}${a}`);
      hands[1].push(`${r}${b}`);
      rest.push(`${r}${c}`, `${r}${d}`);
    }
    const fair = hands.every((h) => {
      const red = h.filter(isRed).length;
      return red >= FEWEST && red <= HAND - FEWEST;
    });
    if (fair) return { hands, rest };
  }
}

function fresh(s: State, random: Random) {
  const { hands, rest } = deal(random);
  const spare = random.shuffle(rest);
  // Spare cards mirror the hands, so both colors are there. The lower card
  // goes on top, where it can be beaten.
  s.opening = [0, 1].map((p) =>
    spare
      .filter((c) => pileOf(c) === p)
      .slice(0, OPENING)
      .sort((a, b) => rankValue(b) - rankValue(a)),
  );
  s.piles = s.opening.map((p) => p.slice());
  s.hands = hands.map(sorted);
  s.over = false;
  s.turn = s.hand % 2;
  s.played = [];
  s.taken = [0, 0];
  s.ready = [false, false];
}

export function start(length: number, random: Random): State {
  const s: State = {
    length,
    hand: 0,
    over: false,
    turn: 0,
    opening: [[], []],
    piles: [[], []],
    played: [],
    taken: [0, 0],
    scores: [0, 0],
    history: [],
    ready: [false, false],
    hands: [[], []],
  };
  fresh(s, random);
  return s;
}

export const acting = (s: State): Seat[] => (s.over ? [0, 1].filter((i) => !s.ready[i]) : [s.turn]);

export function playCard(s: State, seat: Seat, card: unknown) {
  if (s.over) refuse('This hand is over');
  if (seat !== s.turn) refuse("It isn't your turn");
  if (!isCard(card) || !s.hands[seat].includes(card)) refuse("That card isn't in your hand");
  s.hands[seat] = without(s.hands[seat], card);
  const p = pileOf(card);
  const took = takes(card, s.piles[p]);
  s.piles[p] = onto(s.piles[p], card);
  s.taken[seat] += took;
  s.played = [...s.played, { seat, card, took }];
  s.turn = 1 - seat;
  if (s.played.length === HAND * 2) {
    s.over = true;
    s.history = [...s.history, s.taken.slice()];
    s.scores = s.scores.map((v, i) => v + s.taken[i]);
  }
}

export function next(s: State, seat: Seat, random: Random) {
  if (!s.over) refuse('Finish this hand first');
  if (s.ready[seat]) refuse("You're already ready");
  s.ready[seat] = true;
  if (!s.ready.every(Boolean)) return;
  s.hand++;
  fresh(s, random);
}

export function outcome(s: State): Result | null {
  if (!s.over || s.hand + 1 < s.length) return null;
  const [a, b] = s.scores;
  return { winners: a === b ? [] : [a > b ? 0 : 1] };
}

export function see({ hands, ...table }: State, seat: Seat | null): View {
  return { ...table, cards: seat === null ? [] : hands[seat], left: hands.map((h) => h.length) };
}
