import {
  awaitingVotes,
  type Ballot,
  bidRange,
  castVote,
  deal,
  deck,
  followSuit,
  isCard,
  leaders,
  type Play,
  type PlayingCard,
  plainScore,
  privateVotes,
  type Random,
  type Result,
  rankValue,
  readBid,
  refuse,
  type Seat,
  SUITS,
  type Suit,
  seatOrder,
  suitOf,
  type TrickRules,
  trickWinner,
  votesBySeat,
  without,
} from 'zolvery';

export const TRICKS = 13;
export const BIDS = bidRange(0, 10);
/** How far the top bidder may move every bid when they add up to 13. */
export const SHIFTS = [-2, -1, 1, 2];
/** Suits from highest to lowest. Three players leave out clubs. */
export const suitsFor = (seats: number): Suit[] =>
  seats === 3 ? ['S', 'H', 'D'] : ['S', 'H', 'D', 'C'];

export type Mode = 'chase' | 'dodge';

/** Jacks, queens, and kings bid nothing, aces bid one. */
export function bidOf(card: PlayingCard): number {
  const r = rankValue(card);
  return r === 14 ? 1 : r > 10 ? 0 : r;
}

/** The card that makes a bid in a suit, the lowest court card for nothing. */
export function bidCard(
  cards: readonly PlayingCard[],
  n: number,
  suit: Suit | null | undefined,
): PlayingCard | null {
  let found: PlayingCard | null = null;
  for (const c of cards)
    if (c[1] === suit && bidOf(c) === n && (!found || rankValue(c) < rankValue(found))) found = c;
  return found;
}

export const bidSuits = (cards: readonly PlayingCard[], n: number, seats: number) =>
  suitsFor(seats).filter((s) => cards.some((c) => c[1] === s && bidOf(c) === n));

/** The seat with the highest bid. The higher suit breaks a tie. */
export function topBidder(cards: readonly PlayingCard[]): Seat {
  const rank = (c: PlayingCard) => bidOf(c) * 10 + SUITS.indexOf(suitOf(c));
  let top = 0;
  for (let i = 1; i < cards.length; i++) if (rank(cards[i]) > rank(cards[top])) top = i;
  return top;
}

export const sum = (list: readonly number[]) => list.reduce((a, b) => a + b, 0);
export const modeOf = (total: number): Mode | null =>
  total > TRICKS ? 'chase' : total < TRICKS ? 'dodge' : null;
export const scoreOf = (mode: Mode, bid: number, took: number) =>
  mode === 'chase' ? took - bid : bid - took;

export const rulesFor = (trump: Suit | null): TrickRules => ({ trump });

export function legal(
  cards: readonly PlayingCard[],
  trick: readonly Play[],
  trump: Suit | null,
  broken: boolean,
): PlayingCard[] {
  if (trick.length) return followSuit(cards, trick);
  if (broken) return cards.slice();
  const other = cards.filter((c) => c[1] !== trump);
  return other.length ? other : cards.slice();
}

export interface Scored {
  bids: number[];
  tricks: number[];
  change: number[];
}

interface Table {
  seats: number;
  /** Hands in the match. */
  length: number;
  hand: number;
  phase: 'bid' | 'shift' | 'play' | 'scored' | 'over';
  scores: number[];
  /** Each seat's bid card once all are shown. */
  shown: PlayingCard[];
  bids: number[];
  shift: number;
  top: Seat;
  trump: Suit | null;
  mode: Mode | null;
  turn: Seat;
  tricks: number[];
  /** Cards of finished tricks, one trick after another. */
  history: Play[];
  lastTrick: { plays: Play[]; winner: Seat } | null;
  broken: boolean;
  scored: Scored | null;
  ready: boolean[];
}

export interface State extends Table {
  hands: PlayingCard[][];
  ballots: Ballot<PlayingCard>[];
  trick: Play[];
}

/** A card in the trick. `card` is null for another player's face-down trump. */
export interface Laid {
  seat: Seat;
  card: PlayingCard | null;
}

export interface View extends Table {
  cards: PlayingCard[];
  /** This player's secret bid. */
  mine: PlayingCard | null;
  bidders: Seat[];
  trick: Laid[];
}

const each = <T>(n: number, v: T) => Array<T>(n).fill(v);

/** A hand of only number cards, or only honors, is dealt again. */
const dull = (hand: PlayingCard[]) =>
  hand.every((c) => rankValue(c) <= 10) || hand.every((c) => rankValue(c) > 10);

