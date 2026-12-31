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
  type TrickRules,
  trickWinner,
  without,
} from 'zolvery';

export const SEATS = [0, 1, 2, 3];
export const RULES: TrickRules = { trump: 'S' };
export const NIL = 100;
export const BAGS = 10;

export const teamOf = (seat: Seat) => seat % 2;
export const partnerOf = (seat: Seat) => (seat + 2) % 4;

export interface Side {
  bid: number;
  took: number;
  /** Points from the contract, bags, and nil bids. */
  contract: number;
  nil: number;
  bags: number;
  penalty: number;
  total: number;
}

export interface Scored {
  bids: number[];
  tricks: number[];
  sides: Side[];
}

interface Table {
  /** Points to win, or 0 for a single hand. */
  target: number;
  hand: number;
  phase: 'bid' | 'play' | 'scored' | 'over';
  first: Seat;
  turn: Seat;
  scores: number[];
  bags: number[];
  bids: (number | null)[];
  tricks: number[];
  trick: Play[];
  /** Every card played this hand, four to a trick. */
  history: Play[];
  lastTrick: { plays: Play[]; winner: Seat } | null;
  broken: boolean;
  scored: Scored | null;
  ready: boolean[];
}

export interface State extends Table {
  hands: PlayingCard[][];
}
export interface View extends Table {
  cards: PlayingCard[];
}

export const maxHands = (target: number) => (target === 0 ? 1 : target <= 200 ? 6 : 10);

function dealHand(s: State, random: Random) {
  s.hands = deal(deck('standard', random), 4, 13).hands;
  s.phase = 'bid';
  s.turn = s.first;
  s.bids = [null, null, null, null];
  s.tricks = [0, 0, 0, 0];
  s.trick = [];
  s.history = [];
  s.lastTrick = null;
  s.broken = false;
  s.scored = null;
  s.ready = [false, false, false, false];
}

export function start(target: number, random: Random): State {
  const s = { target, hand: 1, first: 0, scores: [0, 0], bags: [0, 0] } as State;
  dealHand(s, random);
  return s;
}

export const acting = (s: State): Seat[] =>
  s.phase === 'scored' ? SEATS.filter((i) => !s.ready[i]) : [s.turn];

export function bid(s: State, seat: Seat, n: unknown) {
  if (s.phase !== 'bid') refuse('Bidding is over');
  if (typeof n !== 'number' || !Number.isInteger(n) || n < 0 || n > 13)
    refuse('Bid nil or 1 to 13 tricks');
  s.bids[seat] = n;
  s.turn = (seat + 1) % 4;
  if (s.turn === s.first) s.phase = 'play';
}

export function legal(cards: readonly PlayingCard[], trick: readonly Play[], broken: boolean) {
  if (trick.length) return followSuit(cards, trick, RULES);
  const other = cards.filter((c) => c[1] !== 'S');
  return broken || !other.length ? cards.slice() : other;
}

/** A side's contract and the tricks that count toward it. */
export function contract(
  bids: readonly (number | null)[],
  tricks: readonly number[],
  team: number,
) {
  let bid = 0;
  let took = 0;
  for (const i of [team, team + 2]) {
    bid += bids[i] ?? 0;
    if (bids[i]) took += tricks[i];
  }
  return { bid, took };
}

export function scoreSide(
  bids: readonly number[],
  tricks: readonly number[],
  team: number,
  before: number,
): Side {
  const { bid: want, took } = contract(bids, tricks, team);
  let nil = 0;
  let bags = 0;
  for (const i of [team, team + 2]) {
    if (bids[i]) continue;
    nil += tricks[i] ? -NIL : NIL;
    bags += tricks[i];
  }
  const made = took >= want;
  if (made) bags += took - want;
  const points = (made ? 10 : -10) * want + bags;
  const penalty = Math.floor((before + bags) / BAGS) * 100;
  return {
    bid: want,
    took,
    contract: points,
    nil,
    bags,
    penalty,
    total: points + nil - penalty,
  };
}

export function playCard(s: State, seat: Seat, card: unknown) {
  if (s.phase !== 'play') refuse('Wait until bidding is over');
  const hand = s.hands[seat];
  if (!isCard(card) || !hand.includes(card)) refuse("That card isn't in your hand");
  if (!legal(hand, s.trick, s.broken).includes(card))
    refuse(s.trick.length ? 'Follow suit' : "Spades aren't broken yet");
  s.hands[seat] = without(hand, card);
  const p = { seat, card };
  s.trick.push(p);
  s.history.push(p);
  if (card[1] === 'S') s.broken = true;
  if (s.trick.length < 4) {
    s.turn = (seat + 1) % 4;
    return;
  }
  const winner = trickWinner(s.trick, RULES)!.seat;
  s.tricks[winner]++;
  s.lastTrick = { plays: s.trick, winner };
  s.trick = [];
  s.turn = winner;
  if (s.history.length < 52) return;

  const bids = s.bids as number[];
  const sides = [0, 1].map((t) => scoreSide(bids, s.tricks, t, s.bags[t]));
  s.scored = { bids, tricks: s.tricks, sides };
  s.scores = s.scores.map((v, t) => v + sides[t].total);
  s.bags = s.bags.map((v, t) => (v + sides[t].bags) % BAGS);
  const [a, b] = s.scores;
  const reached = Math.max(a, b) >= s.target && a !== b;
  s.phase = reached || s.hand >= maxHands(s.target) ? 'over' : 'scored';
}

export function next(s: State, seat: Seat, random: Random) {
  if (s.phase !== 'scored') refuse('Finish this hand first');
  if (s.ready[seat]) refuse("You're already ready");
  s.ready[seat] = true;
  if (!s.ready.every(Boolean)) return;
  s.hand++;
  s.first = (s.first + 1) % 4;
  dealHand(s, random);
}

export const plain = (n: number) => (n < 0 ? `−${-n}` : String(n));

export function outcome(s: State): Result | null {
  if (s.phase !== 'over') return null;
  const [a, b] = s.scores;
  if (a === b) return { winners: [], label: `Tied at ${plain(a)}` };
  const t = a > b ? 0 : 1;
  return {
    winners: [t, t + 2],
    label: `Winning team, ${plain(s.scores[t])} to ${plain(s.scores[1 - t])}`,
  };
}

export const see = ({ hands, ...t }: State, seat: Seat | null): View => ({
  ...t,
  cards: seat === null ? [] : hands[seat],
});
