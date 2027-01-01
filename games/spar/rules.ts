import {
  deal,
  deck,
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
  sortHand,
  suitName,
  suitOf,
  trickWinner,
  without,
} from 'zolvery';

export const HAND = 5;
export const GOALS: Record<string, number> = { three: 3, five: 5, ten: 10 };
/** Sixes up to aces, without the ace of spades. */
export const PACK = without(deck({ ranks: RANKS.slice(4) }), 'AS');

export const sorted = (cards: readonly PlayingCard[]) => sortHand(cards, { low: true });

/** What winning the last trick with `card` pays. */
export const prize = (card: PlayingCard) => {
  const v = rankValue(card);
  return v === 6 ? 3 : v === 7 ? 2 : 1;
};

export interface Taken {
  plays: Play[];
  winner: Seat;
}

/** How one hand ended. */
export interface Won {
  seat: Seat;
  card: PlayingCard;
  points: number;
}

interface Table {
  goal: number;
  hand: number;
  over: boolean;
  leader: Seat;
  trick: Play[];
  done: Taken[];
  scores: number[];
  history: Won[];
  ready: boolean[];
}

export interface State extends Table {
  hands: PlayingCard[][];
}

export interface View extends Table {
  cards: PlayingCard[];
}

export const toPlay = (t: { leader: Seat; trick: readonly Play[]; scores: readonly number[] }) =>
  (t.leader + t.trick.length) % t.scores.length;

export const legal = (cards: readonly PlayingCard[], trick: readonly Play[]) =>
  followSuit(cards, trick);

/** The winner of a hand deals the next, so the seat after them leads. */
export const firstLead = (t: { history: readonly Won[]; scores: readonly number[] }) => {
  const last = t.history[t.history.length - 1];
  return last ? (last.seat + 1) % t.scores.length : 0;
};

function fresh(s: State, random: Random) {
  s.hands = deal(random.shuffle(PACK), s.scores.length, HAND).hands.map(sorted);
  s.over = false;
  s.leader = firstLead(s);
  s.trick = [];
  s.done = [];
  s.ready = s.scores.map(() => false);
}

export function start(seats: number, goal: number, random: Random): State {
  const s: State = {
    goal,
    hand: 0,
    over: false,
    leader: 0,
    trick: [],
    done: [],
    scores: Array(seats).fill(0),
    history: [],
    ready: [],
    hands: [],
  };
  fresh(s, random);
  return s;
}

export function acting(s: State): Seat[] {
  if (s.over) return s.ready.flatMap((r, i) => (r ? [] : [i]));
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
  const n = s.scores.length;
  const final = s.done.length === HAND - 1;
  // Nobody has a choice left, so the lead turns every last card over.
  if (final)
    for (let k = 1; k < n; k++) {
      const i = (seat + k) % n;
      s.trick.push({ seat: i, card: s.hands[i][0] });
      s.hands[i] = [];
    }
  if (s.trick.length < n) return;

  const won = trickWinner(s.trick)!;
  s.done = [...s.done, { plays: s.trick, winner: won.seat }];
  s.leader = won.seat;
  s.trick = [];
  if (!final) return;

  const points = prize(won.card);
  s.scores[won.seat] += points;
  s.history = [...s.history, { seat: won.seat, card: won.card, points }];
  s.over = true;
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
  const i = s.scores.findIndex((v) => v >= s.goal);
  return s.over && i >= 0 ? { winners: [i] } : null;
}

export function see({ hands, ...table }: State, seat: Seat | null): View {
  return { ...table, cards: seat === null ? [] : hands[seat] };
}
