// Own Trumps for two to four players.
import {
  beatsAttack,
  deal,
  deck,
  fewestWins,
  isCard,
  nextInPlay,
  type PlayingCard,
  RANKS,
  type Random,
  type Result,
  refuse,
  type Seat,
  SUITS,
  type Suit,
  seatsInPlay,
  shedResult,
  without,
} from 'zolvery';

export const PACK = { ranks: RANKS.slice(4) };
/** Moves after which a game is called off. */
export const MOST_MOVES = 300;
/** The pile holds this many cards. Deeper ones leave the game. */
export const DEPTH = 8;
/** Recent plays kept for showing. */
const RECENT = 14;

/** A card on the pile. */
export interface Laid {
  card: PlayingCard;
  by: Seat;
  /** Whether it beat the card beneath. */
  beat: boolean;
}

/** One recent move. `took` counts cards picked up. */
export interface Step {
  n: number;
  seat: Seat;
  card: PlayingCard | null;
  beat: boolean;
  took: number;
  /** The cards shown afterwards. */
  pair: Laid[];
  size: number;
  left: number;
}

interface Table {
  trumps: Suit[];
  turn: Seat;
  /** Whether the next card may be anything. */
  free: boolean;
  out: Seat[];
  moves: number;
  steps: Step[];
  /** Cards everyone saw each seat pick up or receive and hasn't seen played since. */
  known: PlayingCard[][];
  over: PlayingCard[][] | null;
}

export interface State extends Table {
  hands: PlayingCard[][];
  /** Bottom first. */
  pile: Laid[];
  /** Cards that left the game from the bottom of the pile. */
  gone: PlayingCard[];
}

export interface View extends Table {
  cards: PlayingCard[];
  left: number[];
  size: number;
  top: PlayingCard | null;
  /** The top card, after the card it has just beaten. */
  pair: Laid[];
  /** On your turn, the cards you would pick up and the one beneath, bottom first. */
  peek: PlayingCard[];
  gone: PlayingCard[];
}

export type OwnMove = ['play', PlayingCard] | ['take'];

export const beatsWith = (trump: Suit) => (card: PlayingCard, attack: PlayingCard) =>
  beatsAttack(card, attack, { trump });

export function start(seats: number, random: Random): State {
  const cards = deck(PACK, random);
  const { hands } = deal(cards, seats, cards.length / seats);
  const trumps = random.shuffle(SUITS.slice()).slice(0, seats);
  const known = hands.map((): PlayingCard[] => []);
  // Each player starts with the six of their own suit.
  trumps.forEach((suit, owner) => {
    const low = `6${suit}` as PlayingCard;
    const from = hands.findIndex((h) => h.includes(low));
    hands[from] = without(hands[from], low);
    hands[owner].push(low);
    known[owner].push(low);
  });
  return {
    trumps,
    turn: random.int(0, seats - 1),
    free: true,
    out: [],
    moves: 0,
    steps: [],
    known,
    over: null,
    hands,
    pile: [],
    gone: [],
  };
}

/** How many cards a player with `trump` picks up from a pile topped by `top`. */
export function cost(top: PlayingCard, size: number, trump: Suit): number {
  if (top[1] !== trump) return Math.min(3, size);
  return top[0] === 'A' ? size : Math.min(5, size);
}

/** The cards `hand` may play on `top`. */
export function options(
  hand: readonly PlayingCard[],
  top: PlayingCard | null,
  free: boolean,
  trump: Suit,
): PlayingCard[] {
  if (free || !top) return hand.slice();
  const can = beatsWith(trump);
  return hand.filter((c) => can(c, top));
}

export const topOf = (s: State): PlayingCard | null =>
  s.pile.length ? s.pile[s.pile.length - 1].card : null;

export function legal(s: State): OwnMove[] {
  const list: OwnMove[] = options(s.hands[s.turn], topOf(s), s.free, s.trumps[s.turn]).map((c) => [
    'play',
    c,
  ]);
  if (!s.free && s.pile.length) list.push(['take']);
  return list;
}

