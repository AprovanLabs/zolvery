// Durak for two to six players.
import {
  type Bout,
  beatsAttack,
  boutCards,
  deal,
  deck,
  fewestWins,
  isCard,
  isOpenBout,
  markOut,
  nextInPlay,
  type PlayingCard,
  RANKS,
  type Random,
  type Result,
  rankValue,
  refuse,
  type Seat,
  type Suit,
  seatsInPlay,
  shedResult,
  stillInPlay,
  suitOf,
  without,
} from 'zolvery';

export const HAND = 6;
export const PACK = { ranks: RANKS.slice(4) };
/** Moves after which a game is called off. */
export const MOST_MOVES = 400;

export interface Round {
  bouts: Bout[];
  defender: Seat;
  /** The defender when they picked the cards up, else null. */
  taken: Seat | null;
}

interface Table {
  transfer: boolean;
  /** The card that set trumps. */
  under: PlayingCard;
  trump: Suit;
  /** Who opened the round. */
  leader: Seat;
  attacker: Seat;
  defender: Seat;
  turn: Seat;
  bouts: Bout[];
  /** Most attacks this round. */
  limit: number;
  /** Whether the defender has given up. */
  taking: boolean;
  passed: Seat[];
  out: Seat[];
  /** Cards thrown away. */
  gone: PlayingCard[];
  /** Cards everyone saw each seat pick up and hasn't seen played since. */
  known: PlayingCard[][];
  rounds: number;
  moves: number;
  last: Round | null;
  over: PlayingCard[][] | null;
}

export interface State extends Table {
  hands: PlayingCard[][];
  /** Top first. The trump card is last. */
  stock: PlayingCard[];
}

export interface View extends Table {
  cards: PlayingCard[];
  left: number[];
  stock: number;
}

export type DurakMove =
  | ['attack', PlayingCard]
  | ['defend', [PlayingCard, number]]
  | ['pass-on', PlayingCard]
  | ['take']
  | ['done'];

export const beatsWith = (trump: Suit) => (card: PlayingCard, attack: PlayingCard) =>
  beatsAttack(card, attack, { trump });

export function start(seats: number, transfer: boolean, random: Random): State {
  const { hands, rest } = deal(deck(PACK, random), seats, HAND);
  const under = rest.length ? rest[rest.length - 1] : hands[seats - 1][HAND - 1];
  const trump = suitOf(under);
  let leader = 0;
  let low = 99;
  hands.forEach((h, i) => {
    for (const c of h)
      if (c[1] === trump && rankValue(c) < low) {
        low = rankValue(c);
        leader = i;
      }
  });
  const known = hands.map((): PlayingCard[] => []);
  if (!rest.length) known[seats - 1].push(under);
  return {
    transfer,
    under,
    trump,
    leader,
    attacker: leader,
    defender: (leader + 1) % seats,
    turn: leader,
    bouts: [],
    limit: HAND,
    taking: false,
    passed: [],
    out: [],
    gone: [],
    known,
    rounds: 0,
    moves: 0,
    last: null,
    over: null,
    hands,
    stock: rest,
  };
}

/** Cards `hand` may add to the attack. */
export function attacks(t: Table, hand: readonly PlayingCard[]): PlayingCard[] {
  if (!t.bouts.length) return hand.slice();
  if (t.bouts.length >= t.limit) return [];
  const ranks = boutCards(t.bouts).map((c) => c[0]);
  return hand.filter((c) => ranks.includes(c[0]));
}

/** Seats that may join the attack, in order. At big tables only the neighbors do. */
export function attackers(t: Table, seats: number): Seat[] {
  const all = seatsInPlay(seats, t.out, t.attacker).filter((s) => s !== t.defender);
  if (seats <= 4 || all.length <= 2) return all;
  const after = nextInPlay(t.defender, seats, t.out);
  return [t.attacker, after === t.attacker ? nextInPlay(after, seats, t.out) : after];
}

/** Whether the defender may pass the attack on with `card`. */
export function canPassOn(t: Table, left: readonly number[], card: PlayingCard): boolean {
  if (!t.transfer || !t.bouts.length || t.taking || t.bouts.length >= HAND) return false;
  if (!t.bouts.every(isOpenBout) || t.bouts[0].attack![0] !== card[0]) return false;
  const next = nextInPlay(t.defender, left.length, t.out);
  return left[next] > t.bouts.length;
}

export const defending = (t: Table) => !t.taking && t.bouts.some(isOpenBout);

/** Every move open to the seat whose turn it is. */
export function legal(
  t: Table,
  hand: readonly PlayingCard[],
  left: readonly number[],
): DurakMove[] {
  if (!defending(t)) {
    const list: DurakMove[] = attacks(t, hand).map((c) => ['attack', c]);
    if (t.bouts.length) list.push(['done']);
    return list;
  }
  const can = beatsWith(t.trump);
  const list: DurakMove[] = [];
  for (const c of hand) {
    if (canPassOn(t, left, c)) list.push(['pass-on', c]);
    t.bouts.forEach((b, i) => {
      if (isOpenBout(b) && can(c, b.attack!)) list.push(['defend', [c, i]]);
    });
  }
  list.push(['take']);
  return list;
}

