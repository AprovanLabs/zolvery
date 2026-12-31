import {
  deal,
  deck,
  isCard,
  type PlayingCard,
  type Random,
  type Result,
  refuse,
  type Seat,
} from 'zolvery';
import { problem, shapeOf, sorted } from './shapes';

export const HAND_SIZE = 13;

/** One turn as everyone saw it. No cards is a pass. */
export interface Turn {
  seat: Seat;
  cards: PlayingCard[];
}

export interface Scored {
  winner: Seat;
  points: number;
  hands: PlayingCard[][];
}

export interface Table {
  /** How many hands the match lasts. */
  rounds: number;
  hand: number;
  scores: number[];
  turn: Seat;
  turns: Turn[];
  scored: Scored | null;
  ready: boolean[];
}

export interface State extends Table {
  hands: PlayingCard[][];
}

export interface View extends Table {
  cards: PlayingCard[];
  left: number[];
}

/** The climb in progress, read from the turns so far. */
export interface Climb {
  /** Plays of the current climb, or of the one just finished. */
  plays: Turn[];
  /** Seats that passed since the last play. */
  passed: Seat[];
  /** True when everyone else passed and the winner leads next. */
  over: boolean;
}

export function climbOf(turns: readonly Turn[], seats: number): Climb {
  let c: Climb = { plays: [], passed: [], over: false };
  for (const t of turns) {
    if (t.cards.length) {
      if (c.over) c = { plays: [], passed: [], over: false };
      c.plays.push(t);
      c.passed = [];
    } else {
      c.passed.push(t.seat);
      c.over = c.passed.length >= seats - 1;
    }
  }
  return c;
}

/** The play to beat, or null when the mover leads. */
export function toBeat(c: Climb): Turn | null {
  return c.over || !c.plays.length ? null : c.plays[c.plays.length - 1];
}

export const leader = (hand: number, seats: number) => hand % seats;

function fresh(s: State, random: Random) {
  const n = s.scores.length;
  s.hands = deal(deck('standard', random), n, HAND_SIZE).hands.map(sorted);
  s.turn = leader(s.hand, n);
  s.turns = [];
  s.scored = null;
  s.ready = s.hands.map(() => false);
}

export function start(seats: number, rounds: number, random: Random): State {
  const s = { rounds, hand: 0, scores: Array<number>(seats).fill(0) } as State;
  fresh(s, random);
  return s;
}

export const acting = (s: State): Seat[] =>
  s.scored ? s.ready.flatMap((r, i) => (r ? [] : [i])) : [s.turn];

function check(s: State, seat: Seat) {
  if (s.scored) refuse('This hand is over');
  if (seat !== s.turn) refuse("It isn't your turn");
  return toBeat(climbOf(s.turns, s.hands.length));
}

export function lay(s: State, seat: Seat, cards: unknown) {
  const on = check(s, seat);
  const hand = s.hands[seat];
  if (!Array.isArray(cards) || cards.length > hand.length) refuse('Choose cards from your hand');
  for (let i = 0; i < cards.length; i++) {
    const c = cards[i];
    if (!isCard(c) || !hand.includes(c)) refuse("That card isn't in your hand");
    if (cards.indexOf(c) !== i) refuse('Each card can be played once');
  }
  const why = problem(cards, on && shapeOf(on.cards));
  if (why) refuse(why);
  const left = hand.filter((c) => !cards.includes(c));
  s.hands[seat] = left;
  s.turns.push({ seat, cards: sorted(cards) });
  if (left.length) {
    s.turn = (seat + 1) % s.hands.length;
    return;
  }
  const points = s.hands.reduce((n, h) => n + h.length, 0);
  s.scores[seat] += points;
  s.scored = { winner: seat, points, hands: s.hands.map((h) => h.slice()) };
}

export function pass(s: State, seat: Seat) {
  const on = check(s, seat);
  if (!on) refuse("You're leading, so play some cards");
  s.turns.push({ seat, cards: [] });
  s.turn = (seat + 1) % s.hands.length;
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
  if (!s.scored || s.hand + 1 < s.rounds) return null;
  if (s.rounds === 1) return { winners: [s.scored.winner] };
  const best = Math.max(...s.scores);
  const winners = s.scores.flatMap((p, i) => (p === best ? [i] : []));
  return { winners: winners.length === s.scores.length ? [] : winners };
}

export function see({ hands, ...table }: State, seat: Seat | null): View {
  return {
    ...table,
    cards: seat === null ? [] : hands[seat],
    left: hands.map((h) => h.length),
  };
}
