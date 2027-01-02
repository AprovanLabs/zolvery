// Dhumbal, the Nepali game of shedding points, for two to five players.
import {
  aceLow,
  combinations,
  type DrawFrom,
  type DrawTable,
  type DrawView,
  deck,
  drawTurns,
  groupByRank,
  isMeld,
  isSet,
  type PlayingCard,
  pipValue,
  type Random,
  type Result,
  refuse,
  type Seat,
  sortByRank,
} from 'zolvery';

export const HAND = 5;
export const PENALTY = 25;
export const ROUNDS = [3, 5, 8];
export const LIMITS = [5, 7, 10];
/** Turns each player gets before a round is called off. */
export const MOST_TURNS = 15;

/** Jacks are worth nothing in the Nepali game without jokers. */
export const worth = (c: PlayingCard) => (c[0] === 'J' ? 0 : pipValue(c));
export const total = (cards: readonly PlayingCard[]) => cards.reduce((n, c) => n + worth(c), 0);
export const sorted = (cards: readonly PlayingCard[]) =>
  sortByRank(cards, { low: true, power: aceLow });

/** Whether these cards may be thrown together: one card, a set, or a run. */
export const throwable = (cards: readonly PlayingCard[]) =>
  cards.length === 1 || isSet(cards, { size: 2 }) || isMeld(cards);

/** Every throw a hand allows, runs in order. */
export function throws(hand: readonly PlayingCard[]): PlayingCard[][] {
  const out: PlayingCard[][] = hand.map((c) => [c]);
  for (const g of groupByRank(hand))
    for (let k = 2; k <= g.length; k++) out.push(...combinations(g, k));
  const order = sorted(hand);
  for (const start of order) {
    const run = [start];
    for (;;) {
      const at = aceLow(run[run.length - 1]) + 1;
      const next = order.find((c) => c[1] === start[1] && aceLow(c) === at);
      if (!next) break;
      run.push(next);
      if (run.length >= 3) out.push(run.slice());
    }
  }
  return out;
}

/** The choice after pressing `card`: added when the hand holds a throw with all of them, else alone. */
export function choose(
  hand: readonly PlayingCard[],
  picked: readonly PlayingCard[],
  card: PlayingCard,
): PlayingCard[] {
  if (picked.includes(card)) {
    const rest = picked.filter((c) => c !== card);
    return rest.length > 1 && !throws(hand).some((t) => rest.every((c) => t.includes(c)))
      ? []
      : rest;
  }
  const more = [...picked, card];
  return throws(hand).some((t) => more.every((c) => t.includes(c))) ? sorted(more) : [card];
}

export interface Round {
  /** Who showed, or null when the cards ran out. */
  caller: Seat | null;
  /** Seats that take nothing. */
  winners: Seat[];
  hands: PlayingCard[][];
  points: number[];
}

interface Match {
  length: number;
  /** Most points a hand may hold to show. */
  limit: number;
  scores: number[];
  rounds: Round[];
}

export interface State extends DrawTable<PlayingCard>, Match {}
export interface View extends DrawView<PlayingCard>, Match {}

export const turns = drawTurns<State>({
  first: 'discard',
  take: 'latest',
  most: HAND,
  reshuffles: 1,
  check(cards) {
    if (!throwable(cards)) refuse('Throw one card, a matching set, or a run of three in one suit');
    return sorted(cards);
  },
});

const fresh = (seats: number, round: number, random: Random) =>
  turns.deal(deck('standard', random), { seats, each: HAND, turn: round % seats });

export function start(seats: number, length: number, limit: number, random: Random): State {
  return { ...fresh(seats, 0, random), length, limit, scores: Array(seats).fill(0), rounds: [] };
}

export function score(hands: PlayingCard[][], caller: Seat | null): Round {
  const held = hands.map(total);
  const low = Math.min(...held);
  const lowest = held.flatMap((p, i) => (p === low ? [i] : []));
  if (caller === null)
    return { caller, winners: lowest, hands, points: held.map((p) => (p === low ? 0 : p)) };
  const mine = held[caller];
  const caught = held.flatMap((p, i) => (i !== caller && p <= mine ? [i] : []));
  if (!caught.length)
    return {
      caller,
      winners: [caller],
      hands,
      points: held.map((p, i) => (i === caller ? 0 : p)),
    };
  return {
    caller,
    winners: caught,
    hands,
    points: held.map((p, i) => (i === caller ? PENALTY : p <= mine ? 0 : p)),
  };
}

function finish(s: State, caller: Seat | null, random: Random) {
  turns.end(s);
  const r = score(
    s.hands.map((h) => h.slice()),
    caller,
  );
  s.rounds.push(r);
  s.scores = s.scores.map((p, i) => p + r.points[i]);
  if (s.rounds.length < s.length) Object.assign(s, fresh(s.hands.length, s.rounds.length, random));
}

export interface Throw {
  cards: PlayingCard[];
  from: DrawFrom;
}

export function play(s: State, args: unknown, random: Random) {
  const { cards, from } = (args && typeof args === 'object' ? args : {}) as Partial<Throw>;
  if (from === undefined || from === null) refuse('Choose where to draw from');
  turns.play(s, cards, from, random);
  if (!turns.canDraw(s) || s.plays.length >= MOST_TURNS * s.hands.length) finish(s, null, random);
}

export function show(s: State, random: Random) {
  turns.ready(s);
  if (total(s.hands[s.turn]) > s.limit) refuse(`You need ${s.limit} points or fewer to show`);
  finish(s, s.turn, random);
}

export function outcome(s: State): Result | null {
  if (s.rounds.length < s.length) return null;
  const low = Math.min(...s.scores);
  const winners = s.scores.flatMap((p, i) => (p === low ? [i] : []));
  return { winners, label: `${low} point${low === 1 ? '' : 's'} after ${s.length} rounds` };
}

export const see = (s: State, seat: Seat | null): View => turns.see(s, seat);