/** The top card, after the card beneath when it has just beaten that one. */
export function pairOf(pile: readonly Laid[], fresh: boolean): Laid[] {
  const top = pile[pile.length - 1];
  if (!top) return [];
  return fresh && top.beat && pile.length > 1 ? pile.slice(-2) : [top];
}

function note(s: State, seat: Seat, card: PlayingCard | null, beat: boolean, took: number) {
  s.steps.push({
    n: s.moves,
    seat,
    card,
    beat,
    took,
    pair: pairOf(s.pile, beat),
    size: s.pile.length,
    left: s.hands[seat].length,
  });
  if (s.steps.length > RECENT) s.steps.shift();
}

function lay(s: State, l: Laid) {
  s.pile.push(l);
  if (s.pile.length > DEPTH) s.gone.push(s.pile.shift()!.card);
}

function onward(s: State, free: boolean) {
  const n = s.hands.length;
  s.free = free || !s.pile.length;
  const rest = seatsInPlay(n, s.out);
  if (rest.length <= 1 || s.moves >= MOST_MOVES) {
    // A lone last card that beats the final lead makes it a draw.
    const last = rest[0];
    if (
      rest.length === 1 &&
      !s.free &&
      s.hands[last].length === 1 &&
      options(s.hands[last], topOf(s), false, s.trumps[last]).length
    ) {
      lay(s, { card: s.hands[last][0], by: last, beat: true });
      s.hands[last] = [];
      s.known[last] = [];
      s.out.push(last);
    }
    s.over = s.hands.map((h) => h.slice());
    return;
  }
  s.turn = nextInPlay(s.turn, n, s.out);
}

/** Applies a move without checking it. `quiet` skips the record, for bots. */
export function apply(s: State, move: OwnMove, quiet = false) {
  const seat = s.turn;
  s.moves++;
  if (move[0] === 'take') {
    const k = cost(topOf(s)!, s.pile.length, s.trumps[seat]);
    for (const l of s.pile.splice(s.pile.length - k, k)) {
      s.hands[seat].push(l.card);
      if (!quiet) s.known[seat].push(l.card);
    }
    if (!quiet) note(s, seat, null, false, k);
    onward(s, false);
    return;
  }
  const card = move[1];
  const beat = !s.free && s.pile.length > 0;
  s.hands[seat] = without(s.hands[seat], card);
  if (!quiet) s.known[seat] = without(s.known[seat], card);
  lay(s, { card, by: seat, beat });
  if (!quiet) note(s, seat, card, beat, 0);
  if (!s.hands[seat].length) {
    s.out.push(seat);
    onward(s, beat);
  } else if (beat && s.moves < MOST_MOVES) s.free = true;
  else onward(s, false);
}

export function playCard(s: State, seat: Seat, card: unknown) {
  if (!isCard(card) || !s.hands[seat].includes(card)) refuse("That card isn't in your hand");
  if (!options([card], topOf(s), s.free, s.trumps[seat]).length)
    refuse('Beat it with a higher card of its suit or one of your trumps');
  apply(s, ['play', card]);
}

export function take(s: State) {
  if (s.free || !s.pile.length) refuse('Play any card');
  apply(s, ['take']);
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

export function see({ hands, pile, ...t }: State, seat: Seat | null): View {
  const top = pile.length ? pile[pile.length - 1].card : null;
  const look =
    seat !== null && seat === t.turn && !t.free && !t.over && top
      ? cost(top, pile.length, t.trumps[seat]) + 1
      : 0;
  return {
    ...t,
    cards: seat === null ? [] : hands[seat],
    left: hands.map((h) => h.length),
    size: pile.length,
    top,
    pair: pairOf(pile, !!t.steps[t.steps.length - 1]?.beat || !!t.over),
    peek: look ? pile.slice(-look).map((l) => l.card) : [],
  };
}
