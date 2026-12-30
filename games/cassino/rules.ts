import {
  aceLow,
  deal,
  deck,
  isCard,
  type PlayingCard,
  type Random,
  type Result,
  refuse,
  type Seat,
  sortByRank,
  splitSums,
  sumsTo,
  without,
} from 'zolvery';

export const LENGTHS: Record<string, number> = { one: 0, eleven: 11, 'twenty-one': 21 };
/** A match that drags on ends after this many deals. */
const MOST_DEALS = 8;

export const value = aceLow;
export const isCourt = (c: PlayingCard) => value(c) > 10;

/** A loose card on the table, or a build of several. */
export interface Spot {
  cards: PlayingCard[];
  value: number;
  /** Who made the build. Null for a loose card. */
  owner: Seat | null;
  /** A build of two or more groups can't be raised. */
  fixed: boolean;
}

/** Play `card` with the spots named by their first cards. With no spots it is laid down. */
export interface Act {
  card: PlayingCard;
  on: PlayingCard[];
  /** The total of the build this makes. */
  build?: number;
}

export interface Played {
  seat: Seat;
  card: PlayingCard;
  kind: 'take' | 'build' | 'lay';
  /** Cards taken or built on. */
  cards: PlayingCard[];
  total: number;
  sweep: boolean;
  /** The table before this play, so a capture can be shown. */
  before: Spot[];
}

export interface Tally {
  cards: number;
  spades: number;
  aces: number;
  big: boolean;
  little: boolean;
  sweeps: number;
  points: number;
}

interface Table {
  target: number;
  deal: number;
  turn: Seat;
  spots: Spot[];
  taken: PlayingCard[][];
  sweeps: number[];
  /** Who captured last. */
  last: Seat | null;
  /** The latest two plays, oldest first. */
  plays: Played[];
  count: number;
  scores: number[];
  tally: Tally[] | null;
  /** Cards left on the table at the end of the deal. */
  rest: number;
  ready: boolean[];
}

export interface State extends Table {
  hands: PlayingCard[][];
  stock: PlayingCard[];
}

export interface View extends Table {
  cards: PlayingCard[];
  left: number[];
  stock: number;
}

const loose = (c: PlayingCard): Spot => ({
  cards: [c],
  value: value(c),
  owner: null,
  fixed: false,
});
const sorted = (h: PlayingCard[]) => sortByRank(h, { low: true, power: value });
export const idOf = (s: Spot) => s.cards[0];
export const a = (v: number) => (v === 1 ? 'an ace' : v === 8 ? 'an 8' : `a ${v}`);
const holds = (hand: readonly PlayingCard[], v: number) => hand.some((c) => value(c) === v);

/** Whether `card` captures these spots together. */
export function captures(card: PlayingCard, spots: readonly Spot[]) {
  if (!spots.length) return false;
  const v = value(card);
  const rest = spots.filter((s) => s.value !== v);
  if (!rest.length) return true;
  if (v > 10 || rest.some((s) => s.owner !== null)) return false;
  return splitSums(rest, v, (s) => s.value) !== null;
}

/** The build that `card` makes with these spots at `total`, or why it can't. */
export function building(
  card: PlayingCard,
  spots: readonly Spot[],
  total: number,
  seat: Seat,
): Spot | string {
  const v = value(card);
  if (!spots.length) return 'Pick cards to build on';
  if (v > 10 || total > 10 || spots.some((s) => s.value > 10)) return "Face cards can't be built";
  if (v > total) return `That card is more than ${total}`;
  const old = spots.filter((s) => s.owner !== null);
  const free = spots.filter((s) => s.owner === null);
  if (old.length > 1) return 'Build on one build at a time';
  const cards = [...spots.flatMap((s) => s.cards), card];
  const b = old[0];
  if (b && b.value !== total) {
    if (b.fixed) return "A doubled build can't be raised";
    if (b.owner === seat) return "You can't raise your own build";
    if (free.length || b.value + v !== total) return 'Raise a build with one card';
    return { cards, value: total, owner: seat, fixed: false };
  }
  const vals = [v, ...free.map((s) => s.value)];
  const groups = splitSums(vals, total, (x) => x);
  if (!groups) return `Those cards don't make ${total}`;
  return { cards, value: total, owner: seat, fixed: !!b || groups.length > 1 };
}

