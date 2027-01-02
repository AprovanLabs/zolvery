// Ninety-Nine: add to a shared total and don't be the one who can't stay under it.
import {
  aceLow,
  countOf,
  type DrawTable,
  type DrawView,
  deck,
  drawTurns,
  type PlayingCard,
  pipValue,
  type Random,
  type Result,
  refuse,
  type Seat,
  sortByRank,
} from 'zolvery';

export const HAND = 3;
export const TOP = 99;
export const ROUNDS = [5, 8, 12];

export interface Note {
  /** The total after the play. */
  total: number;
  /** The direction of play after it. */
  dir: 1 | -1;
}

export interface Round {
  loser: Seat;
  /** Who played the last card. */
  by: Seat;
  total: number;
  hands: PlayingCard[][];
  /** The last few cards played. */
  pile: PlayingCard[];
}

interface Match {
  length: number;
  total: number;
  scores: number[];
  rounds: Round[];
}

export interface State extends DrawTable<PlayingCard, Note>, Match {}
export interface View extends DrawView<PlayingCard, Note>, Match {}

/** Cards that can be played at 99. */
export const escapes = (c: PlayingCard) => '49TK'.includes(c[0]);

export const sorted = (cards: readonly PlayingCard[]) =>
  sortByRank(cards, { low: true, power: aceLow });

/** Every total `card` may leave, lowest first. */
export function totals(card: PlayingCard, total: number): number[] {
  const r = card[0];
  if (r === 'K') return [TOP];
  if (r === '4' || r === '9') return [total];
  const steps = r === 'A' ? [1, 11] : r === 'T' ? [-10, 10] : [pipValue(card)];
  return steps.map((d) => total + d).filter((t) => t >= 0 && t <= TOP);
}

export const stuck = (hand: readonly PlayingCard[], total: number) =>
  !hand.some((c) => totals(c, total).length > 0);

export const turns = drawTurns<State>({
  first: 'discard',
  take: 'none',
  auto: true,
  reshuffles: 1,
  onDiscard(s, play) {
    if (play.discarded[0][0] === '4') turns.reverse(s);
    play.note = { total: s.total, dir: s.direction };
  },
});

const fresh = (seats: number, turn: Seat, random: Random) => ({
  ...turns.deal(deck('standard', random), { seats, each: HAND, up: 0, turn }),
  total: 0,
});

export function start(seats: number, length: number, random: Random): State {
  return { ...fresh(seats, 0, random), length, scores: Array(seats).fill(0), rounds: [] };
}

export interface Play {
  card: PlayingCard;
  /** The total it leaves. Needed only when the card offers two. */
  to?: number;
}

export function play(s: State, args: unknown, random: Random) {
  const { card, to } = (args && typeof args === 'object' ? args : {}) as Partial<Play>;
  const by = s.turn;
  if (typeof card !== 'string' || !s.hands[by].includes(card)) refuse('Choose a card in your hand');
  const open = totals(card, s.total);
  if (!open.length) refuse(`That card takes the total over ${TOP}`);
  if (to === undefined && open.length > 1) refuse(`Choose ${open[0]} or ${open[1]}`);
  if (to !== undefined && !open.includes(to)) refuse("That card can't make that total");
  s.total = to ?? open[0];
  turns.discard(s, card, random);
  if (!stuck(s.hands[s.turn], s.total)) return;
  turns.end(s);
  const loser = s.turn;
  s.rounds.push({
    loser,
    by,
    total: s.total,
    hands: s.hands.map((h) => h.slice()),
    pile: s.pile.slice(-3),
  });
  s.scores = s.scores.map((p, i) => (i === loser ? p : p + 1));
  if (s.rounds.length < s.length) Object.assign(s, fresh(s.hands.length, loser, random));
}

export function outcome(s: State): Result | null {
  if (s.rounds.length < s.length) return null;
  const top = Math.max(...s.scores);
  return {
    winners: s.scores.flatMap((p, i) => (p === top ? [i] : [])),
    label: `${countOf(top)} after ${s.length} rounds`,
  };
}

export const see = (s: State, seat: Seat | null): View => turns.see(s, seat);

/** What a card does, in a few characters. */
export function effect(card: PlayingCard, total: number, seats: number): string {
  const open = totals(card, total);
  if (!open.length) return 'Over 99';
  if (card[0] === '4') return seats > 2 ? 'Reverse' : 'Pass';
  if (card[0] === '9') return 'Pass';
  if (card[0] === 'K') return 'To 99';
  return open.map((t) => (t < total ? `−${total - t}` : `+${t - total}`)).join(' / ');
}
