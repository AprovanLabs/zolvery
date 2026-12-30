import {
  deal,
  deck,
  followSuit,
  isCard,
  type Play,
  type PlayingCard,
  type Random,
  type Result,
  refuse,
  type Seat,
  type Suit,
  sortHand,
  suitName,
  suitOf,
  trickWinner,
  without,
} from 'zolvery';

export const SEATS = [0, 1, 2, 3];
export const HAND = 13;
export const PASS = 3;
export const MOON = 26;
export const OPENER: PlayingCard = '2C';
export const QUEEN: PlayingCard = 'QS';

/** Colors alternate across the hand, low cards first. */
const ORDER: Suit[] = ['C', 'D', 'S', 'H'];
export const sorted = (cards: readonly PlayingCard[]) =>
  sortHand(cards, { suits: ORDER, low: true });

export const pointsOf = (c: PlayingCard) => (c === QUEEN ? 13 : suitOf(c) === 'H' ? 1 : 0);
export const pointsIn = (trick: readonly Play[]) => trick.reduce((n, p) => n + pointsOf(p.card), 0);
export const winnerOf = (trick: readonly Play[]) => trickWinner(trick)!.seat;

/** How far each hand's cards travel: left, right, across, then nowhere. Play goes left. */
const DIRECTIONS = [1, 3, 2, 0];
export const directionOf = (hand: number) => DIRECTIONS[hand % 4];
export const receiver = (seat: Seat, hand: number) => (seat + directionOf(hand)) % 4;
export const giver = (seat: Seat, hand: number) => (seat + 4 - directionOf(hand)) % 4;

/** The score that ends a match. Zero plays a single hand. */
export const LENGTHS: Record<string, number> = { classic: 100, short: 50, single: 0 };

export type Phase = 'pass' | 'play' | 'scored';

export interface Scored {
  /** Points each seat adds. */
  points: number[];
  /** The seat that shot the moon. */
  moon: Seat | null;
}

/** What everyone at the table knows. */
interface Table {
  target: number;
  /** Index of the current hand. */
  hand: number;
  phase: Phase;
  /** The seat that leads the trick in progress. */
  leader: Seat;
  trick: Play[];
  /** Finished tricks of this hand. */
  done: Play[][];
  /** Points taken so far this hand. */
  taken: number[];
  broken: boolean;
  scores: number[];
  history: Scored[];
  /** Seats ready for the next hand. */
  ready: boolean[];
}

export interface State extends Table {
  hands: PlayingCard[][];
  /** What each seat passed this hand. */
  passes: (PlayingCard[] | null)[];
}

/** What one seat sees. */
export interface View extends Table {
  cards: PlayingCard[];
  /** How many cards each seat holds. */
  counts: number[];
  passed: boolean[];
  /** The cards this seat gave away. */
  gave: PlayingCard[] | null;
  /** The cards this seat got, once everyone has passed. */
  got: PlayingCard[] | null;
}

type Position = Pick<Table, 'trick' | 'done' | 'broken'>;

/** The cards of `hand` that may be played now, and why the others may not. */
function choices(hand: readonly PlayingCard[], { trick, done, broken }: Position) {
  const first = !done.length;
  if (!trick.length) {
    if (first) return { cards: hand.filter((c) => c === OPENER), why: 'Lead the two of clubs' };
    const other = hand.filter((c) => suitOf(c) !== 'H');
    if (!broken && other.length) return { cards: other, why: "Hearts aren't broken yet" };
    return { cards: hand.slice(), why: '' };
  }
  const led = suitOf(trick[0].card);
  const cards = followSuit(hand, trick);
  if (cards.length && suitOf(cards[0]) === led)
    return { cards, why: `Follow suit with ${suitName(led)}` };
  const clean = cards.filter((c) => !pointsOf(c));
  if (first && clean.length) return { cards: clean, why: 'No points on the first trick' };
  return { cards, why: '' };
}

export const legal = (hand: readonly PlayingCard[], at: Position) => choices(hand, at).cards;

export function score(taken: readonly number[]): Scored {
  const moon = taken.indexOf(MOON);
  if (moon < 0) return { points: taken.slice(), moon: null };
  return { points: taken.map((_, i) => (i === moon ? 0 : MOON)), moon };
}

