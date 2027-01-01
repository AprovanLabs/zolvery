import {
  deal,
  deck,
  isCard,
  judgeTrick,
  type Play,
  type PlayingCard,
  type Random,
  type Result,
  rankRules,
  rankValue,
  refuse,
  type Seat,
  sortByRank,
  without,
} from 'zolvery';

export const HAND = 3;
export const GOAL = 5;

/** Threes are highest, then twos, aces, and down to fours. */
export const power = (card: PlayingCard) => {
  const v = rankValue(card);
  return v <= 3 ? v + 13 : v;
};
export const RULES = rankRules({ power, ties: 'tie' });
export const sorted = (cards: readonly PlayingCard[]) => sortByRank(cards, { low: true, power });

export interface Taken {
  plays: Play[];
  winner: Seat | null;
}

export interface Ended {
  /** Null for a drawn hand. */
  winner: Seat | null;
  how: 'played' | 'folded' | 'dared';
  points: number;
}

interface Table {
  hand: number;
  over: boolean;
  leader: Seat;
  trick: Play[];
  done: Taken[];
  /** Who dared, if anyone. */
  dare: Seat | null;
  accepted: boolean;
  scores: number[];
  history: Ended[];
  ready: boolean[];
}

export interface State extends Table {
  hands: PlayingCard[][];
}

export interface View extends Table {
  cards: PlayingCard[];
}

export const toPlay = (t: { leader: Seat; trick: readonly Play[] }) =>
  (t.leader + t.trick.length) % 2;
export const pending = (t: { dare: Seat | null; accepted: boolean }) =>
  t.dare !== null && !t.accepted;
export const tricksOf = (done: readonly Taken[], seat: Seat) =>
  done.filter((t) => t.winner === seat).length;

function fresh(s: State, random: Random) {
  s.hands = deal(deck('standard', random), 2, HAND).hands.map(sorted);
  s.over = false;
  s.leader = s.hand % 2;
  s.trick = [];
  s.done = [];
  s.dare = null;
  s.accepted = false;
  s.ready = [false, false];
}

export function start(random: Random): State {
  const s: State = {
    hand: 0,
    over: false,
    leader: 0,
    trick: [],
    done: [],
    dare: null,
    accepted: false,
    scores: [0, 0],
    history: [],
    ready: [],
    hands: [],
  };
  fresh(s, random);
  return s;
}

export function acting(s: State): Seat[] {
  if (s.over) return [0, 1].filter((i) => !s.ready[i]);
  return [pending(s) ? 1 - s.dare! : toPlay(s)];
}

function finish(s: State, winner: Seat | null, how: Ended['how']) {
  const points = winner === null ? 0 : how === 'dared' ? GOAL - s.scores[winner] : 1;
  if (winner !== null) s.scores[winner] += points;
  s.history = [...s.history, { winner, how, points }];
  s.over = true;
}

function mine(s: State, seat: Seat) {
  if (s.over) refuse('This hand is over');
  if (pending(s)) refuse('Answer the dare first');
  if (seat !== toPlay(s)) refuse("It isn't your turn");
}

export function playCard(s: State, seat: Seat, card: unknown) {
  mine(s, seat);
  const hand = s.hands[seat];
  if (!isCard(card) || !hand.includes(card)) refuse("That card isn't in your hand");
  s.hands[seat] = without(hand, card);
  s.trick = [...s.trick, { seat, card }];
  if (s.trick.length < 2) return;
  const winner = judgeTrick(s.trick, RULES)?.seat ?? null;
  s.done = [...s.done, { plays: s.trick, winner }];
  s.trick = [];
  if (winner !== null) s.leader = winner;
  const a = tricksOf(s.done, 0);
  const b = tricksOf(s.done, 1);
  const left = HAND - s.done.length;
  if (Math.abs(a - b) > left || !left)
    finish(s, a === b ? null : a > b ? 0 : 1, s.accepted ? 'dared' : 'played');
}

export function dare(s: State, seat: Seat) {
  mine(s, seat);
  if (s.dare !== null) refuse('The dare is already on');
  s.dare = seat;
}

export function answer(s: State, seat: Seat, accept: boolean) {
  if (s.over) refuse('This hand is over');
  if (!pending(s)) refuse('Nobody has dared');
  if (seat === s.dare) refuse("It isn't your turn");
  if (accept) s.accepted = true;
  else finish(s, s.dare, 'folded');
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
  const i = s.scores.findIndex((v) => v >= GOAL);
  return s.over && i >= 0 ? { winners: [i] } : null;
}

export function see({ hands, ...table }: State, seat: Seat | null): View {
  return { ...table, cards: seat === null ? [] : hands[seat] };
}
