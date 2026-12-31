import {
  deal,
  deck,
  euchreRules,
  followSuit,
  isCard,
  type Play,
  type PlayingCard,
  type Random,
  type Result,
  refuse,
  type Seat,
  SUITS,
  type Suit,
  suitOf,
  type TrickRules,
  trickWinner,
  without,
} from 'zolvery';

export const SEATS = [0, 1, 2, 3];
export const PACK = deck('euchre');
export const RULES = Object.fromEntries(SUITS.map((s) => [s, euchreRules(s)])) as Record<
  Suit,
  Required<TrickRules>
>;

export const teamOf = (seat: Seat) => seat % 2;
export const partnerOf = (seat: Seat) => (seat + 2) % 4;

export interface Scored {
  maker: Seat;
  trump: Suit;
  alone: boolean;
  /** Tricks the makers took. */
  took: number;
  change: number[];
}

interface Table {
  target: number;
  hand: number;
  phase: 'order' | 'name' | 'discard' | 'play' | 'scored' | 'over';
  dealer: Seat;
  turn: Seat;
  scores: number[];
  /** The card turned up from the kitty. */
  up: PlayingCard;
  /** Whether the dealer picked it up. */
  picked: boolean;
  passed: boolean[];
  trump: Suit | null;
  maker: Seat | null;
  alone: boolean;
  tricks: number[];
  trick: Play[];
  history: Play[];
  lastTrick: { plays: Play[]; winner: Seat } | null;
  scored: Scored | null;
  ready: boolean[];
}

export interface State extends Table {
  hands: PlayingCard[][];
}
export interface View extends Table {
  cards: PlayingCard[];
}

function dealHand(s: State, random: Random) {
  const { hands, rest } = deal(deck('euchre', random), 4, 5);
  s.hands = hands;
  s.up = rest[0];
  s.picked = false;
  s.phase = 'order';
  s.turn = (s.dealer + 1) % 4;
  s.passed = [false, false, false, false];
  s.trump = null;
  s.maker = null;
  s.alone = false;
  s.tricks = [0, 0, 0, 0];
  s.trick = [];
  s.history = [];
  s.lastTrick = null;
  s.scored = null;
  s.ready = [false, false, false, false];
}

export function start(target: number, random: Random): State {
  const s = { target, hand: 1, dealer: 3, scores: [0, 0] } as State;
  dealHand(s, random);
  return s;
}

export const acting = (s: State): Seat[] =>
  s.phase === 'scored' ? SEATS.filter((i) => !s.ready[i]) : [s.turn];

/** The seat sitting out while its partner plays alone. */
export const sittingOut = (t: Pick<Table, 'alone' | 'maker'>) =>
  t.alone && t.maker !== null ? partnerOf(t.maker) : null;

const after = (t: Table, seat: Seat) => {
  const n = (seat + 1) % 4;
  return n === sittingOut(t) ? (n + 1) % 4 : n;
};

export const mustName = (t: Pick<Table, 'phase' | 'turn' | 'dealer'>) =>
  t.phase === 'name' && t.turn === t.dealer;

function lead(s: State) {
  s.phase = 'play';
  s.turn = after(s, s.dealer);
}

export function pass(s: State, seat: Seat) {
  if (s.phase !== 'order' && s.phase !== 'name') refuse('Trump is already chosen');
  if (mustName(s)) refuse('The dealer must name trump');
  s.passed[seat] = true;
  s.turn = (seat + 1) % 4;
  if (seat === s.dealer) {
    s.phase = 'name';
    s.passed = [false, false, false, false];
  }
}

/** Chooses trump: the turned-up suit in the first round, any other in the second. */
export function make(s: State, seat: Seat, args: unknown) {
  if (s.phase !== 'order' && s.phase !== 'name') refuse('Trump is already chosen');
  if (!Array.isArray(args) || args.length !== 2) refuse('Choose a suit');
  const [suit, alone] = args;
  if (!SUITS.includes(suit) || typeof alone !== 'boolean') refuse('Choose one of the four suits');
  const first = s.phase === 'order';
  if (first && suit !== suitOf(s.up)) refuse('Pass first to name another suit');
  if (!first && suit === suitOf(s.up)) refuse('That suit was turned down');
  s.trump = suit;
  s.maker = seat;
  s.alone = alone;
  if (first && sittingOut(s) !== s.dealer) {
    s.hands[s.dealer].push(s.up);
    s.picked = true;
    s.phase = 'discard';
    s.turn = s.dealer;
  } else lead(s);
}

export function discard(s: State, seat: Seat, card: unknown) {
  if (s.phase !== 'discard') refuse('There is nothing to discard');
  if (!isCard(card) || !s.hands[seat].includes(card)) refuse("That card isn't in your hand");
  s.hands[seat] = without(s.hands[seat], card);
  lead(s);
}

export const legal = (cards: readonly PlayingCard[], trick: readonly Play[], trump: Suit) =>
  followSuit(cards, trick, RULES[trump]);

export const trumpsIn = (cards: readonly PlayingCard[], trump: Suit) =>
  cards.filter((c) => RULES[trump].suit(c) === trump).length;

export function changes(maker: Seat, took: number, alone: boolean): number[] {
  const out = [0, 0];
  const t = teamOf(maker);
  if (took < 3) out[1 - t] = 2;
  else out[t] = took < 5 ? 1 : alone ? 4 : 2;
  return out;
}

export function playCard(s: State, seat: Seat, card: unknown) {
  if (s.phase !== 'play') refuse('Wait until trump is chosen');
  const hand = s.hands[seat];
  const trump = s.trump!;
  if (!isCard(card) || !hand.includes(card)) refuse("That card isn't in your hand");
  if (!legal(hand, s.trick, trump).includes(card)) refuse('Follow suit');
  s.hands[seat] = without(hand, card);
  const p = { seat, card };
  s.trick.push(p);
  s.history.push(p);
  const size = s.alone ? 3 : 4;
  if (s.trick.length < size) {
    s.turn = after(s, seat);
    return;
  }
  const winner = trickWinner(s.trick, RULES[trump])!.seat;
  s.tricks[winner]++;
  s.lastTrick = { plays: s.trick, winner };
  s.trick = [];
  s.turn = winner;
  if (s.history.length < size * 5) return;
  const maker = s.maker!;
  const took = s.tricks[maker] + s.tricks[partnerOf(maker)];
  const change = changes(maker, took, s.alone);
  s.scored = { maker, trump, alone: s.alone, took, change };
  s.scores = s.scores.map((v, t) => v + change[t]);
  s.phase = Math.max(...s.scores) >= s.target ? 'over' : 'scored';
}

export function next(s: State, seat: Seat, random: Random) {
  if (s.phase !== 'scored') refuse('Finish this hand first');
  if (s.ready[seat]) refuse("You're already ready");
  s.ready[seat] = true;
  if (!s.ready.every(Boolean)) return;
  s.hand++;
  s.dealer = (s.dealer + 1) % 4;
  dealHand(s, random);
}

export function outcome(s: State): Result | null {
  if (s.phase !== 'over') return null;
  const t = s.scores[0] > s.scores[1] ? 0 : 1;
  return {
    winners: [t, t + 2],
    label: `Winning team, ${s.scores[t]} to ${s.scores[1 - t]}`,
  };
}

export const see = ({ hands, ...t }: State, seat: Seat | null): View => ({
  ...t,
  cards: seat === null ? [] : hands[seat],
});
