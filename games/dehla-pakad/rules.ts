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
  suitOf,
  type TrickRules,
  teamOf,
  teamWins,
  trickWinner,
  without,
} from 'zolvery';

export const SEATS = [0, 1, 2, 3];
export const KOT = 2;
export { teamOf };
export const partnerOf = (seat: Seat) => (seat + 2) % 4;
export const isTen = (c: PlayingCard) => c[0] === 'T';
export const rulesFor = (trump: Suit | null): TrickRules => ({ trump });
export const legal = (cards: readonly PlayingCard[], trick: readonly Play[]) =>
  followSuit(cards, trick);

/** Tens a team needs to win the hand. The dealer's opponents win a split. */
export const needed = (team: number, dealer: Seat) => (team === teamOf(dealer) ? 3 : 2);

/** The team that wins a finished hand. */
export const handWinner = (tens: readonly number[], dealer: Seat) =>
  tens[0] >= needed(0, dealer) ? 0 : 1;

export interface Scored {
  tens: number[];
  winner: number;
  kot: boolean;
  split: boolean;
  points: number;
}

export interface Last {
  plays: Play[];
  winner: Seat;
  /** Tricks taken from the pot with this one, or 0 when it joined the pot. */
  took: number;
  /** Tens in the pot before this trick. */
  before: PlayingCard[];
  /** Who held the streak before this trick. */
  streak: Seat | null;
}

interface Table {
  length: number;
  hand: number;
  phase: 'play' | 'scored' | 'over';
  dealer: Seat;
  turn: Seat;
  scores: number[];
  trump: Suit | null;
  /** Who set trump, or null when it was drawn by chance. */
  maker: Seat | null;
  /** Tricks played before the other eight cards were dealt, or 0 until then. */
  dealt: number;
  trick: Play[];
  history: Play[];
  /** Tricks waiting in the middle and the tens among them. */
  pot: number;
  potTens: PlayingCard[];
  /** The seat that takes the pot by winning the next trick. */
  streak: Seat | null;
  /** Tens each team has caught. */
  tens: PlayingCard[][];
  lastTrick: Last | null;
  scored: Scored | null;
  ready: boolean[];
}

export interface State extends Table {
  hands: PlayingCard[][];
  stock: PlayingCard[];
}
export interface View extends Table {
  cards: PlayingCard[];
}

function dealHand(s: State, random: Random) {
  const { hands, rest } = deal(deck('standard', random), 4, 5);
  s.hands = hands;
  s.stock = rest;
  s.phase = 'play';
  s.turn = (s.dealer + 1) % 4;
  s.trump = null;
  s.maker = null;
  s.dealt = 0;
  s.trick = [];
  s.history = [];
  s.pot = 0;
  s.potTens = [];
  s.streak = null;
  s.tens = [[], []];
  s.lastTrick = null;
  s.scored = null;
  s.ready = [false, false, false, false];
}

export function start(length: number, random: Random): State {
  // The first seat leads, so the seat before it deals.
  const s = { length, hand: 1, dealer: 3, scores: [0, 0] } as State;
  dealHand(s, random);
  return s;
}

export const acting = (s: State): Seat[] =>
  s.phase === 'scored' ? SEATS.filter((i) => !s.ready[i]) : [s.turn];

export function playCard(s: State, seat: Seat, card: unknown, random: Random) {
  if (s.phase !== 'play') refuse('This hand is over');
  const hand = s.hands[seat];
  if (!isCard(card) || !hand.includes(card)) refuse("That card isn't in your hand");
  if (!legal(hand, s.trick).includes(card)) refuse('Follow suit');
  s.hands[seat] = without(hand, card);
  if (!s.trump && s.trick.length && card[1] !== s.trick[0].card[1]) {
    s.trump = suitOf(card);
    s.maker = seat;
  }
  const p = { seat, card };
  s.trick.push(p);
  s.history.push(p);
  if (s.trick.length < 4) {
    s.turn = (seat + 1) % 4;
    return;
  }
  const winner = trickWinner(s.trick, rulesFor(s.trump))!.seat;
  const before = s.potTens;
  const streak = s.streak;
  s.pot++;
  s.potTens = before.concat(s.trick.map((t) => t.card).filter(isTen));
  const last = s.history.length === 52;
  let took = 0;
  if (streak === winner || last) {
    took = s.pot;
    const t = teamOf(winner);
    s.tens[t] = s.tens[t].concat(s.potTens);
    s.pot = 0;
    s.potTens = [];
    s.streak = null;
  } else s.streak = winner;
  s.lastTrick = { plays: s.trick, winner, took, before, streak };
  s.trick = [];
  s.turn = winner;

  if (!s.dealt && (s.trump || !s.hands[0].length)) {
    if (!s.trump) s.trump = suitOf(random.pick(s.history).card);
    const more = deal(s.stock, 4, 8).hands;
    s.hands = s.hands.map((h, i) => h.concat(more[i]));
    s.stock = [];
    s.dealt = s.history.length / 4;
  }

  const tens = s.tens.map((l) => l.length);
  if (!last) return;
  const won = handWinner(tens, s.dealer);
  const kot = tens[won] === 4;
  const points = kot ? KOT : 1;
  s.scored = { tens, winner: won, kot, split: tens[won] === 2, points };
  s.scores[won] += points;
  s.phase = s.hand >= s.length ? 'over' : 'scored';
}

export function next(s: State, seat: Seat, random: Random) {
  if (s.phase !== 'scored') refuse('Finish this hand first');
  if (s.ready[seat]) refuse("You're already ready");
  s.ready[seat] = true;
  if (!s.ready.every(Boolean)) return;
  s.hand++;
  // The winners deal, so the losers lead and win a split.
  const won = s.scored!.winner;
  s.dealer = won === teamOf(s.dealer) ? partnerOf(s.dealer) : (s.dealer + 1) % 4;
  dealHand(s, random);
}

export function outcome(s: State): Result | null {
  if (s.phase !== 'over') return null;
  const [a, b] = s.scores;
  if (a === b) return { winners: [], label: `Tied at ${a}` };
  const t = a > b ? 0 : 1;
  return teamWins(t, 4, `Winning team, ${s.scores[t]} to ${s.scores[1 - t]}`);
}

export const see = ({ hands, stock: _, ...t }: State, seat: Seat | null): View => ({
  ...t,
  cards: seat === null ? [] : hands[seat],
});
