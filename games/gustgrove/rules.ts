import { generate, grid, ORTHO, type Random, type Result, refuse, type Seat } from 'zolvery';
import { meadow } from './meadow';

export const ROWS = 8;
export const COLS = 7;
export const g = grid(ROWS, COLS);
/** Turns each player gets. */
export const EACH = 7;
export const TURNS = EACH * 2;
/** Gusts to choose from. */
export const OFFER = 3;
/** Coming gusts everyone can see. */
export const FORECAST = 3;
/** Rocks in each half of the meadow. */
export const ROCKS = 4;

export const OPEN = 0;
export const ROCK = 3;
/** The value of a cell holding `seat`'s tree. */
export const treeOf = (seat: Seat) => seat + 1;

/** Every gust: a direction in `ORTHO` times two, plus one when it carries two squares. */
const GUSTS = [0, 1, 2, 3, 4, 5, 6, 7];
export const dirOf = (gust: number) => gust >> 1;
export const reachOf = (gust: number) => (gust & 1) + 1;

/** `NEXT[cell * 4 + dir]` is the neighbor that way, or -1. */
export const NEXT: number[] = [];
for (const i of g.cells) for (const d of ORTHO) NEXT.push(g.step(i, d));

const HOMES = g.cells.filter((i) => {
  const r = g.row(i);
  const c = g.col(i);
  return (r === 5 || r === 6) && c > 0 && c < COLS - 1;
});

/** One seed's flight. */
export type Flight = [from: number, to: number];

export interface Blow {
  seat: Seat;
  gust: number;
  /** The place among the gusts on offer it was taken from. */
  slot: number;
  flights: Flight[];
}

export interface State {
  board: number[];
  offer: number[];
  /** Coming gusts, soonest first. */
  forecast: number[];
  /** Gusts still to be drawn before all eight come round again. */
  bag: number[];
  scores: number[];
  turn: Seat;
  made: number;
  last: Blow | null;
}

type Cells = ArrayLike<number>;

/** Where a seed from `from` comes down, or -1 when it can't leave. Anything in its way stops it. */
export function landing(board: Cells, from: number, gust: number): number {
  const dir = gust >> 1;
  let at = from;
  for (let k = 0; k <= (gust & 1); k++) {
    const next = NEXT[at * 4 + dir];
    if (next < 0 || board[next] !== OPEN) break;
    at = next;
  }
  return at === from ? -1 : at;
}

/** The flights that plant a tree when `gust` blows over `seat`'s grove. */
export function flights(board: Cells, seat: Seat, gust: number): Flight[] {
  const me = treeOf(seat);
  const out: Flight[] = [];
  for (let i = 0; i < g.size; i++) {
    if (board[i] !== me) continue;
    const to = landing(board, i, gust);
    if (to >= 0) out.push([i, to]);
  }
  return out;
}

export function growth(board: Cells, seat: Seat, gust: number): number {
  const me = treeOf(seat);
  let n = 0;
  for (let i = 0; i < g.size; i++) if (board[i] === me && landing(board, i, gust) >= 0) n++;
  return n;
}

/** Slots that may be taken. A gust that grows nothing is allowed only when none does. */
export function choices(board: Cells, seat: Seat, offer: readonly number[]): number[] {
  const all = offer.map((_, k) => k);
  const live = all.filter((k) => growth(board, seat, offer[k]) > 0);
  return live.length ? live : all;
}

/** How many coming gusts are worth showing. */
const ahead = (made: number) => Math.max(0, Math.min(FORECAST, TURNS - 1 - made));

/** Draws the next gust from a set of all eight, so no direction dominates. */
function draw(random: Random, bag: number[], before: number[]): number {
  if (!bag.length) bag.push(...GUSTS);
  // Keeps one direction from crowding the others out.
  const recent = before.slice(-OFFER);
  let pool = bag.filter((w) => !recent.some((x) => dirOf(x) === dirOf(w)));
  if (!pool.length) pool = bag.filter((w) => !recent.includes(w));
  const gust = random.pick(pool.length ? pool : bag);
  bag.splice(bag.indexOf(gust), 1);
  return gust;
}

function fresh(board: number[], random: Random): State {
  const bag: number[] = [];
  const wind: number[] = [];
  while (wind.length < OFFER + FORECAST) wind.push(draw(random, bag, wind));
  return {
    board,
    offer: wind.slice(0, OFFER),
    forecast: wind.slice(OFFER),
    bag,
    scores: [1, 1],
    turn: 0,
    made: 0,
    last: null,
  };
}

export function start(random: Random): State {
  const { homes, rocks } = meadow(random, g, { rocks: ROCKS, homes: HOMES });
  const board = g.fill(OPEN);
  for (const i of rocks) board[i] = ROCK;
  homes.forEach((i, seat) => {
    board[i] = treeOf(seat);
  });
  return generate(random, {
    tries: 8,
    make: (r) => fresh(board, r),
    // Both players open with every gust worth taking.
    playable: (s) => s.offer.every((w) => growth(board, 0, w) > 0 && growth(board, 1, w) > 0),
    fallback: () => fresh(board, random),
  });
}

export function blow(s: State, seat: Seat, slot: unknown, random: Random) {
  if (!Number.isInteger(slot) || (slot as number) < 0 || (slot as number) >= OFFER)
    refuse('Pick one of the gusts');
  const k = slot as number;
  if (!choices(s.board, seat, s.offer).includes(k)) refuse('That gust grows nothing');
  const gust = s.offer[k];
  const flown = flights(s.board, seat, gust);
  const board = s.board.slice();
  for (const [, to] of flown) board[to] = treeOf(seat);
  const rest = s.forecast.slice();
  const offer = s.offer.slice();
  if (rest.length) offer[k] = rest.shift()!;
  const bag = s.bag.slice();
  s.made++;
  // The gust just drawn in still counts among the latest three.
  while (rest.length < ahead(s.made)) rest.push(draw(random, bag, [offer[k], ...rest]));
  s.board = board;
  s.offer = offer;
  s.forecast = rest;
  s.bag = bag;
  s.scores = s.scores.map((n, i) => (i === seat ? n + flown.length : n));
  s.last = { seat, gust, slot: k, flights: flown };
  s.turn = 1 - seat;
}

export const over = (s: State) => s.made >= TURNS;

/** Turns left for `seat`. */
export const left = (s: State, seat: Seat) => EACH - Math.floor((s.made + 1 - seat) / 2);

export function outcome(s: State): Result | null {
  if (!over(s)) return null;
  const [a, b] = s.scores;
  if (a === b) return { winners: [] };
  return { winners: [a > b ? 0 : 1] };
}
