import { forTable, type Random, type Result, refuse, type Seat } from 'zolvery';

/** Stalls in the order they stand around the green. */
export const STALLS = ['Honey', 'Flowers', 'Pottery', 'Cheese', 'Books', 'Tea', 'Toys', 'Cakes'];
export const VILLAGERS = [
  'Mayor',
  'Farmer',
  'Chef',
  'Sailor',
  'Painter',
  'Doctor',
  'Fisher',
  'Jockey',
  'Miner',
  'Pilot',
];
export const RING = STALLS.length;
export const REACH = 2;
export const ROUNDS = 12;
export const PENALTY = 2;
/** Villagers at the show, chosen so that every hand is the same size. */
const CROWD: Record<number, number> = { 3: 9, 4: 10, 5: 9, 6: 6 };

/** A card: stalls come first, then villagers. */
export type Card = number;

/** In `shown`: the player asked had neither card. */
export const NONE = -1;
/** In `shown` or `who`: kept from this viewer. */
export const UNSEEN = -2;
/** In `to`: this was a guess. */
export const GUESS = -1;

export interface Turn {
  by: Seat;
  /** The seat asked, or GUESS. */
  to: Seat;
  /** Where the asker walked from. */
  from: Card;
  stall: Card;
  /** The villager, or UNSEEN. */
  who: Card;
  /** The card shown, NONE, or UNSEEN. For a guess, 1 when right and 0 when wrong. */
  shown: number;
}

export interface State {
  /** Holder of each card, or the number of seats for the two hidden ones. */
  owner: number[];
  at: number[];
  /** Turns each seat still sits out. */
  rest: number[];
  turn: Seat;
  round: number;
  /** True while the player to move has a second question after a miss. */
  again: boolean;
  log: Turn[];
  over: boolean;
}

export interface View {
  /** Holder of each card this viewer was dealt, or -1. Everyone's once the game is over. */
  known: number[];
  /** Cards in each hand. */
  hand: number;
  at: number[];
  rest: number[];
  turn: Seat;
  round: number;
  /** True while the player to move has a second question after a miss. */
  again: boolean;
  log: Turn[];
  over: boolean;
}

export type Ask = [stall: Card, who: Card, to: Seat];
export type Guess = [stall: Card, who: Card];

export const nameOf = (c: Card) => (c < RING ? STALLS[c] : VILLAGERS[c - RING]);
/** The name of a card's picture in `art/`. */
export const artOf = (c: Card) => (nameOf(c) === 'Tea' ? 'teacup' : nameOf(c).toLowerCase());
export const lastRound = (v: { round: number }) => v.round >= ROUNDS - 1;

export function start(seats: number, random: Random): State {
  const cards = RING + forTable(CROWD, seats);
  const hidden = [random.int(0, RING - 1), random.int(RING, cards - 1)];
  const deck = random.shuffle(
    Array.from({ length: cards }, (_, c) => c).filter((c) => !hidden.includes(c)),
  );
  const owner = Array<number>(cards).fill(seats);
  deck.forEach((c, i) => {
    owner[c] = i % seats;
  });
  const offset = random.int(0, RING - 1);
  return {
    owner,
    at: Array.from({ length: seats }, (_, s) => (offset + Math.floor((s * RING) / seats)) % RING),
    rest: Array<number>(seats).fill(0),
    turn: 0,
    round: 0,
    again: false,
    log: [],
    over: false,
  };
}

/** Steps clockwise from one stall to another, the short way: -3 to 4. */
export function steps(from: number, to: number) {
  const d = (to - from + RING) % RING;
  return d > RING / 2 ? d - RING : d;
}

export const inReach = (from: number, to: number) => Math.abs(steps(from, to)) <= REACH;

export function reachable(from: number) {
  const out: number[] = [];
  for (let d = -REACH; d <= REACH; d++) out.push((from + d + RING) % RING);
  return out;
}

