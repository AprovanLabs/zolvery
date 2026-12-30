// Dealing, turns, and the end of a game of Cards and Marbles.
import {
  deal,
  deck,
  isCard,
  type PlayingCard,
  type Random,
  rankOf,
  refuse,
  rollDice,
  type Settings,
  sortHand,
  without,
} from 'zolvery';
import {
  apply,
  BASE,
  type Board,
  CENTER,
  entryOf,
  exits,
  homeCount,
  ownerOf,
  playable,
  put,
  SEVEN,
  starter,
  stretches,
  type Table,
  tableOf,
  travelled,
  type Use,
  uses,
  walk,
} from './board';

export const HAND = 5;
/** After this many deals the player furthest along wins. */
export const MAX_DEALS = 30;

export type Kind = 'move' | 'out' | 'swap' | 'discard' | 'fold' | 'roll';

/** What a seat did on its latest turn. */
export interface Done {
  kind: Kind;
  /** Null after a fold. */
  card: PlayingCard | null;
  /** Marbles that moved. */
  moved: number[];
  /** Seats whose marbles were sent back. */
  hit: number[];
  /** The seat swapped with, or -1. */
  other: number;
  /** The die rolled, or 0. */
  die: number;
  /** Turn number, to tell the latest. */
  n: number;
}

export interface State extends Board {
  hands: PlayingCard[][];
  /** Cards each seat folded this deal. */
  folded: PlayingCard[][];
  stock: PlayingCard[];
  spent: PlayingCard[];
  turn: number;
  /** Seat that led this deal. */
  lead: number;
  deals: number;
  turns: number;
  dice: boolean;
  done: (Done | null)[];
  winners: number[] | null;
}

export interface View extends Board {
  hand: PlayingCard[];
  folded: PlayingCard[];
  counts: number[];
  turn: number;
  deals: number;
  turns: number;
  dice: boolean;
  done: (Done | null)[];
  winners: number[] | null;
}

export interface PlayArgs {
  card: PlayingCard;
  /** Pairs of marble and destination. */
  path: number[];
  swap?: number;
}

/** Low to high, ace first. */
export const ordered = (hand: readonly PlayingCard[]) =>
  sortHand(hand, {
    suits: ['S'],
    suit: () => 'S',
    low: true,
    power: (c) => 'A23456789TJQK'.indexOf(c[0]) * 4 + 'SHCD'.indexOf(c[1]),
  });

export function canPlay(t: Table, seat: number, hand: readonly PlayingCard[]) {
  let tried = '';
  for (const c of hand) {
    const r = c[0];
    if (tried.includes(r)) continue;
    tried += r;
    if (playable(t, seat, r)) return true;
  }
  return false;
}

export function playableCards(t: Table, seat: number, hand: readonly PlayingCard[]) {
  const seen: Record<string, boolean> = {};
  return hand.filter((c) => {
    const r = c[0];
    if (seen[r] === undefined) seen[r] = playable(t, seat, r);
    return seen[r];
  });
}

/** Whether nothing could free `seat` before the next deal: no marble on the track or in the center. */
export function stranded(b: Board, seat: number) {
  const entry = entryOf(b);
  for (let i = seat * b.each; i < (seat + 1) * b.each; i++)
    if (b.at[i] === CENTER || (b.at[i] >= 0 && b.at[i] <= entry)) return false;
  return true;
}

/** What a lucky roll would free: a marble in the base, else one in the center. */
export function rescue(t: Table, seat: number): [number, number] | null {
  const s = starter(t, seat);
  if (s >= 0) return [s, 0];
  for (let i = seat * t.each; i < (seat + 1) * t.each; i++)
    if (t.at[i] === CENTER) {
      const e = exits(t, seat);
      if (e.length) return [i, e[0]];
    }
  return null;
}

export const lucky = (die: number) => die === 1 || die === 6;

/** The card a roll spends unless another is chosen: the lowest in hand. */
export const toll = (hand: readonly PlayingCard[]) => ordered(hand)[0];

function dealOut(s: State, random: Random) {
  const need = s.seats * HAND;
  if (s.stock.length < need) {
    s.stock = s.stock.concat(random.shuffle(s.spent));
    s.spent = [];
  }
  const d = deal(s.stock, s.seats, HAND);
  s.hands = d.hands.map(ordered);
  s.stock = d.rest;
  s.folded = s.hands.map(() => []);
  s.deals++;
}

const record = (s: State, seat: number, d: Partial<Done> & { kind: Kind }) => {
  s.done[seat] = { card: null, moved: [], hit: [], other: -1, die: 0, n: s.turns, ...d };
};

/** Whether a stuck seat folds without being asked. */
const folds = (s: State, t: Table, seat: number) =>
  stranded(t, seat) && !canPlay(t, seat, s.hands[seat]) && !(s.dice && rescue(t, seat));

/** Hands the turn to the next seat from `from` on that has something to do. */
function next(s: State, from: number, random: Random) {
  const t = tableOf(s);
  for (;;) {
    for (let k = 0; k < s.seats; k++) {
      const seat = (from + k) % s.seats;
      if (!s.hands[seat].length) continue;
      if (folds(s, t, seat)) {
        s.folded[seat] = s.hands[seat];
        s.spent = s.spent.concat(s.hands[seat]);
        s.hands[seat] = [];
        record(s, seat, { kind: 'fold' });
        continue;
      }
      s.turn = seat;
      return;
    }
    if (s.deals >= MAX_DEALS) {
      const far = s.hands.map((_, i) => homeCount(s, i) * 10000 + travelled(s, i));
      const best = Math.max(...far);
      s.winners = far.flatMap((f, i) => (f === best ? [i] : []));
      return;
    }
    s.lead = (s.lead + 1) % s.seats;
    from = s.lead;
    dealOut(s, random);
  }
}

