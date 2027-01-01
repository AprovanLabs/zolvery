import {
  deal,
  deck,
  followSuit,
  generate,
  isCard,
  type Play,
  type PlayingCard,
  RANKS,
  type Random,
  type Rank,
  type Result,
  rankValue,
  refuse,
  type Seat,
  SUITS,
  type Suit,
  sortHand,
  suitName,
  suitOf,
  trickWinner,
  without,
} from 'zolvery';
import { ahead, type Land, makeLand } from './map';

/** Cards in each hand, and so tricks in each hand. */
export const HAND = 8;
export const LENGTHS: Record<string, number> = { one: 1, two: 2, three: 3 };

/** Ranks of each suit in the pack, so that a few cards always sit out unseen. */
const PACK: Record<number, number> = { 2: 6, 3: 7, 4: 9 };
export const packRanks = (seats: number): Rank[] => RANKS.slice(RANKS.length - PACK[seats]);

/** Who leads after a trick. Two players take turns leading; otherwise the winner leads. */
export const nextLead = (leader: Seat, winner: Seat, seats: number) =>
  seats === 2 ? 1 - leader : winner;

export interface Taken {
  plays: Play[];
  winner: Seat;
  /** The trump this trick was played under. */
  trump: Suit;
}

interface Table {
  length: number;
  hand: number;
  /** Who leads the first trick of the match. */
  opener: Seat;
  land: Land;
  /** Regions the wagon has stood on, the start first. */
  route: number[];
  leader: Seat;
  trick: Play[];
  done: Taken[];
  /** The winner choosing where to drive, or -1. */
  driver: Seat;
  taken: number[];
  scores: number[];
  history: number[][];
  over: boolean;
  ready: boolean[];
}

export interface State extends Table {
  hands: PlayingCard[][];
}

export interface View extends Table {
  cards: PlayingCard[];
  left: number[];
}

type Spot = Pick<Table, 'land' | 'route'>;
export const wagon = (t: Spot) => t.route[t.route.length - 1];
export const trumpOf = (t: Spot) => t.land.suits[wagon(t)];
export const stops = (t: Spot) => ahead(t.land.near, t.route);
export const toPlay = (t: Pick<Table, 'leader' | 'trick' | 'scores'>) =>
  (t.leader + t.trick.length) % t.scores.length;
export const legal = (cards: readonly PlayingCard[], trick: readonly Play[]) =>
  followSuit(cards, trick);
export const firstLead = (t: Pick<Table, 'opener' | 'scores'>, hand: number) =>
  (t.opener + hand) % t.scores.length;
export const totals = (t: Pick<Table, 'scores' | 'taken' | 'over'>) =>
  t.scores.map((v, i) => v + (t.over ? 0 : t.taken[i]));

/** How uneven a deal is. Lower is fairer. */
function uneven(hands: PlayingCard[][], low: number): number {
  let worst = 0;
  let best = Infinity;
  let cost = 0;
  for (const h of hands) {
    let power = 0;
    const count = [0, 0, 0, 0];
    for (const c of h) {
      const v = rankValue(c) - low;
      power += v * v;
      count[SUITS.indexOf(suitOf(c))]++;
    }
    worst = Math.max(worst, power);
    best = Math.min(best, power);
    for (const n of count) if (n > 3) cost += (n - 3) * 30;
  }
  return worst - best + cost;
}

function dealHands(seats: number, random: Random): PlayingCard[][] {
  const ranks = packRanks(seats);
  const low = 15 - ranks.length;
  const make = (r: Random) => deal(deck({ ranks }, r), seats, HAND).hands;
  // The most even of several deals, so one lucky hand can't run away with the game.
  const hands = generate(random, {
    make,
    score: (h) => -uneven(h, low),
    tries: 12,
    fallback: () => make(random),
  });
  return hands.map((h) => sortHand(h));
}

function fresh(s: State, random: Random) {
  const seats = s.scores.length;
  s.land = makeLand(random, HAND);
  s.route = [s.land.start];
  s.hands = dealHands(seats, random);
  s.leader = firstLead(s, s.hand);
  s.trick = [];
  s.done = [];
  s.driver = -1;
  s.taken = Array(seats).fill(0);
  s.ready = Array(seats).fill(false);
  s.over = false;
}

export function start(seats: number, length: number, random: Random): State {
  const s = {
    length,
    hand: 0,
    opener: random.int(0, seats - 1),
    scores: Array<number>(seats).fill(0),
    history: [],
  } as unknown as State;
  fresh(s, random);
  return s;
}

export function acting(s: State): Seat[] {
  if (s.over) return s.ready.flatMap((r, i) => (r ? [] : [i]));
  return [s.driver >= 0 ? s.driver : toPlay(s)];
}

function arrive(s: State, seat: Seat, to: number) {
  s.route = [...s.route, to];
  s.taken[seat] += s.land.points[to];
  s.driver = -1;
  s.leader = nextLead(s.leader, seat, s.scores.length);
  if (s.done.length === HAND) {
    s.over = true;
    s.history = [...s.history, s.taken.slice()];
    s.scores = s.scores.map((v, i) => v + s.taken[i]);
  }
}

export function playCard(s: State, seat: Seat, card: unknown) {
  if (s.over) refuse('This hand is over');
  if (s.driver >= 0) refuse('Drive the wagon first');
  if (seat !== toPlay(s)) refuse("It isn't your turn");
  const hand = s.hands[seat];
  if (!isCard(card) || !hand.includes(card)) refuse("That card isn't in your hand");
  if (!legal(hand, s.trick).includes(card)) refuse(`Follow ${suitName(suitOf(s.trick[0].card))}`);
  s.hands[seat] = without(hand, card);
  s.trick = [...s.trick, { seat, card }];
  if (s.trick.length < s.scores.length) return;

  const trump = trumpOf(s);
  const won = trickWinner(s.trick, { trump })!.seat;
  s.done = [...s.done, { plays: s.trick, winner: won, trump }];
  s.trick = [];
  const open = stops(s);
  if (s.done.length === HAND) {
    // Trump no longer matters, so the wagon takes the richest stop.
    arrive(
      s,
      won,
      open.reduce((a, b) => (s.land.points[b] > s.land.points[a] ? b : a)),
    );
  } else if (open.length === 1) arrive(s, won, open[0]);
  else s.driver = won;
}

export function drive(s: State, seat: Seat, to: unknown) {
  if (s.driver < 0 || s.over) refuse('Win a trick to drive');
  if (seat !== s.driver) refuse("It isn't your turn");
  if (typeof to !== 'number' || !stops(s).includes(to)) refuse("The wagon can't go there");
  arrive(s, seat, to);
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
  const top = Math.max(...s.scores);
  const w = s.scores.flatMap((v, i) => (v === top ? [i] : []));
  return { winners: w.length === s.scores.length ? [] : w };
}

export function see({ hands, ...table }: State, seat: Seat | null): View {
  return { ...table, cards: seat === null ? [] : hands[seat], left: hands.map((h) => h.length) };
}
