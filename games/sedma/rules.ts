import {
  deal,
  deck,
  isCard,
  judgeTrick,
  matchRules,
  type Play,
  type PlayingCard,
  RANKS,
  type Random,
  type Result,
  rankLabel,
  refuse,
  type Seat,
  sortByRank,
  teamOf,
  teamWins,
  without,
} from 'zolvery';

export const HAND = 4;
export const GOALS: Record<string, number> = { one: 1, three: 3, five: 5, ten: 10 };
export const PACK = deck({ ranks: RANKS.slice(5) });
export const RULES = matchRules(['7']);

export const worth = (card: PlayingCard) => (card[0] === 'A' || card[0] === 'T' ? 10 : 0);
export const pot = (plays: readonly Play[]) => plays.reduce((n, p) => n + worth(p.card), 0);
/** Whether `card` would take over a trick that began with `led`. */
export const matches = (card: PlayingCard, led: PlayingCard) =>
  card[0] === led[0] || card[0] === '7';

const ORDER = '89JQKTA7';
export const sorted = (cards: readonly PlayingCard[]) =>
  sortByRank(cards, { low: true, power: (c) => ORDER.indexOf(c[0]) });

export interface Taken {
  plays: Play[];
  winner: Seat;
  points: number;
}

export interface Scored {
  side: number;
  /** Game points won. */
  points: number;
  /** Card points each side took. */
  taken: number[];
}

interface Table {
  seats: number;
  goal: number;
  hand: number;
  over: boolean;
  leader: Seat;
  trick: Play[];
  done: Taken[];
  /** Card points each side has taken this hand. */
  taken: number[];
  scores: number[];
  history: Scored[];
  ready: boolean[];
}

export interface State extends Table {
  hands: PlayingCard[][];
  stock: PlayingCard[];
}

export interface View extends Table {
  cards: PlayingCard[];
  /** Cards left in each hand. */
  left: number[];
  stock: number;
}

type Now = { seats: number; leader: Seat; trick: readonly Play[] };
export const toPlay = (t: Now) => (t.leader + t.trick.length) % t.seats;
/** Whether the leader may end the trick or carry it on. */
export const deciding = (t: Now) => t.trick.length > 0 && t.trick.length % t.seats === 0;

export function legal(cards: readonly PlayingCard[], t: Now): PlayingCard[] {
  return deciding(t) ? cards.filter((c) => matches(c, t.trick[0].card)) : cards.slice();
}

function fresh(s: State, random: Random) {
  const { hands, rest } = deal(random.shuffle(PACK), s.seats, HAND);
  s.hands = hands.map(sorted);
  s.stock = rest;
  s.over = false;
  s.trick = [];
  s.done = [];
  s.taken = [0, 0];
  s.ready = Array(s.seats).fill(false);
}

export function start(seats: number, goal: number, random: Random): State {
  const s: State = {
    seats,
    goal,
    hand: 0,
    over: false,
    leader: 0,
    trick: [],
    done: [],
    taken: [0, 0],
    scores: [0, 0],
    history: [],
    ready: [],
    hands: [],
    stock: [],
  };
  fresh(s, random);
  return s;
}

export function acting(s: State): Seat[] {
  if (s.over) return s.ready.flatMap((r, i) => (r ? [] : [i]));
  return [toPlay(s)];
}

function close(s: State) {
  const winner = judgeTrick(s.trick, RULES)!.seat;
  const side = teamOf(winner);
  const final = !s.stock.length && !s.hands[winner].length;
  const points = pot(s.trick) + (final ? 10 : 0);
  s.done = [...s.done, { plays: s.trick, winner, points }];
  s.taken[side] += points;
  s.trick = [];
  s.leader = winner;
  if (final) {
    const top = s.taken[0] > s.taken[1] ? 0 : 1;
    const all = s.done.every((t) => teamOf(t.winner) === top);
    const won = all ? 3 : s.taken[1 - top] === 0 ? 2 : 1;
    s.scores[top] += won;
    s.history = [...s.history, { side: top, points: won, taken: s.taken.slice() }];
    s.over = true;
    return;
  }
  while (s.stock.length && s.hands.some((h) => h.length < HAND))
    for (let k = 0; k < s.seats && s.stock.length; k++) {
      const h = s.hands[(winner + k) % s.seats];
      if (h.length < HAND) h.push(s.stock.pop()!);
    }
  s.hands = s.hands.map(sorted);
}

export function playCard(s: State, seat: Seat, card: unknown) {
  if (s.over) refuse('This hand is over');
  if (seat !== toPlay(s)) refuse("It isn't your turn");
  const hand = s.hands[seat];
  if (!isCard(card) || !hand.includes(card)) refuse("That card isn't in your hand");
  if (!legal(hand, s).includes(card))
    refuse(`Carry on with a ${rankLabel(s.trick[0].card)} or a 7, or end the trick`);
  s.hands[seat] = without(hand, card);
  s.trick = [...s.trick, { seat, card }];
  if (deciding(s) && !legal(s.hands[s.leader], s).length) close(s);
}

export function stop(s: State, seat: Seat) {
  if (s.over) refuse('This hand is over');
  if (seat !== toPlay(s)) refuse("It isn't your turn");
  if (!deciding(s)) refuse('Play a card first');
  close(s);
}

export function next(s: State, seat: Seat, random: Random) {
  if (!s.over) refuse('Finish this hand first');
  if (s.ready[seat]) refuse("You're already ready");
  s.ready[seat] = true;
  if (!s.ready.every(Boolean)) return;
  // The winning side leads, taking turns within a team.
  const side = s.history[s.history.length - 1].side;
  const opener = s.done[0].plays[0].seat;
  s.leader = s.seats === 2 ? side : teamOf(opener) === side ? (opener + 2) % 4 : (opener + 1) % 4;
  s.hand++;
  fresh(s, random);
}

export function outcome(s: State): Result | null {
  const i = s.scores.findIndex((v) => v >= s.goal);
  return s.over && i >= 0 ? teamWins(i, s.seats) : null;
}

export function see({ hands, stock, ...table }: State, seat: Seat | null): View {
  return {
    ...table,
    cards: seat === null ? [] : hands[seat],
    left: hands.map((h) => h.length),
    stock: stock.length,
  };
}
