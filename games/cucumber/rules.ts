import {
  deal,
  deck,
  isCard,
  judgeTrick,
  leaders,
  type Play,
  type PlayingCard,
  type Random,
  type Result,
  rankLabel,
  rankRules,
  rankValue,
  refuse,
  type Seat,
  sortByRank,
  without,
} from 'zolvery';

export const HAND = 7;
export const LENGTHS: Record<string, number> = { three: 3, five: 5, eight: 8 };
/** Suits don't count, and the later of equal cards wins. */
export const RULES = rankRules({ ties: 'last' });

export const sorted = (cards: readonly PlayingCard[]) => sortByRank(cards, { low: true });

export interface Taken {
  plays: Play[];
  winner: Seat;
}

/** How one round ended. */
export interface Caught {
  seat: Seat;
  card: PlayingCard;
  change: number[];
}

interface Table {
  length: number;
  /** Whether matching the losing card takes its value off. */
  bonus: boolean;
  round: number;
  over: boolean;
  leader: Seat;
  trick: Play[];
  done: Taken[];
  scores: number[];
  history: Caught[];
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

/** The value to match, or 0 before a lead. */
export const top = (trick: readonly Play[]) => {
  const best = judgeTrick(trick, RULES);
  return best ? rankValue(best.card) : 0;
};

/** Cards at least as high as the best so far, and the lowest held. */
export function legal(cards: readonly PlayingCard[], trick: readonly Play[]): PlayingCard[] {
  if (!trick.length || !cards.length) return cards.slice();
  const high = top(trick);
  const low = Math.min(...cards.map(rankValue));
  return cards.filter((c) => rankValue(c) >= high || rankValue(c) === low);
}

function fresh(s: State, random: Random) {
  const n = s.scores.length;
  s.hands = deal(deck('standard', random), n, HAND).hands.map(sorted);
  s.over = false;
  s.leader = s.round % n;
  s.trick = [];
  s.done = [];
  s.ready = s.scores.map(() => false);
}

export function start(seats: number, length: number, bonus: boolean, random: Random): State {
  const s: State = {
    length,
    bonus,
    round: 0,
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
  if (s.over) refuse('This round is over');
  if (seat !== toPlay(s)) refuse("It isn't your turn");
  const hand = s.hands[seat];
  if (!isCard(card) || !hand.includes(card)) refuse("That card isn't in your hand");
  if (!legal(hand, s.trick).includes(card))
    refuse(`Match or beat the ${rankLabel(judgeTrick(s.trick, RULES)!.card)}, or play your lowest`);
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

  const won = judgeTrick(s.trick, RULES)!;
  s.done = [...s.done, { plays: s.trick, winner: won.seat }];
  s.leader = won.seat;
  s.trick = [];
  if (!final) return;

  const value = rankValue(won.card);
  const change = s.scores.map(() => 0);
  for (const p of s.done[HAND - 1].plays) {
    if (p.seat === won.seat) change[p.seat] = value;
    else if (s.bonus && rankValue(p.card) === value)
      change[p.seat] = -Math.min(value, s.scores[p.seat]) || 0;
  }
  s.scores = s.scores.map((v, i) => v + change[i]);
  s.history = [...s.history, { seat: won.seat, card: won.card, change }];
  s.over = true;
}

export function next(s: State, seat: Seat, random: Random) {
  if (!s.over) refuse('Finish this round first');
  if (s.ready[seat]) refuse("You're already ready");
  s.ready[seat] = true;
  if (!s.ready.every(Boolean)) return;
  s.round++;
  fresh(s, random);
}

export function outcome(s: State): Result | null {
  if (!s.over || s.round + 1 < s.length) return null;
  const best = leaders(s.scores.map((v) => -v));
  return { winners: best.length === s.scores.length ? [] : best };
}

export function see({ hands, ...table }: State, seat: Seat | null): View {
  return { ...table, cards: seat === null ? [] : hands[seat] };
}
