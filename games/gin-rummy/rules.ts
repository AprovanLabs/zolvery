import {
  deal,
  deck,
  isCard,
  type PlayingCard,
  type Random,
  type Result,
  refuse,
  type Seat,
  without,
} from 'zolvery';
import { arrange, cardOf, defend, idOf, type Layout } from './melds';

export const LENGTHS: Record<string, number> = { one: 0, fifty: 50, hundred: 100 };
export const KNOCK = 10;
export const BONUS = 25;
const MOST_HANDS = 15;

export interface Shown {
  melds: PlayingCard[][];
  dead: PlayingCard[];
  points: number;
}

export interface Scored {
  kind: 'knock' | 'gin' | 'undercut' | 'draw';
  knocker: Seat | null;
  winner: Seat | null;
  points: number;
  /** Both hands as laid out. The knocker's melds hold the cards laid off. */
  hands: Shown[];
  laid: PlayingCard[];
}

/** What everyone saw one player do. */
export interface Turn {
  seat: Seat;
  /** The card taken from the discard pile, or null for the stock. */
  took: PlayingCard | null;
  /** Null while the player is still choosing, or when they passed. */
  card: PlayingCard | null;
  passed?: boolean;
}

export interface Table {
  target: number;
  hand: number;
  dealer: Seat;
  scores: number[];
  turn: Seat;
  /** `offer` is the opening choice over the first upcard. */
  phase: 'offer' | 'draw' | 'discard';
  /** True when the mover must draw from the stock. */
  forced: boolean;
  pile: PlayingCard[];
  turns: Turn[];
  scored: Scored | null;
  ready: boolean[];
}

export interface State extends Table {
  hands: PlayingCard[][];
  stock: PlayingCard[];
  drew: PlayingCard | null;
}

export interface View extends Table {
  cards: PlayingCard[];
  stock: number;
  /** The card this player just drew. */
  drew: PlayingCard | null;
}

function fresh(
  target: number,
  hand: number,
  dealer: Seat,
  scores: number[],
  random: Random,
): State {
  const { hands, rest } = deal(deck('standard', random), 2, 10);
  return {
    target,
    hand,
    dealer,
    scores,
    turn: 1 - dealer,
    phase: 'offer',
    forced: false,
    pile: [rest[0]],
    turns: [],
    scored: null,
    ready: [false, false],
    hands,
    stock: rest.slice(1),
    drew: null,
  };
}

export const start = (target: number, random: Random) => fresh(target, 0, 1, [0, 0], random);

export const acting = (s: State): Seat[] =>
  s.scored ? [0, 1].filter((i) => !s.ready[i]) : [s.turn];

const latest = (s: Table) => s.turns[s.turns.length - 1];

/** The card the mover may not throw back. */
export const kept = (s: Table) => (s.phase === 'discard' ? latest(s).took : null);

export function pass(s: State, seat: Seat) {
  if (s.scored || s.phase !== 'offer') refuse('You can only pass on the first card');
  s.turns.push({ seat, took: null, card: null, passed: true });
  s.turn = 1 - seat;
  if (seat === s.dealer) {
    s.phase = 'draw';
    s.forced = true;
  }
}

export function take(s: State, seat: Seat, from: unknown) {
  if (s.scored) refuse('This hand is over');
  if (s.phase === 'discard') refuse('Discard a card first');
  if (from !== 'stock' && from !== 'pile') refuse('Draw from the stock or the discard pile');
  if (from === 'stock') {
    if (s.phase === 'offer') refuse('Take the face-up card or pass');
    s.drew = s.stock.pop()!;
    s.turns.push({ seat, took: null, card: null });
  } else {
    if (s.forced) refuse('Both players passed, so draw from the stock');
    s.drew = s.pile.pop()!;
    s.turns.push({ seat, took: s.drew, card: null });
  }
  s.hands[seat].push(s.drew);
  s.forced = false;
  s.phase = 'discard';
}

const show = (l: Layout): Shown => ({
  melds: l.melds.map((m) => m.map(cardOf)),
  dead: l.dead.map(cardOf),
  points: l.points,
});

export const layout = (cards: readonly PlayingCard[]) => show(arrange(cards.map(idOf)));

export function settle(hands: PlayingCard[][], knocker: Seat): Scored {
  const other = 1 - knocker;
  const mine = arrange(hands[knocker].map(idOf));
  const out: Shown[] = [];
  if (mine.points === 0) {
    const theirs = arrange(hands[other].map(idOf));
    out[knocker] = show(mine);
    out[other] = show(theirs);
    return {
      kind: 'gin',
      knocker,
      winner: knocker,
      points: theirs.points + BONUS,
      hands: out,
      laid: [],
    };
  }
  const d = defend(hands[other].map(idOf), mine.melds);
  out[knocker] = show({ ...mine, melds: d.grown });
  out[other] = show(d.layout);
  const diff = d.layout.points - mine.points;
  const laid = d.laid.map(cardOf);
  return diff > 0
    ? { kind: 'knock', knocker, winner: knocker, points: diff, hands: out, laid }
    : { kind: 'undercut', knocker, winner: other, points: BONUS - diff, hands: out, laid };
}

function throwAway(s: State, seat: Seat, card: unknown) {
  if (s.scored) refuse('This hand is over');
  if (s.phase !== 'discard') refuse('Draw a card first');
  if (!isCard(card) || !s.hands[seat].includes(card)) refuse("That card isn't in your hand");
  if (card === kept(s)) refuse("You can't discard the card you just took");
  return card;
}

function drop(s: State, seat: Seat, card: PlayingCard) {
  s.hands[seat] = without(s.hands[seat], card);
  s.pile.push(card);
  latest(s).card = card;
  s.drew = null;
  s.phase = 'draw';
}

export function discard(s: State, seat: Seat, card: unknown) {
  drop(s, seat, throwAway(s, seat, card));
  s.turn = 1 - seat;
  if (s.stock.length <= 2)
    s.scored = {
      kind: 'draw',
      knocker: null,
      winner: null,
      points: 0,
      hands: s.hands.map(layout),
      laid: [],
    };
}

export function knock(s: State, seat: Seat, card: unknown) {
  const c = throwAway(s, seat, card);
  const left = without(s.hands[seat], c);
  if (layout(left).points > KNOCK) refuse(`You need ${KNOCK} or less in deadwood to knock`);
  drop(s, seat, c);
  s.scored = settle(s.hands, seat);
  s.scores[s.scored.winner!] += s.scored.points;
}

export function next(s: State, seat: Seat, random: Random): State | void {
  if (!s.scored) refuse('Finish this hand first');
  if (s.ready[seat]) refuse("You're already ready");
  s.ready[seat] = true;
  if (s.ready.every(Boolean)) return fresh(s.target, s.hand + 1, 1 - s.dealer, s.scores, random);
}

export function outcome(s: State): Result | null {
  if (!s.scored) return null;
  const [a, b] = s.scores;
  if (s.target && a < s.target && b < s.target && s.hand + 1 < MOST_HANDS) return null;
  if (a === b) return { winners: [], label: 'The stock ran out' };
  const label = `${Math.max(a, b)} to ${Math.min(a, b)}`;
  return { winners: [a > b ? 0 : 1], label };
}

export function see({ hands, stock, drew, ...t }: State, seat: Seat | null): View {
  return {
    ...t,
    cards: seat === null ? [] : hands[seat],
    stock: stock.length,
    drew: seat === t.turn ? drew : null,
  };
}