export function setup(seats: number, settings: Settings, random: Random): State {
  const each = settings.marbles === '2' ? 2 : settings.marbles === '3' ? 3 : 4;
  const s: State = {
    seats,
    each,
    at: new Array<number>(seats * each).fill(BASE),
    hands: [],
    folded: [],
    stock: deck('standard', random),
    spent: [],
    turn: 0,
    lead: 0,
    deals: 0,
    turns: 0,
    dice: settings.dice === true,
    done: new Array<Done | null>(seats).fill(null),
    winners: null,
  };
  dealOut(s, random);
  next(s, 0, random);
  return s;
}

function held(s: State, seat: number, card: unknown): PlayingCard {
  if (!isCard(card) || !s.hands[seat].includes(card)) refuse("That card isn't in your hand");
  return card;
}

function finish(s: State, t: Table, seat: number, card: PlayingCard, random: Random) {
  s.at = t.at;
  s.hands[seat] = without(s.hands[seat], card);
  s.spent.push(card);
  s.turns++;
  if (homeCount(s, seat) === s.each) s.winners = [seat];
  else next(s, seat + 1, random);
}

const isIndex = (v: unknown, n: number): v is number =>
  Number.isInteger(v) && (v as number) >= 0 && (v as number) < n;

/** Checks a seven and walks it. */
function walkSeven(t: Table, seat: number, path: number[]) {
  let left = SEVEN;
  const hits: number[] = [];
  for (let k = 0; k < path.length; k += 2) {
    const i = path[k];
    if (ownerOf(t, i) !== seat) refuse('Move one of your own marbles');
    for (let j = 0; j < k; j += 2) if (path[j] === i) refuse('Move each marble once');
    const st = stretches(t, i, left).find((x) => x.to === path[k + 1]);
    if (!st) refuse("That marble can't go there");
    walk(t, st, hits);
    left -= st.n;
  }
  if (left) refuse('Use all seven steps');
  return hits;
}

export function playCard(s: State, seat: number, args: PlayArgs, random: Random) {
  if (!args || typeof args !== 'object') refuse('Choose a card and a move');
  const card = held(s, seat, args.card);
  const { path } = args;
  if (!Array.isArray(path) || path.length < 2 || path.length % 2 || path.length > 8)
    refuse('Choose a marble to move');
  for (let k = 0; k < path.length; k += 2)
    if (!isIndex(path[k], s.at.length) || !Number.isInteger(path[k + 1]))
      refuse('Choose a marble to move');
  const t = tableOf(s);
  const rank = rankOf(card);
  const from = t.at[path[0]];
  let hits: number[];
  let kind: Kind = from === BASE ? 'out' : 'move';
  let other = -1;
  if (rank === '7' && args.swap === undefined) hits = walkSeven(t, seat, path);
  else {
    const u: Use | undefined =
      rank === '7'
        ? undefined
        : uses(t, seat, rank).find(
            (u) =>
              path.length === 2 &&
              u.path[0] === path[0] &&
              u.path[1] === path[1] &&
              u.swap === args.swap,
          );
    if (!u) refuse("That card can't make that move");
    hits = apply(t, rank, u);
    if (u.swap !== undefined) {
      kind = 'swap';
      other = ownerOf(t, u.swap);
    }
  }
  const moved = path.filter((_, k) => k % 2 === 0);
  if (args.swap !== undefined) moved.push(args.swap);
  record(s, seat, { kind, card, moved, hit: hits.map((h) => ownerOf(t, h)), other });
  finish(s, t, seat, card, random);
}

function stuck(s: State, seat: number) {
  const t = tableOf(s);
  if (canPlay(t, seat, s.hands[seat])) refuse('You have a card you can play');
  return t;
}

export function discard(s: State, seat: number, given: PlayingCard, random: Random) {
  const card = held(s, seat, given);
  const t = stuck(s, seat);
  if (stranded(t, seat)) {
    s.folded[seat] = s.hands[seat];
    s.spent = s.spent.concat(without(s.hands[seat], card));
    s.hands[seat] = [card];
    record(s, seat, { kind: 'fold' });
  } else record(s, seat, { kind: 'discard', card });
  finish(s, t, seat, card, random);
}

/** Spends `given` to roll the die. */
export function roll(s: State, seat: number, given: PlayingCard, random: Random) {
  if (!s.dice) refuse('This table plays without the die');
  const card = held(s, seat, given);
  const t = stuck(s, seat);
  const out = rescue(t, seat);
  if (!out) refuse('No marble can come out');
  const [die] = rollDice(random, 1);
  const hit = lucky(die) ? put(t, out[0], out[1]) : -1;
  record(s, seat, {
    kind: 'roll',
    card,
    die,
    moved: lucky(die) ? [out[0]] : [],
    hit: hit >= 0 ? [ownerOf(t, hit)] : [],
  });
  finish(s, t, seat, card, random);
}

export function see(s: State, seat: number | null): View {
  return {
    seats: s.seats,
    each: s.each,
    at: s.at,
    hand: seat === null ? [] : s.hands[seat],
    folded: seat === null ? [] : s.folded[seat],
    counts: s.hands.map((h) => h.length),
    turn: s.turn,
    deals: s.deals,
    turns: s.turns,
    dice: s.dice,
    done: s.done,
    winners: s.winners,
  };
}