/** Why `seat` can't make this play, or null when it can. */
export function problem(
  hand: readonly PlayingCard[],
  table: readonly Spot[],
  seat: Seat,
  act: Act,
): string | null {
  const spots = table.filter((s) => act.on.includes(idOf(s)));
  if (spots.length !== act.on.length) return "Those cards aren't on the table";
  const after = without(hand, act.card);
  const mine = table.filter((s) => s.owner === seat);
  let kept = mine.filter((s) => !spots.includes(s));
  if (act.build !== undefined) {
    const b = building(act.card, spots, act.build, seat);
    if (typeof b === 'string') return b;
    if (!holds(after, b.value)) return `You need ${a(b.value)} left in hand to take that build`;
    kept = [...kept, b];
  } else if (spots.length) {
    if (!captures(act.card, spots))
      return value(act.card) > 10
        ? 'Face cards take only their own rank'
        : `Those cards don't add up to ${value(act.card)}`;
  } else if (mine.length) return "You can't lay a card down while you have a build";
  for (const b of kept) if (!holds(after, b.value)) return `Keep ${a(b.value)} to take your build`;
  return null;
}

/** The table after a legal play, and the cards it took. */
export function apply(table: readonly Spot[], seat: Seat, act: Act) {
  const spots = table.filter((s) => act.on.includes(idOf(s)));
  const used = spots.flatMap((s) => s.cards);
  if (!spots.length) return { table: [...table, loose(act.card)], took: [], used };
  const rest = table.filter((s) => !spots.includes(s));
  if (act.build === undefined) return { table: rest, took: [...used, act.card], used };
  const b = building(act.card, spots, act.build, seat) as Spot;
  const at = table.indexOf(spots[0]);
  rest.splice(Math.min(at, rest.length), 0, b);
  return { table: rest, took: [], used };
}

/** The separate groups `card` can capture. */
function groupsFor(card: PlayingCard, table: readonly Spot[]): Spot[][] {
  const v = value(card);
  const same = table.filter((s) => s.value === v).map((s) => [s]);
  if (v > 10) return same;
  const small = table.filter((s) => s.owner === null && s.value < v);
  return [...same, ...sumsTo(small, v, (s) => s.value, 12)];
}

/** Captures `card` can make: each group alone and the largest hauls. */
export function hauls(card: PlayingCard, table: readonly Spot[]): Spot[][] {
  const groups = groupsFor(card, table);
  const out: Spot[][] = [];
  const seen = new Set<string>();
  const add = (g: Spot[]) => {
    const k = g.map(idOf).sort().join();
    if (!seen.has(k)) {
      seen.add(k);
      out.push(g);
    }
  };
  for (let i = 0; i < Math.min(groups.length, 6); i++) {
    const haul = [...groups[i]];
    for (const g of groups) if (!g.some((s) => haul.includes(s))) haul.push(...g);
    add(haul);
  }
  for (const g of groups.slice(0, 8)) add(g);
  return out;
}

/** Builds `card` can make. */
function buildsFor(
  hand: readonly PlayingCard[],
  card: PlayingCard,
  table: readonly Spot[],
  seat: Seat,
) {
  const v = value(card);
  const out: Act[] = [];
  if (v > 10) return out;
  const free = table.filter((s) => s.owner === null && s.value <= 10);
  const totals = [...new Set(without(hand, card).map(value))].filter((t) => t <= 10 && t >= v);
  for (const t of totals) {
    const bases = sumsTo(free, t - v, (s) => s.value, 4);
    const old = table.filter((s) => s.owner !== null);
    const same = old.find((s) => s.value === t);
    const add = (g: Spot[]) => out.push({ card, on: g.map(idOf), build: t });
    if (v === t) {
      if (same) add([same]);
      else for (const g of sumsTo(free, t, (s) => s.value, 2)) add(g);
    } else {
      for (const g of bases) {
        if (same) {
          add([same, ...g]);
          continue;
        }
        add(g);
        // Doubling up with another group of the same total.
        const more = sumsTo(
          free.filter((s) => !g.includes(s)),
          t,
          (s) => s.value,
          1,
        )[0];
        if (more) add([...g, ...more]);
      }
      for (const b of old) if (!b.fixed && b.owner !== seat && b.value + v === t) add([b]);
    }
  }
  return out;
}

/** The plays worth considering with one card. */
export function actsFor(
  hand: readonly PlayingCard[],
  table: readonly Spot[],
  seat: Seat,
  card: PlayingCard,
): Act[] {
  const all: Act[] = [
    ...hauls(card, table).map((g) => ({ card, on: g.map(idOf) })),
    ...buildsFor(hand, card, table, seat),
    { card, on: [] },
  ];
  return all.filter((a) => !problem(hand, table, seat, a));
}

export const acts = (hand: readonly PlayingCard[], table: readonly Spot[], seat: Seat) =>
  hand.flatMap((c) => actsFor(hand, table, seat, c));