function dealHand(s: State, random: Random) {
  const n = s.seats;
  for (let i = 0; i < 5; i++) {
    s.hands = deal(deck({ suits: suitsFor(n) }, random), n, TRICKS).hands;
    if (!s.hands.some(dull)) break;
  }
  s.phase = 'bid';
  s.ballots = [];
  s.shown = [];
  s.bids = [];
  s.shift = 0;
  s.top = 0;
  s.trump = null;
  s.mode = null;
  s.turn = 0;
  s.tricks = each(n, 0);
  s.trick = [];
  s.history = [];
  s.lastTrick = null;
  s.broken = false;
  s.scored = null;
  s.ready = each(n, false);
}

export function start(seats: number, length: number, random: Random): State {
  const s = { seats, length, hand: 1, scores: each(seats, 0) } as State;
  dealHand(s, random);
  return s;
}

export function acting(s: State): Seat[] {
  const all = seatOrder(s.seats);
  if (s.phase === 'bid') return awaitingVotes(s.ballots, all);
  if (s.phase === 'scored') return all.filter((i) => !s.ready[i]);
  return [s.turn];
}

function settle(s: State) {
  s.mode = modeOf(sum(s.bids));
  s.phase = s.mode ? 'play' : 'shift';
  s.turn = s.top;
}

export function bid(s: State, seat: Seat, card: unknown) {
  if (s.phase !== 'bid') refuse('Bidding is over');
  if (!isCard(card) || !s.hands[seat].includes(card)) refuse('Bid with a card from your hand');
  castVote(s.ballots, seat, card);
  if (s.ballots.length < s.seats) return;
  s.shown = votesBySeat(s.ballots, s.seats) as PlayingCard[];
  s.bids = s.shown.map(bidOf);
  s.top = topBidder(s.shown);
  s.trump = suitOf(s.shown[s.top]);
  settle(s);
}

export function shift(s: State, by: unknown) {
  if (s.phase !== 'shift') refuse("The bids don't add up to 13");
  s.shift = readBid(by, SHIFTS, 'Move every bid up or down by 1 or 2');
  s.bids = s.bids.map((b) => b + s.shift);
  settle(s);
}

export function playCard(s: State, seat: Seat, card: unknown) {
  if (s.phase !== 'play') refuse('Wait until bidding is over');
  const hand = s.hands[seat];
  if (!isCard(card) || !hand.includes(card)) refuse("That card isn't in your hand");
  if (!legal(hand, s.trick, s.trump, s.broken).includes(card))
    refuse(s.trick.length ? 'Follow suit' : "Trump can't be led until someone plays one");
  s.hands[seat] = without(hand, card);
  s.trick.push({ seat, card });
  if (card[1] === s.trump) s.broken = true;
  if (s.trick.length < s.seats) {
    s.turn = (seat + 1) % s.seats;
    return;
  }
  const winner = trickWinner(s.trick, rulesFor(s.trump))!.seat;
  s.tricks[winner]++;
  s.history = s.history.concat(s.trick);
  s.lastTrick = { plays: s.trick, winner };
  s.trick = [];
  s.turn = winner;
  if (s.hands[0].length) return;

  const change = s.bids.map((b, i) => scoreOf(s.mode!, b, s.tricks[i]));
  s.scored = { bids: s.bids, tricks: s.tricks, change };
  s.scores = s.scores.map((v, i) => v + change[i]);
  s.phase = s.hand >= s.length ? 'over' : 'scored';
}

export function next(s: State, seat: Seat, random: Random) {
  if (s.phase !== 'scored') refuse('Finish this hand first');
  if (s.ready[seat]) refuse("You're already ready");
  s.ready[seat] = true;
  if (!s.ready.every(Boolean)) return;
  s.hand++;
  dealHand(s, random);
}

export function outcome(s: State): Result | null {
  if (s.phase !== 'over') return null;
  const w = leaders(s.scores);
  const top = plainScore(s.scores[w[0]]);
  if (w.length === s.seats) return { winners: [], label: `Tied at ${top}` };
  return { winners: w, label: `${w.length > 1 ? 'Tied at' : 'Won with'} ${top}` };
}

/** The trick as plays, with a stand-in trump for each face-down card. */
export const laid = (v: View): Play[] =>
  v.trick.map((p) => ({ seat: p.seat, card: p.card ?? (`2${v.trump}` as PlayingCard) }));

export function see({ hands, ballots, trick, ...t }: State, seat: Seat | null): View {
  return {
    ...t,
    cards: seat === null ? [] : hands[seat],
    mine: privateVotes(ballots, seat)[0]?.vote ?? null,
    bidders: ballots.map((b) => b.seat),
    trick: trick.map((p) => ({
      seat: p.seat,
      card: p.card[1] === t.trump && p.seat !== seat ? null : p.card,
    })),
  };
}
