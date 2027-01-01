// A sandbar crossed while the tide rises. A walk is the list of squares stood
// on, the first being where it starts.
import { grid, turnBoard } from 'zolvery';

export const N = 6;
export const TOP = 6;
/** Steps between two rises of the tide. */
export const EVERY = 3;
export const g = grid(N);
export const NEAR = g.cells.map((i) => g.neighbors(i));

export interface Sandbar {
  heights: number[];
  /** What the shell on each square is worth, or 0. */
  shells: number[];
}

export interface Walk {
  /** Where the walker stands, or -1 before the start. */
  at: number;
  /** Steps taken since the start. */
  taken: number;
  tide: number;
  /** Shells still lying on the sand. */
  left: number[];
  score: number;
  found: number;
}

/**
 * The tide once `taken` steps are done. It rises after every `EVERY` steps,
 * and a square at or below it can no longer be entered.
 */
export const tideAfter = (taken: number) => Math.floor(taken / EVERY);
/** Steps until the tide rises again. */
export const untilRise = (taken: number) => EVERY - (taken % EVERY);
/** How many more steps a square of this height can still be entered on. */
export const stepsLeft = (height: number, taken: number) => Math.max(0, height * EVERY - taken);

export function walk(bar: Sandbar, path: readonly number[]): Walk {
  const left = bar.shells.slice();
  let score = 0;
  let found = 0;
  for (const i of path) {
    if (!left[i]) continue;
    score += left[i];
    found++;
    left[i] = 0;
  }
  const taken = Math.max(0, path.length - 1);
  return {
    at: path.length ? path[path.length - 1] : -1,
    taken,
    tide: tideAfter(taken),
    left,
    score,
    found,
  };
}

/** Squares the walker may enter next. */
export function ahead(bar: Sandbar, path: readonly number[]): number[] {
  if (!path.length) return g.cells.slice();
  const tide = tideAfter(path.length - 1);
  return NEAR[path[path.length - 1]].filter((i) => bar.heights[i] > tide);
}

export function problem(bar: Sandbar, path: readonly number[], to: unknown): string {
  if (!g.isCell(to)) return 'Pick a square';
  if (!path.length) return '';
  const at = path[path.length - 1];
  if (!NEAR[at].includes(to)) return 'Step to a square beside you';
  return bar.heights[to] > tideAfter(path.length - 1) ? '' : 'The tide has that square';
}

/**
 * Heads for the best shell beside the walker, starting on the best of all.
 * Ties go to lower sand, then to sand with more to gather around it.
 */
export function grab(bar: Sandbar, from: readonly number[] = []): number[] {
  const path = from.slice();
  const left = walk(bar, path).left;
  const pull = (i: number) =>
    (left[i] * 10 - bar.heights[i]) * 100 + NEAR[i].reduce((sum, j) => sum + left[j], 0);
  for (;;) {
    const open = ahead(bar, path);
    if (!open.length) return path;
    let pick = open[0];
    for (const i of open) if (pull(i) > pull(pick)) pick = i;
    left[pick] = 0;
    path.push(pick);
  }
}

const ALPHABET = '0123456789abcdefghijklmnopqrstuvwxyz';

/** `heights shells par walk`, a character per square and per step. */
export function write(bar: Sandbar, par: number, best: readonly number[]): string {
  return `${bar.heights.join('')} ${bar.shells.join('')} ${par} ${best.map((i) => ALPHABET[i]).join('')}`;
}

export function read(text: unknown, way = 0): Sandbar & { par: number; best: number[] } {
  const m =
    typeof text === 'string' &&
    /^([1-6]{36}) ([0-5]{36}) (\d{1,3}) ([0-9a-z]{1,19})$/.exec(text.trim());
  if (!m) throw new Error('A sandbar is 36 heights, 36 shells, a par, and a walk');
  const turn = (s: string) => turnBoard([...s].map(Number), N, N, way);
  const to = g.fill(0);
  turnBoard(g.cells, N, N, way).forEach((from, i) => {
    to[from] = i;
  });
  const bar = { heights: turn(m[1]), shells: turn(m[2]) };
  const best: number[] = [];
  for (const c of m[4]) {
    const i = to[ALPHABET.indexOf(c)];
    if (problem(bar, best, i)) throw new Error('The walk of a sandbar must keep to dry sand');
    best.push(i);
  }
  return { ...bar, par: Number(m[3]), best };
}