export const toPlay = (s: Pick<Table, 'leader' | 'trick'>) => (s.leader + s.trick.length) % 4;

const zeros = () => SEATS.map(() => 0);

function begin(s: State) {
  s.phase = 'play';
  s.leader = s.hands.findIndex((h) => h.includes(OPENER));
}

function fresh(s: State, random: Random) {
  s.hands = deal(deck('standard', random), 4, HAND).hands.map(sorted);
  s.passes = SEATS.map(() => null);
  s.trick = [];
  s.done = [];
  s.taken = zeros();
  s.broken = false;
  s.ready = SEATS.map(() => false);
  s.phase = 'pass';
  if (!directionOf(s.hand)) begin(s);
}

export function start(target: number, random: Random): State {
  const s: State = {
    target,
    hand: 0,
    phase: 'pass',
    leader: 0,
    trick: [],
    done: [],
    taken: [],
    broken: false,
    scores: zeros(),
    history: [],
    ready: [],
    hands: [],
    passes: [],
  };
  fresh(s, random);
  return s;
}

export function acting(s: State): Seat[] {
  if (s.phase === 'pass') return SEATS.filter((i) => !s.passes[i]);
  if (s.phase === 'scored') return SEATS.filter((i) => !s.ready[i]);
  return [toPlay(s)];
}

export function pass(s: State, seat: Seat, cards: unknown) {
  if (s.phase !== 'pass') refuse("It isn't time to pass");
  if (s.passes[seat]) refuse('You already passed');
  if (!Array.isArray(cards) || cards.length !== PASS) refuse('Choose three cards to pass');
  if (new Set(cards).size !== PASS) refuse('Choose three different cards');
  if (!cards.every((c) => isCard(c) && s.hands[seat].includes(c)))
    refuse("That card isn't in your hand");
  s.passes[seat] = sorted(cards);
  s.hands[seat] = s.hands[seat].filter((c) => !cards.includes(c));
  if (s.passes.some((p) => !p)) return;
  for (const i of SEATS) {
    const to = receiver(i, s.hand);
    s.hands[to] = sorted([...s.hands[to], ...s.passes[i]!]);
  }
  begin(s);
}

export function playCard(s: State, seat: Seat, card: unknown) {
  if (s.phase !== 'play') refuse("It isn't time to play a card");
  if (toPlay(s) !== seat) refuse("It's not your turn");
  const hand = s.hands[seat];
  if (!isCard(card) || !hand.includes(card)) refuse("That card isn't in your hand");
  const { cards, why } = choices(hand, s);
  if (!cards.includes(card)) refuse(why);
  s.hands[seat] = without(hand, card);
  s.trick.push({ seat, card });
  if (suitOf(card) === 'H') s.broken = true;
  if (s.trick.length < 4) return;
  s.leader = winnerOf(s.trick);
  s.taken[s.leader] += pointsIn(s.trick);
  s.done.push(s.trick);
  s.trick = [];
  if (s.done.length < HAND) return;
  const scored = score(s.taken);
  s.history.push(scored);
  s.scores = s.scores.map((v, i) => v + scored.points[i]);
  s.phase = 'scored';
}

export function next(s: State, seat: Seat, random: Random) {
  if (s.phase !== 'scored') refuse('Finish this hand first');
  if (s.ready[seat]) refuse("You're already ready");
  s.ready[seat] = true;
  if (!s.ready.every(Boolean)) return;
  s.hand++;
  fresh(s, random);
}

export function outcome(s: State): Result | null {
  if (s.phase !== 'scored' || Math.max(...s.scores) < s.target) return null;
  const low = Math.min(...s.scores);
  return { winners: SEATS.filter((i) => s.scores[i] === low) };
}

export function see({ hands, passes, ...table }: State, seat: Seat | null): View {
  return {
    ...table,
    cards: seat === null ? [] : hands[seat],
    counts: hands.map((h) => h.length),
    passed: passes.map((p) => !!p),
    gave: seat === null ? null : passes[seat],
    got: seat === null || table.phase === 'pass' ? null : passes[giver(seat, table.hand)],
  };
}
