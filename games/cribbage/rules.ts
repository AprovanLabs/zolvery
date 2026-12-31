import {
  aceLow,
  deal,
  deck,
  isCard,
  type PlayingCard,
  pipValue,
  type Random,
  type Result,
  refuse,
  type Seat,
  sortByRank,
  without,
} from 'zolvery';
import { type Combo, count, countOf, pegged, sum } from './score';

export const LENGTHS: Record<string, number> = { short: 61, full: 121 };

export const sorted = (cards: readonly PlayingCard[]) =>
  sortByRank(cards, { low: true, power: aceLow });

export interface Peg {
  seat: Seat;
  card: PlayingCard;
  /** The running count after this card. */
  count: number;
  /** Which count of the hand this card belongs to. */
  round: number;
  combos: Combo[];
  /** True when this card closed the count. */
  closed: boolean;
}

export interface Shown {
  seat: Seat;
  crib: boolean;
  cards: PlayingCard[];
  combos: Combo[];
  points: number;
}

export interface Table {
  target: number;
  hand: number;
  dealer: Seat;
  scores: number[];
  /** Where each player's back peg stands. */
  back: number[];
  phase: 'crib' | 'play' | 'show';
  turn: Seat;
  laid: boolean[];
  starter: PlayingCard | null;
  pegs: Peg[];
  /** Hands counted so far, in order. */
  shown: Shown[];
  ready: boolean[];
}

export interface State extends Table {
  hands: PlayingCard[][];
  kept: PlayingCard[][];
  crib: PlayingCard[];
  cut: PlayingCard;
}

export interface View extends Table {
  cards: PlayingCard[];
  /** The two cards this player put in the crib. */
  gave: PlayingCard[];
  /** Cards each player has left to play. */
  left: number[];
}

function fresh(
  target: number,
  hand: number,
  dealer: Seat,
  scores: number[],
  back: number[],
  random: Random,
): State {
  const { hands, rest } = deal(deck('standard', random), 2, 6);
  return {
    target,
    hand,
    dealer,
    scores,
    back,
    phase: 'crib',
    turn: 1 - dealer,
    laid: [false, false],
    starter: null,
    pegs: [],
    shown: [],
    ready: [false, false],
    hands: hands.map(sorted),
    kept: [[], []],
    crib: [],
    cut: rest[0],
  };
}

export const start = (target: number, random: Random) =>
  fresh(target, 0, 1, [0, 0], [0, 0], random);

const winner = (s: Table) => s.scores.findIndex((p) => p >= s.target);

export function acting(s: State): Seat[] {
  if (winner(s) >= 0) return [];
  if (s.phase === 'crib') return [0, 1].filter((i) => !s.laid[i]);
  if (s.phase === 'show') return [0, 1].filter((i) => !s.ready[i]);
  return [s.turn];
}

function peg(s: State, seat: Seat, points: number) {
  if (!points || winner(s) >= 0) return;
  s.back[seat] = s.scores[seat];
  s.scores[seat] = Math.min(s.target, s.scores[seat] + points);
}

export function lay(s: State, seat: Seat, cards: unknown) {
  if (s.phase !== 'crib') refuse('The crib is already full');
  if (s.laid[seat]) refuse('You already chose your cards');
  if (!Array.isArray(cards) || cards.length !== 2 || cards[0] === cards[1])
    refuse('Choose two cards for the crib');
  for (const c of cards)
    if (!isCard(c) || !s.hands[seat].includes(c)) refuse("That card isn't in your hand");
  // The crib holds the non-dealer's cards first.
  s.crib = seat === s.dealer ? [...s.crib, ...cards] : [...cards, ...s.crib];
  s.hands[seat] = s.hands[seat].filter((c) => !cards.includes(c));
  s.kept[seat] = s.hands[seat].slice();
  s.laid[seat] = true;
  if (!s.laid.every(Boolean)) return;
  s.starter = s.cut;
  s.phase = 'play';
  if (s.cut[0] === 'J') peg(s, s.dealer, 2);
}

/** The cards in the open count. */
export function open(pegs: readonly Peg[]): Peg[] {
  const last = pegs[pegs.length - 1];
  return !last || last.closed ? [] : pegs.filter((p) => p.round === last.round);
}

export const playable = (cards: readonly PlayingCard[], total: number) =>
  cards.filter((c) => total + pipValue(c) <= 31);

export function play(s: State, seat: Seat, card: unknown) {
  if (s.phase !== 'play') refuse('Cards are played after the crib is filled');
  if (!isCard(card) || !s.hands[seat].includes(card)) refuse("That card isn't in your hand");
  const seq = open(s.pegs).map((p) => p.card);
  const total = countOf(seq) + pipValue(card);
  if (total > 31) refuse('That would take the count past 31');
  s.hands[seat] = without(s.hands[seat], card);
  seq.push(card);
  const combos = pegged(seq);
  const other = 1 - seat;
  const can = (i: Seat) => playable(s.hands[i], total).length > 0;
  const over = !s.hands[0].length && !s.hands[1].length;
  const closed = total === 31 || (!can(other) && !can(seat));
  if (closed && total < 31)
    combos.push(
      over
        ? { kind: 'last', label: 'Last card', points: 1, cards: [card] }
        : { kind: 'go', label: 'Go', points: 1, cards: [card] },
    );
  const prev = s.pegs[s.pegs.length - 1];
  const round = !prev ? 0 : prev.closed ? prev.round + 1 : prev.round;
  s.pegs.push({ seat, card, count: total, round, combos, closed });
  peg(s, seat, sum(combos));
  if (winner(s) >= 0) return;
  if (over) return show(s);
  const now = closed ? 0 : total;
  s.turn = playable(s.hands[other], now).length ? other : seat;
}

function show(s: State) {
  s.phase = 'show';
  const order: [Seat, PlayingCard[], boolean][] = [
    [1 - s.dealer, s.kept[1 - s.dealer], false],
    [s.dealer, s.kept[s.dealer], false],
    [s.dealer, sorted(s.crib), true],
  ];
  for (const [seat, cards, crib] of order) {
    if (winner(s) >= 0) break;
    const combos = count(cards, s.starter!, crib);
    const points = sum(combos);
    s.shown.push({ seat, crib, cards, combos, points });
    peg(s, seat, points);
  }
}

export function next(s: State, seat: Seat, random: Random): State | void {
  if (s.phase !== 'show') refuse('Finish this hand first');
  if (s.ready[seat]) refuse("You're already ready");
  s.ready[seat] = true;
  if (s.ready.every(Boolean))
    return fresh(s.target, s.hand + 1, 1 - s.dealer, s.scores, s.back, random);
}

export function outcome(s: State): Result | null {
  const w = winner(s);
  if (w < 0) return null;
  const lost = s.scores[1 - w];
  const skunk = lost <= s.target - 31;
  return { winners: [w], label: `${s.target} to ${lost}${skunk ? ', a skunk' : ''}` };
}

export function see({ hands, kept: _, crib, cut: __, ...t }: State, seat: Seat | null): View {
  let gave: PlayingCard[] = [];
  if (seat !== null && t.laid[seat]) gave = seat === t.dealer ? crib.slice(-2) : crib.slice(0, 2);
  return {
    ...t,
    cards: seat === null ? [] : hands[seat],
    gave,
    left: hands.map((h) => h.length),
  };
}
