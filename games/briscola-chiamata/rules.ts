import {
  type Auction,
  bidRange,
  deal,
  deck,
  isCard,
  leaders,
  openAuction,
  type Play,
  type PlayingCard,
  passBid,
  plainScore,
  type Random,
  type Rank,
  type Result,
  raiseBid,
  refuse,
  type Seat,
  type Suit,
  suitOf,
  type TrickRules,
  trickWinner,
  without,
} from 'zolvery';

export const SEATS = [0, 1, 2, 3, 4];
export const TRICKS = 8;
export const TOTAL = 120;
export const BIDS = bidRange(61, 101, 10);
/** Ranks from weakest to strongest. */
export const ORDER: readonly Rank[] = ['2', '4', '5', '6', '7', 'J', 'Q', 'K', '3', 'A'];
const WORTH = [0, 0, 0, 0, 0, 2, 3, 4, 10, 11];
export const PACK = deck({ ranks: ORDER });

export const power = (c: PlayingCard) => ORDER.indexOf(c[0] as Rank);
export const points = (c: PlayingCard) => WORTH[power(c)];
export const pointsIn = (trick: readonly Play[]) =>
  trick.reduce((sum, p) => sum + points(p.card), 0);
export const rulesFor = (trump: Suit | null): TrickRules => ({ trump, power });
/** What each opponent wins or loses. The caller stakes twice as much. */
export const stake = (bid: number) => (bid - 51) / 10;

export const cardAt = (rank: number, suit: Suit) => `${ORDER[rank]}${suit}` as PlayingCard;
/** The strongest card of a suit that isn't in `cards`. */
export function topMissing(cards: readonly PlayingCard[], suit: Suit): PlayingCard {
  for (let i = ORDER.length - 1; ; i--) {
    const c = cardAt(i, suit);
    if (!cards.includes(c)) return c;
  }
}

export interface Scored {
  /** Card points the caller and partner took together. */
  took: number;
  made: boolean;
  change: number[];
}

interface Table {
  length: number;
  hand: number;
  phase: 'bid' | 'call' | 'play' | 'scored' | 'over';
  scores: number[];
  /** Card points each seat has taken over the whole game, to break ties. */
  gathered: number[];
  auction: Auction;
  caller: Seat | null;
  bid: number;
  called: PlayingCard | null;
  trump: Suit | null;
  /** True once the called card has been played. */
  revealed: boolean;
  turn: Seat;
  trick: Play[];
  history: Play[];
  /** Card points each seat has taken. */
  taken: number[];
  lastTrick: { plays: Play[]; winner: Seat; points: number } | null;
  scored: Scored | null;
  ready: boolean[];
}

export interface State extends Table {
  hands: PlayingCard[][];
  partner: Seat | null;
}
export interface View extends Table {
  cards: PlayingCard[];
  /** Known only to the partner until the called card is played. */
  partner: Seat | null;
}

function dealHand(s: State, random: Random) {
  s.hands = deal(random.shuffle(PACK), 5, TRICKS).hands;
  s.auction = openAuction(5, BIDS, { first: (s.hand - 1) % 5, forced: true });
  s.phase = 'bid';
  s.turn = s.auction.turn!;
  s.caller = null;
  s.bid = 0;
  s.called = null;
  s.trump = null;
  s.partner = null;
  s.revealed = false;
  s.trick = [];
  s.history = [];
  s.taken = [0, 0, 0, 0, 0];
  s.lastTrick = null;
  s.scored = null;
  s.ready = [false, false, false, false, false];
}

export function start(length: number, random: Random): State {
  const s = { length, hand: 1, scores: [0, 0, 0, 0, 0], gathered: [0, 0, 0, 0, 0] } as State;
  dealHand(s, random);
  return s;
}

export const acting = (s: State): Seat[] =>
  s.phase === 'scored' ? SEATS.filter((i) => !s.ready[i]) : [s.turn];

function settle(s: State) {
  const a = s.auction;
  if (a.turn !== null) {
    s.turn = a.turn;
    return;
  }
  s.caller = a.leader!;
  s.bid = a.high!;
  s.turn = s.caller;
  s.phase = 'call';
}

export function bid(s: State, seat: Seat, n: unknown) {
  if (s.phase !== 'bid') refuse('Bidding is over');
  raiseBid(s.auction, seat, n);
  settle(s);
}

export function pass(s: State, seat: Seat) {
  if (s.phase !== 'bid') refuse('Bidding is over');
  passBid(s.auction, seat);
  settle(s);
}

export function call(s: State, card: unknown) {
  if (s.phase !== 'call') refuse('Win the bid before calling a card');
  if (!isCard(card) || power(card) < 0) refuse("That card isn't in this deck");
  const holder = s.hands.findIndex((h) => h.includes(card));
  if (holder === s.caller) refuse("Call a card you don't hold");
  s.called = card;
  s.trump = suitOf(card);
  s.partner = holder;
  s.phase = 'play';
}

export const allied = (t: { caller: Seat | null; partner: Seat | null }, seat: Seat) =>
  seat === t.caller || seat === t.partner;

export function scoreHand(bid: number, caller: Seat, partner: Seat, taken: number[]): Scored {
  const took = taken[caller] + taken[partner];
  const made = took >= bid;
  const k = stake(bid) * (made ? 1 : -1);
  return {
    took,
    made,
    change: SEATS.map((i) => (i === caller ? 2 * k : i === partner ? k : -k)),
  };
}

export function playCard(s: State, seat: Seat, card: unknown) {
  if (s.phase !== 'play') refuse('Wait until a card is called');
  const hand = s.hands[seat];
  if (!isCard(card) || !hand.includes(card)) refuse("That card isn't in your hand");
  s.hands[seat] = without(hand, card);
  s.trick.push({ seat, card });
  if (card === s.called) s.revealed = true;
  if (s.trick.length < 5) {
    s.turn = (seat + 1) % 5;
    return;
  }
  const winner = trickWinner(s.trick, rulesFor(s.trump))!.seat;
  const won = pointsIn(s.trick);
  s.taken[winner] += won;
  s.history = s.history.concat(s.trick);
  s.lastTrick = { plays: s.trick, winner, points: won };
  s.trick = [];
  s.turn = winner;
  if (s.hands[0].length) return;
  s.scored = scoreHand(s.bid, s.caller!, s.partner!, s.taken);
  s.scores = s.scores.map((v, i) => v + s.scored!.change[i]);
  s.gathered = s.gathered.map((v, i) => v + s.taken[i]);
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
  const top = leaders(s.scores);
  const most = Math.max(...top.map((i) => s.gathered[i]));
  const w = top.filter((i) => s.gathered[i] === most);
  const at = plainScore(s.scores[w[0]]);
  if (w.length > 1) return { winners: w, label: `Tied at ${at}` };
  return {
    winners: w,
    label: top.length > 1 ? `Won at ${at} on card points` : `Won with ${at}`,
  };
}

export const see = ({ hands, partner, ...t }: State, seat: Seat | null): View => ({
  ...t,
  cards: seat === null ? [] : hands[seat],
  partner: t.revealed || (seat !== null && seat === partner) ? partner : null,
});
