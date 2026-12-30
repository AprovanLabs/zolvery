import {
  followSuit,
  isCard,
  type Play,
  type PlayingCard,
  RANKS,
  type Random,
  type Result,
  rankValue,
  refuse,
  type Seat,
  type Suit,
  sortHand,
  suitName,
  suitOf,
  trickWinner,
  without,
} from 'zolvery';

/** Two through ten in three suits. */
export const PACK_RANKS = RANKS.slice(0, 9);
export const PACK_SUITS: Suit[] = ['S', 'H', 'C'];
export const HAND = PACK_RANKS.length;
/** What the first trick of each hand is worth. */
export const OPENING = 5;
export const LENGTHS: Record<string, number> = { two: 2, four: 4 };

export const sorted = (cards: readonly PlayingCard[]) =>
  sortHand(cards, { suits: PACK_SUITS, low: true });

export interface Taken {
  plays: Play[];
  winner: Seat;
  points: number;
}

interface Table {
  /** Hands in the match. */
  length: number;
  /** Index of the current hand. */
  hand: number;
  over: boolean;
  leader: Seat;
  trick: Play[];
  done: Taken[];
  /** Points the current trick is worth. */
  prize: number;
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
  /** Cards left in each seat's hand. */
  left: number[];
}

export const toPlay = (t: { leader: Seat; trick: readonly Play[] }) =>
  (t.leader + t.trick.length) % 2;

export const legal = (cards: readonly PlayingCard[], trick: readonly Play[]) =>
  followSuit(cards, trick);

function fresh(s: State, random: Random) {
  s.hands = [[], []];
  // Each seat gets one card of every rank. The third sits out unseen.
  for (const r of PACK_RANKS) {
    const [a, b] = random.shuffle(PACK_SUITS);
    s.hands[0].push(`${r}${a}`);
    s.hands[1].push(`${r}${b}`);
  }
  s.hands = s.hands.map(sorted);
  s.over = false;
  s.leader = s.hand % 2;
  s.trick = [];
  s.done = [];
  s.prize = OPENING;
  s.taken = [0, 0];
  s.ready = [false, false];
}

export function start(length: number, random: Random): State {
  const s: State = {
    length,
    hand: 0,
    over: false,
    leader: 0,
    trick: [],
    done: [],
    prize: OPENING,
    taken: [0, 0],
    scores: [0, 0],
    history: [],
    ready: [false, false],
    hands: [[], []],
  };
  fresh(s, random);
  return s;
}

export function acting(s: State): Seat[] {
  if (s.over) return [0, 1].filter((i) => !s.ready[i]);
  return [toPlay(s)];
}

export function playCard(s: State, seat: Seat, card: unknown) {
  if (s.over) refuse('This hand is over');
  if (seat !== toPlay(s)) refuse("It isn't your turn");
  const hand = s.hands[seat];
  if (!isCard(card) || !hand.includes(card)) refuse("That card isn't in your hand");
  if (!legal(hand, s.trick).includes(card)) refuse(`Follow ${suitName(suitOf(s.trick[0].card))}`);
  s.hands[seat] = without(hand, card);
  s.trick = [...s.trick, { seat, card }];
  if (s.trick.length < 2) return;

  const won = trickWinner(s.trick)!;
  s.done = [...s.done, { plays: s.trick, winner: won.seat, points: s.prize }];
  s.taken[won.seat] += s.prize;
  s.prize = rankValue(won.card);
  s.leader = 1 - s.leader;
  s.trick = [];
  if (s.done.length === HAND) {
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