export function tally(taken: PlayingCard[][], sweeps: number[]): Tally[] {
  const spades = taken.map((t) => t.filter((c) => c[1] === 'S').length);
  return taken.map((t, i) => {
    const o = 1 - i;
    const aces = t.filter((c) => c[0] === 'A').length;
    const big = t.includes('TD');
    const little = t.includes('2S');
    const points =
      (t.length > taken[o].length ? 3 : 0) +
      (spades[i] > spades[o] ? 1 : 0) +
      aces +
      (big ? 2 : 0) +
      (little ? 1 : 0) +
      sweeps[i];
    return { cards: t.length, spades: spades[i], aces, big, little, sweeps: sweeps[i], points };
  });
}

function fresh(s: State, random: Random) {
  const d = deal(deck('standard', random), 3, 4);
  s.hands = [sorted(d.hands[0]), sorted(d.hands[1])];
  s.spots = d.hands[2].map(loose);
  s.stock = d.rest;
  s.turn = s.deal % 2;
  s.taken = [[], []];
  s.sweeps = [0, 0];
  s.last = null;
  s.plays = [];
  s.count = 0;
  s.tally = null;
  s.rest = 0;
  s.ready = [false, false];
}

export function start(target: number, random: Random): State {
  const s = { target, deal: 0, scores: [0, 0] } as State;
  fresh(s, random);
  return s;
}

export const acting = (s: State): Seat[] =>
  s.tally ? [0, 1].filter((i) => !s.ready[i]) : [s.turn];

export function play(s: State, seat: Seat, args: unknown) {
  if (s.tally) refuse('This deal is over');
  if (seat !== s.turn) refuse("It isn't your turn");
  const { card, on = [], build } = (args ?? {}) as Act;
  const hand = s.hands[seat];
  if (!isCard(card) || !hand.includes(card)) refuse("That card isn't in your hand");
  if (!Array.isArray(on) || on.length > 52 || !on.every(isCard)) refuse('Pick cards on the table');
  if (build !== undefined && !(Number.isInteger(build) && build >= 1 && build <= 10))
    refuse('Build a total from 1 to 10');
  const act: Act = build === undefined ? { card, on } : { card, on, build };
  const why = problem(hand, s.spots, seat, act);
  if (why) refuse(why);

  const before = s.spots;
  const r = apply(before, seat, act);
  s.hands[seat] = without(hand, card);
  s.spots = r.table;
  const final = !s.stock.length && !s.hands[0].length && !s.hands[1].length;
  const took = r.took.length > 0;
  const sweep = took && !s.spots.length && !final;
  if (took) {
    s.taken[seat] = [...s.taken[seat], ...r.took];
    s.last = seat;
    if (sweep) s.sweeps[seat]++;
  }
  s.count++;
  const kind = took ? 'take' : build !== undefined ? 'build' : 'lay';
  const played: Played = {
    seat,
    card,
    kind,
    cards: r.used,
    total: build ?? value(card),
    sweep,
    before: took ? before : [],
  };
  s.plays = [...s.plays.slice(-1), played];
  s.turn = 1 - seat;

  if (s.hands[0].length || s.hands[1].length) return;
  if (s.stock.length) {
    const d = deal(s.stock, 2, 4);
    s.hands = d.hands.map(sorted);
    s.stock = d.rest;
    return;
  }
  const rest = s.spots.flatMap((x) => x.cards);
  const to = s.last ?? seat;
  s.taken[to] = [...s.taken[to], ...rest];
  s.rest = rest.length;
  s.spots = [];
  s.tally = tally(s.taken, s.sweeps);
  s.scores = s.scores.map((v, i) => v + s.tally![i].points);
}

export function next(s: State, seat: Seat, random: Random) {
  if (!s.tally) refuse('Finish this deal first');
  if (s.ready[seat]) refuse("You're already ready");
  s.ready[seat] = true;
  if (!s.ready.every(Boolean)) return;
  s.deal++;
  fresh(s, random);
}

export function outcome(s: State): Result | null {
  if (!s.tally) return null;
  const [a, b] = s.scores;
  const reached = !s.target || ((a >= s.target || b >= s.target) && a !== b);
  if (!reached && s.deal + 1 < MOST_DEALS) return null;
  return { winners: a === b ? [] : [a > b ? 0 : 1] };
}

export function see({ hands, stock, ...t }: State, seat: Seat | null): View {
  return {
    ...t,
    cards: seat === null ? [] : hands[seat],
    left: hands.map((h) => h.length),
    stock: stock.length,
  };
}
