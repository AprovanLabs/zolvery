// Thulla for three to eight players.
import {
  type Bout,
  deck,
  fewestWins,
  followSuit,
  isCard,
  markOut,
  nextInPlay,
  type Play,
  type PlayingCard,
  type Random,
  type Result,
  refuse,
  type Seat,
  type Suit,
  seatsInPlay,
  shedResult,
  suitOf,
  trickWinner,
  without,
} from 'zolvery';

/** Moves after which a game is called off. */
export const MOST_MOVES = 500;
export const OPENER: PlayingCard = 'AS';

export interface Round {
  plays: Play[];
  /** The seat that played highest. */
  high: Seat;
  /** The seat that picked the cards up. */
  taken: Seat | null;
  /** Whether the highest seat had to draw from the waste to lead again. */
  drew: boolean;
}

interface Table {
  trick: Play[];
  turn: Seat;
  out: Seat[];
  tricks: number;
  moves: number;
  last: Round | null;
  /** Cards everyone saw each seat pick up and hasn't seen played since. */
  known: PlayingCard[][];
  /** Suits each seat has shown it lacks. */
  voids: Suit[][];
  /** Cards everyone saw thrown away. */
  gone: PlayingCard[];
  over: PlayingCard[][] | null;
}

export interface State extends Table {
  hands: PlayingCard[][];
  waste: PlayingCard[];
}

export type View = Table & { cards: PlayingCard[]; left: number[] };

export function start(seats: number, random: Random): State {
  const hands: PlayingCard[][] = Array.from({ length: seats }, () => []);
  deck('standard', random).forEach((c, i) => {
    hands[i % seats].push(c);
  });
  return {
    hands,
    trick: [],
    turn: hands.findIndex((h) => h.includes(OPENER)),
    out: [],
    tricks: 0,
    moves: 0,
    last: null,
    known: hands.map(() => []),
    voids: hands.map(() => []),
    gone: [],
    waste: [],
    over: null,
  };
}

export function options(t: Pick<Table, 'trick' | 'moves'>, hand: readonly PlayingCard[]) {
  return t.moves === 0 ? [OPENER] : followSuit(hand, t.trick);
}

export const boutsOf = (plays: readonly Play[]): Bout[] =>
  plays.map((p) => ({ attack: p.card, by: p.seat }));

function finish(s: State) {
  s.over = s.hands.map((h) => h.slice());
}

/** Applies a play without checking it. */
export function apply(s: State, card: PlayingCard, random: Random) {
  const seat = s.turn;
  const n = s.hands.length;
  s.moves++;
  s.hands[seat] = without(s.hands[seat], card);
  if (s.known[seat].length) s.known[seat] = without(s.known[seat], card);
  if (s.gone.length) s.gone = without(s.gone, card);
  const led = s.trick.length ? suitOf(s.trick[0].card) : suitOf(card);
  const off = suitOf(card) !== led;
  if (off && !s.voids[seat].includes(led)) s.voids[seat].push(led);
  s.trick.push({ seat, card });

  const alive = n - s.out.length;
  const hit = off && s.tricks > 0;
  if (!hit && s.trick.length < alive) {
    s.turn = nextInPlay(seat, n, s.out);
    return;
  }

  const plays = s.trick;
  const high = trickWinner(plays)!.seat;
  const cards = plays.map((p) => p.card);
  s.trick = [];
  s.tricks++;
  s.turn = high;
  const round: Round = { plays, high, taken: hit ? high : null, drew: false };
  s.last = round;

  if (hit) {
    for (const c of cards) {
      s.hands[high].push(c);
      s.known[high].push(c);
    }
    s.voids[high] = s.voids[high].filter((v) => !cards.some((c) => c[1] === v));
  }
  const others = seatsInPlay(n, s.out).filter((x) => x !== high && s.hands[x].length);
  if (!hit && !s.hands[high].length && others.length) {
    // Whoever holds the lead with no cards draws one from the waste.
    const from = s.waste.length ? s.waste : cards;
    const drawn = from.splice(random.int(0, from.length - 1), 1)[0];
    if (from === s.waste)
      s.voids[high] = s.voids[high].filter((v) => !s.gone.some((c) => c[1] === v));
    s.hands[high].push(drawn);
    round.drew = true;
  }
  if (!hit)
    for (const c of cards) {
      s.waste.push(c);
      s.gone.push(c);
    }

  if (!others.length) {
    // The last seats went out together. The one left with the lead loses.
    markOut(
      s.out,
      s.hands.map((h, i) => (i === high ? 1 : h.length)),
      high,
    );
    finish(s);
    return;
  }
  markOut(
    s.out,
    s.hands.map((h) => h.length),
    high,
  );
  if (n - s.out.length <= 1 || s.moves >= MOST_MOVES) finish(s);
}

export function playCard(s: State, seat: Seat, card: unknown, random: Random) {
  if (!isCard(card) || !s.hands[seat].includes(card)) refuse("That card isn't in your hand");
  if (!options(s, s.hands[seat]).includes(card))
    refuse(s.moves === 0 ? 'Lead the ace of spades' : 'Follow suit if you can');
  apply(s, card, random);
}

export function outcome(s: State): Result | null {
  if (!s.over) return null;
  return (
    shedResult(s.out, s.hands.length) ??
    fewestWins(
      s.hands.map((h) => h.length),
      s.out,
    )
  );
}

export const see = ({ hands, waste: _, ...t }: State, seat: Seat | null): View => ({
  ...t,
  cards: seat === null ? [] : hands[seat],
  left: hands.map((h) => h.length),
});
