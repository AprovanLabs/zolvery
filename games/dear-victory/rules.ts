import { type Random, type Result, refuse, type Seat } from 'zolvery';

/** Cards run from 1 to this, one of each. */
export const TOP = 20;
/** What the tricks of a round are worth. The total is odd, so a round has a winner. */
export const PRIZES = [1, 2, 3, 4, 4, 5, 5, 6, 6, 7];
export const TRICKS = PRIZES.length;
export const TOTAL = PRIZES.reduce((a, b) => a + b, 0);
/** How far a prize may stray from its place in rising order. */
const STRAY = 6;
export const LENGTHS: Record<string, number> = { one: 1, two: 2 };

export interface Taken {
  leader: Seat;
  /** The card led, then the answer. */
  cards: [number, number];
  winner: Seat;
  prize: number;
}

export interface State {
  /** Rounds in the match. */
  length: number;
  round: number;
  /** Each seat's cards, lowest first. Both hands are open. */
  hands: number[][];
  prizes: number[];
  leader: Seat;
  /** The card led to this trick, or 0. */
  led: number;
  done: Taken[];
  /** Points each seat took in this round. */
  taken: number[];
  /** Points from finished rounds. */
  scores: number[];
  history: number[][];
  /** The round before, so its end can still be shown. */
  before: Round | null;
}

export type Round = Pick<State, 'hands' | 'prizes' | 'done'>;

export const over = (s: State) => s.done.length === TRICKS;
export const toPlay = (s: State): Seat => (s.led ? 1 - s.leader : s.leader);
export const opener = (round: number): Seat => round % 2;
export const winning = (t: Taken) => Math.max(t.cards[0], t.cards[1]);
export const totals = (s: State) => s.scores.map((n, i) => n + (over(s) ? 0 : s.taken[i]));
export const cardOf = (t: Taken, seat: Seat) => t.cards[seat === t.leader ? 0 : 1];
export const points = (n: number) => `${n} point${n === 1 ? '' : 's'}`;

/** Splits each pair of neighbors, so both hands add up to the same. */
export function deal(random: Random): number[][] {
  const high = random.shuffle(Array.from({ length: TRICKS }, (_, i) => i % 2));
  const hands: number[][] = [[], []];
  high.forEach((seat, i) => {
    hands[seat].push(2 * i + 2);
    hands[1 - seat].push(2 * i + 1);
  });
  return hands;
}

/** Prizes in a loose rising order. */
export function lineup(random: Random): number[] {
  return PRIZES.map((p) => ({ p, at: p + random.next() * STRAY }))
    .sort((a, b) => a.at - b.at)
    .map((x) => x.p);
}

function fresh(s: State, random: Random) {
  s.hands = deal(random);
  s.prizes = lineup(random);
  s.leader = opener(s.round);
  s.led = 0;
  s.done = [];
  s.taken = [0, 0];
}

export function start(length: number, random: Random): State {
  const s: State = {
    length,
    round: 0,
    hands: [],
    prizes: [],
    leader: 0,
    led: 0,
    done: [],
    taken: [],
    scores: [0, 0],
    history: [],
    before: null,
  };
  fresh(s, random);
  return s;
}

export function playCard(s: State, seat: Seat, card: unknown, random: Random) {
  if (over(s)) refuse('This round is over');
  if (seat !== toPlay(s)) refuse("It isn't your turn");
  if (typeof card !== 'number' || !s.hands[seat].includes(card))
    refuse("That card isn't in your hand");
  s.hands[seat] = s.hands[seat].filter((c) => c !== card);
  if (!s.led) {
    s.led = card;
    return;
  }
  const winner = card > s.led ? seat : s.leader;
  const prize = s.prizes[s.done.length];
  const t: Taken = { leader: s.leader, cards: [s.led, card], winner, prize };
  s.done = [...s.done, t];
  s.taken[winner] += prize;
  s.led = 0;
  if (over(s)) {
    s.history = [...s.history, s.taken.slice()];
    s.scores = s.scores.map((n, i) => n + s.taken[i]);
    if (s.round + 1 < s.length) {
      s.before = { hands: s.hands, prizes: s.prizes, done: s.done };
      s.round++;
      fresh(s, random);
    }
    return;
  }
  const loser = 1 - winner;
  s.hands[loser] = [...s.hands[loser], winning(t)].sort((a, b) => a - b);
  s.leader = 1 - s.leader;
}

export function outcome(s: State): Result | null {
  if (!over(s) || s.round + 1 < s.length) return null;
  const [a, b] = s.scores;
  return { winners: a === b ? [] : [a > b ? 0 : 1] };
}
