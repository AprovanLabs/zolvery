import { deck, type PlayingCard, type Random, type Result, rankValue, refuse } from 'zolvery';

export const SIZE = 25;
export const GOAL = 100;

/** Hands from weakest to strongest, with their points. */
export const HANDS: { name: string; short: string; points: number }[] = [
  { name: 'Nothing', short: '', points: 0 },
  { name: 'Pair', short: 'Pair', points: 2 },
  { name: 'Two pair', short: '2 pair', points: 5 },
  { name: 'Three of a kind', short: '3 kind', points: 10 },
  { name: 'Straight', short: 'Str', points: 15 },
  { name: 'Flush', short: 'Flush', points: 20 },
  { name: 'Full house', short: 'Full', points: 25 },
  { name: 'Four of a kind', short: '4 kind', points: 50 },
  { name: 'Straight flush', short: 'S.F.', points: 75 },
  { name: 'Royal flush', short: 'Royal', points: 100 },
];

/** The cells of the five rows, then the five columns. */
export const LINES: number[][] = [
  ...[0, 1, 2, 3, 4].map((r) => [0, 1, 2, 3, 4].map((c) => r * 5 + c)),
  ...[0, 1, 2, 3, 4].map((c) => [0, 1, 2, 3, 4].map((r) => r * 5 + c)),
];

type Grid = (PlayingCard | null)[];

/** The hand these cards make so far, as an index into HANDS. */
export function handOf(cards: readonly PlayingCard[]): number {
  const count: number[] = [];
  let most = 0;
  let pairs = 0;
  let low = 15;
  let high = 0;
  let flush = true;
  for (const c of cards) {
    const r = rankValue(c);
    const n = (count[r] ?? 0) + 1;
    count[r] = n;
    if (n > most) most = n;
    if (n === 2) pairs++;
    if (r < low) low = r;
    if (r > high) high = r;
    if (c[1] !== cards[0][1]) flush = false;
  }
  if (most === 4) return 7;
  if (most === 3) return pairs === 2 ? 6 : 3;
  if (pairs) return pairs;
  if (cards.length < 5) return 0;
  // An ace also plays low in A 2 3 4 5.
  const wheel = high === 14 && !!count[2] && !!count[3] && !!count[4] && !!count[5];
  const straight = high - low === 4 || wheel;
  if (straight && flush) return low === 10 ? 9 : 8;
  return flush ? 5 : straight ? 4 : 0;
}

export const cardsIn = (g: Grid, line: number) => LINES[line].flatMap((i) => (g[i] ? [g[i]!] : []));
export const pointsIn = (g: Grid, line: number) => HANDS[handOf(cardsIn(g, line))].points;
export const total = (g: Grid) => LINES.reduce((n, _, i) => n + pointsIn(g, i), 0);

export interface State {
  deck: PlayingCard[];
  grid: Grid;
  /** Cells in the order they were filled. */
  placed: number[];
  strict: boolean;
}
export interface View {
  grid: Grid;
  card: PlayingCard | null;
  placed: number;
  last: number;
  strict: boolean;
}

export const start = (random: Random, strict: boolean): State => ({
  deck: deck('standard', random).slice(0, SIZE),
  grid: Array<PlayingCard | null>(SIZE).fill(null),
  placed: [],
  strict,
});

export function place(s: State, i: unknown) {
  if (!Number.isInteger(i) || (i as number) < 0 || (i as number) >= SIZE)
    refuse('Pick a square on the grid');
  const at = i as number;
  if (s.grid[at]) refuse('That square is taken');
  s.grid[at] = s.deck[s.placed.length];
  s.placed.push(at);
}

export function undo(s: State) {
  if (s.strict) refuse('Placed cards stay put in the daily game');
  const at = s.placed.pop();
  if (at === undefined) refuse('Nothing to undo');
  s.grid[at] = null;
}

export const see = (s: State): View => ({
  grid: s.grid,
  card: s.deck[s.placed.length] ?? null,
  placed: s.placed.length,
  last: s.placed[s.placed.length - 1] ?? -1,
  strict: s.strict,
});

export function outcome(s: State): Result | null {
  if (s.placed.length < SIZE) return null;
  const n = total(s.grid);
  return { winners: n >= GOAL ? [0] : [], label: `Scored ${n} points` };
}

/** What a line promises. `aim` is 0 for sets and 1 for flushes. */
function promise(cards: PlayingCard[], aim: number): number {
  const n = cards.length;
  const now = HANDS[handOf(cards)].points;
  if (n === 5) return now;
  if (n === 1) return 3;
  const count: number[] = [];
  let most = 0;
  let pairs = 0;
  let suited = true;
  let low = 15;
  let high = 0;
  for (const c of cards) {
    const r = rankValue(c);
    count[r] = (count[r] ?? 0) + 1;
    if (count[r] > most) most = count[r];
    if (count[r] === 2) pairs++;
    if (c[1] !== cards[0][1]) suited = false;
    if (r < low) low = r;
    if (r > high) high = r;
  }
  let v = now;
  if (pairs === 2 && most === 2) v += 4;
  else if (most === 2) v += (5 - n) * (aim ? 0.5 : 2.5);
  if (most === 3) v += (5 - n) * 6.3;
  if (suited) v += n * n * (aim ? 0.8 : 0.4);
  else if (!pairs && high - low <= 4) v += n * 0.6;
  return v;
}

/** A good square for `card`: sets across and flushes down. */
export function advise(g: Grid, card: PlayingCard): number {
  let best = -1;
  let high = -Infinity;
  for (let i = 0; i < SIZE; i++) {
    if (g[i]) continue;
    const row = cardsIn(g, (i / 5) | 0);
    const col = cardsIn(g, 5 + (i % 5));
    const v =
      promise([...row, card], 0) -
      (row.length ? promise(row, 0) : 0) +
      promise([...col, card], 1) -
      (col.length ? promise(col, 1) : 0);
    if (v > high) [best, high] = [i, v];
  }
  return best;
}