export function pathOf(from: number, to: number) {
  const d = steps(from, to);
  const out = [from];
  for (let i = 1; i <= Math.abs(d); i++) out.push((from + Math.sign(d) * i + RING) % RING);
  return out;
}

/** Stalls the player to move may ask about. */
export const choices = (v: { at: number[]; turn: Seat; again: boolean }) =>
  v.again ? [v.at[v.turn]] : reachable(v.at[v.turn]);

const isInt = (x: unknown, lo: number, hi: number): x is number =>
  typeof x === 'number' && Number.isInteger(x) && x >= lo && x < hi;

function pair(s: State, args: unknown, length: number): number[] {
  if (!Array.isArray(args) || args.length !== length) refuse('Choose a stall and a villager');
  if (!isInt(args[0], 0, RING)) refuse('Choose a stall');
  if (!isInt(args[1], RING, s.owner.length)) refuse('Choose a villager');
  return args;
}

function next(s: State) {
  const n = s.at.length;
  s.again = false;
  for (;;) {
    s.turn = (s.turn + 1) % n;
    if (s.turn === 0) {
      if (lastRound(s)) {
        s.over = true;
        return;
      }
      s.round++;
    }
    // Everyone gets a last guess.
    if (lastRound(s)) s.rest[s.turn] = 0;
    if (!s.rest[s.turn]) return;
    s.rest[s.turn]--;
  }
}

export function ask(s: State, seat: Seat, args: unknown, random: Random) {
  const [stall, who, to] = pair(s, args, 3);
  if (lastRound(s)) refuse('The show is closing. Make your guess');
  if (!isInt(to, 0, s.at.length)) refuse('Choose someone to ask');
  if (to === seat) refuse('Ask another player');
  if (s.again && stall !== s.at[seat]) refuse('Ask your second question at this stall');
  if (!inReach(s.at[seat], stall)) refuse('That stall is more than two away');
  const held = [stall, who].filter((c) => s.owner[c] === to);
  let shown = NONE;
  if (held.length === 1) shown = held[0];
  else if (held.length) {
    // Whoever holds both shows the card this asker has already seen.
    const seen = held.find((c) => s.log.some((t) => t.by === seat && t.to === to && t.shown === c));
    shown = seen ?? random.pick(held);
  }
  s.log.push({ by: seat, to, from: s.at[seat], stall, who, shown });
  s.at[seat] = stall;
  if (shown === NONE && !s.again) s.again = true;
  else next(s);
}

export function guess(s: State, seat: Seat, args: unknown) {
  const [stall, who] = pair(s, args, 2);
  const n = s.at.length;
  const right = s.owner[stall] === n && s.owner[who] === n;
  s.log.push({ by: seat, to: GUESS, from: s.at[seat], stall, who, shown: right ? 1 : 0 });
  if (right) {
    s.again = false;
    s.over = true;
    return;
  }
  s.rest[seat] = PENALTY;
  next(s);
}

export function see(s: State, seat: Seat | null): View {
  const n = s.at.length;
  return {
    known: s.owner.map((o) => (s.over || o === seat ? o : -1)),
    hand: (s.owner.length - 2) / n,
    at: s.at,
    rest: s.rest,
    turn: s.turn,
    round: s.round,
    again: s.again,
    log: s.over
      ? s.log
      : s.log.map((t) =>
          t.to === GUESS || t.by === seat || t.to === seat
            ? t
            : { ...t, who: UNSEEN, shown: t.shown === NONE ? NONE : UNSEEN },
        ),
    over: s.over,
  };
}

export function winner(v: { log: Turn[] }) {
  const t = v.log[v.log.length - 1];
  return t && t.to === GUESS && t.shown ? t.by : -1;
}

export function outcome(s: State): Result | null {
  if (!s.over) return null;
  const w = winner(s);
  if (w < 0) return { winners: [], label: 'The marrow was never found' };
  return { winners: [w], label: `Found in round ${s.round + 1}` };
}

/** The cell of each stall in a 3 by 3 square, clockwise from the top left. */
export const CELLS = [0, 1, 2, 5, 8, 7, 6, 3];