function spend(s: State, seat: Seat, card: PlayingCard) {
  s.hands[seat] = without(s.hands[seat], card);
  s.known[seat] = without(s.known[seat], card);
}

function finish(s: State) {
  const n = s.hands.length;
  const cards = boutCards(s.bouts);
  const d = s.defender;
  s.last = { bouts: s.bouts, defender: d, taken: s.taking ? d : null };
  if (s.taking) {
    for (const c of cards) {
      s.hands[d].push(c);
      s.known[d].push(c);
    }
  } else for (const c of cards) s.gone.push(c);
  const order = seatsInPlay(n, s.out, s.leader).filter((x) => x !== d);
  for (const x of [...order, d])
    while (s.stock.length && s.hands[x].length < HAND) {
      const c = s.stock.shift()!;
      s.hands[x].push(c);
      if (!s.stock.length) s.known[x].push(c);
    }
  markOut(
    s.out,
    s.hands.map((h) => h.length),
    s.leader,
  );
  s.rounds++;
  s.bouts = [];
  s.passed = [];
  const next = stillInPlay(s.taking ? (d + 1) % n : d, n, s.out);
  s.taking = false;
  if (n - s.out.length <= 1 || s.moves >= MOST_MOVES) {
    s.over = s.hands.map((h) => h.slice());
    return;
  }
  s.leader = s.attacker = s.turn = next;
  s.defender = nextInPlay(next, n, s.out);
  s.limit = Math.min(HAND, s.hands[s.defender].length);
}

/** Hands the turn to the defender, the next attacker with a card to add, or ends the round. */
function onward(s: State) {
  if (defending(s)) {
    s.turn = s.defender;
    return;
  }
  for (const x of attackers(s, s.hands.length))
    if (!s.passed.includes(x) && attacks(s, s.hands[x]).length) {
      s.turn = x;
      return;
    }
  finish(s);
}

function held(s: State, seat: Seat, card: unknown): PlayingCard {
  if (!isCard(card) || !s.hands[seat].includes(card)) refuse("That card isn't in your hand");
  return card;
}

/** Applies a move without checking it. */
export function apply(s: State, move: DurakMove) {
  const seat = s.turn;
  s.moves++;
  switch (move[0]) {
    case 'attack':
      spend(s, seat, move[1]);
      s.bouts.push({ attack: move[1], by: seat });
      s.passed = [];
      break;
    case 'defend': {
      const [card, i] = move[1];
      spend(s, seat, card);
      s.bouts[i] = { ...s.bouts[i], defense: card, foe: seat };
      break;
    }
    case 'pass-on': {
      spend(s, seat, move[1]);
      s.bouts.push({ attack: move[1], by: seat });
      s.attacker = seat;
      s.defender = nextInPlay(seat, s.hands.length, s.out);
      s.limit = Math.min(HAND, s.hands[s.defender].length);
      s.passed = [];
      break;
    }
    case 'take':
      s.taking = true;
      s.passed = [];
      break;
    case 'done':
      s.passed.push(seat);
      break;
  }
  onward(s);
}

export function attack(s: State, seat: Seat, card: unknown) {
  if (defending(s)) refuse('Wait for the defender');
  const c = held(s, seat, card);
  if (s.bouts.length >= s.limit) refuse('No more attacks this round');
  if (!attacks(s, [c]).length) refuse('Add a card that matches a rank on the table');
  apply(s, ['attack', c]);
}

export function defend(s: State, seat: Seat, args: unknown) {
  if (!defending(s)) refuse("There's nothing to beat");
  const [card, i] = Array.isArray(args) ? args : [];
  const c = held(s, seat, card);
  const b = Number.isInteger(i) ? s.bouts[i] : undefined;
  if (!b || !isOpenBout(b)) refuse('Choose an attack to beat');
  if (!beatsWith(s.trump)(c, b.attack!)) refuse('Beat it with a higher card or a trump');
  apply(s, ['defend', [c, i]]);
}

export function passOn(s: State, seat: Seat, card: unknown) {
  if (!defending(s)) refuse("There's nothing to pass on");
  const c = held(s, seat, card);
  if (
    !canPassOn(
      s,
      s.hands.map((h) => h.length),
      c,
    )
  )
    refuse("You can't pass this attack on");
  apply(s, ['pass-on', c]);
}

export function take(s: State) {
  if (!defending(s)) refuse("There's nothing to take");
  apply(s, ['take']);
}

export function done(s: State) {
  if (defending(s)) refuse('Wait for the defender');
  if (!s.bouts.length) refuse('Open the attack with any card');
  apply(s, ['done']);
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

export function see({ hands, stock, ...t }: State, seat: Seat | null): View {
  return {
    ...t,
    cards: seat === null ? [] : hands[seat],
    left: hands.map((h) => h.length),
    stock: stock.length,
  };
}
