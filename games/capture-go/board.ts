import { type GridShape, grid, type Result, refuse, type Seat } from 'zolvery';

export const BLACK = 1;
export const WHITE = 2;
export const SIZES: Record<string, number> = { small: 7, large: 9 };
export const GOALS: Record<string, number> = { one: 1, three: 3, five: 5 };

export interface Shape {
  g: GridShape;
  /** Neighbors of each point. */
  near: number[][];
  /** How far each point is from the edge, capped at 3. */
  edge: number[];
}

function make(n: number): Shape {
  const g = grid(n);
  return {
    g,
    near: g.cells.map((i) => g.neighbors(i)),
    edge: g.cells.map((i) => {
      const r = g.row(i);
      const c = g.col(i);
      return Math.min(3, r, c, n - 1 - r, n - 1 - c);
    }),
  };
}
const SHAPES: Record<number, Shape> = { 7: make(7), 9: make(9) };
export const shape = (n: number) => SHAPES[n];

export interface State {
  size: number;
  /** Captures needed to win. */
  goal: number;
  /** 0 empty, 1 black (seat 0), 2 white (seat 1). */
  board: number[];
  turn: Seat;
  /** Stones each seat has captured. */
  taken: number[];
  /** The point the ko rule forbids now, or -1. */
  ko: number;
  last: number;
  /** Points emptied by the latest move. */
  lost: number[];
  passes: number;
  moves: number;
}

/** Longest game before the captures so far decide it. */
export const limit = (size: number) => size * size * 2;

export function start(size: number, goal: number, cross: boolean): State {
  const { g } = shape(size);
  const board = g.fill(0);
  if (cross) {
    const m = (size - 1) / 2;
    board[g.at(m - 1, m - 1)] = BLACK;
    board[g.at(m, m)] = BLACK;
    board[g.at(m - 1, m)] = WHITE;
    board[g.at(m, m - 1)] = WHITE;
  }
  return {
    size,
    goal,
    board,
    turn: 0,
    taken: [0, 0],
    ko: -1,
    last: -1,
    lost: [],
    passes: 0,
    moves: 0,
  };
}

// Scratch space for scanning groups.
const seen = new Int32Array(81);
const stack = new Int32Array(81);
const found = new Int32Array(81);
let stamp = 0;
let count = 0;

/** Scans the group at `i`. Returns its liberties, stopping early at `most`. */
export function liberties(near: number[][], b: ArrayLike<number>, i: number, most = 99): number {
  const color = b[i];
  stamp++;
  seen[i] = stamp;
  stack[0] = i;
  let top = 1;
  let libs = 0;
  count = 0;
  while (top) {
    const p = stack[--top];
    found[count++] = p;
    const ns = near[p];
    for (let k = 0; k < ns.length; k++) {
      const q = ns[k];
      if (seen[q] === stamp) continue;
      seen[q] = stamp;
      const v = b[q];
      if (v === color) stack[top++] = q;
      else if (v === 0 && ++libs >= most) return libs;
    }
  }
  return libs;
}

/** The stones joined to `i` and their liberties. */
export function group(near: number[][], b: ArrayLike<number>, i: number) {
  liberties(near, b, i);
  const stones: number[] = [];
  const libs: number[] = [];
  for (let k = 0; k < count; k++) stones.push(found[k]);
  stamp++;
  for (const p of stones)
    for (const q of near[p])
      if (b[q] === 0 && seen[q] !== stamp) {
        seen[q] = stamp;
        libs.push(q);
      }
  return { stones, libs };
}

/**
 * Puts a stone down and removes what it captures, adding those points to `out`.
 * Returns false and leaves the board alone when the stone would have no liberty.
 */
export function put(
  near: number[][],
  b: number[] | Int8Array,
  i: number,
  color: number,
  out: number[],
): boolean {
  b[i] = color;
  const foe = 3 - color;
  const ns = near[i];
  const from = out.length;
  for (let k = 0; k < ns.length; k++) {
    const q = ns[k];
    if (b[q] === foe && liberties(near, b, q, 1) === 0)
      for (let j = 0; j < count; j++) {
        b[found[j]] = 0;
        out.push(found[j]);
      }
  }
  if (out.length === from && liberties(near, b, i, 1) === 0) {
    b[i] = 0;
    return false;
  }
  return true;
}

/** The point the ko rule forbids after a move that captured `lost`. */
export function koAfter(near: number[][], b: ArrayLike<number>, i: number, lost: number[]) {
  if (lost.length !== 1) return -1;
  return liberties(near, b, i) === 1 && count === 1 ? lost[0] : -1;
}

export function legal(s: State, i: number) {
  if (s.board[i] || i === s.ko) return false;
  return put(shape(s.size).near, s.board.slice(), i, s.turn + 1, []);
}

export function place(s: State, i: number) {
  const { g, near } = shape(s.size);
  if (!g.isCell(i)) refuse('Pick a point on the board');
  if (s.board[i]) refuse('That point is taken');
  if (i === s.ko) refuse('Play elsewhere before taking that stone back');
  const lost: number[] = [];
  if (!put(near, s.board, i, s.turn + 1, lost)) refuse('That stone would have no liberties');
  s.taken[s.turn] += lost.length;
  s.ko = koAfter(near, s.board, i, lost);
  s.last = i;
  s.lost = lost;
  s.passes = 0;
  s.moves++;
  s.turn = 1 - s.turn;
}

export function pass(s: State) {
  s.ko = -1;
  s.last = -1;
  s.lost = [];
  s.passes++;
  s.moves++;
  s.turn = 1 - s.turn;
}

export function outcome(s: State): Result | null {
  const [a, b] = s.taken;
  const stones = (n: number) => `${n} stone${n === 1 ? '' : 's'}`;
  if (a >= s.goal || b >= s.goal)
    return { winners: [a >= s.goal ? 0 : 1], label: `Captured ${stones(Math.max(a, b))}` };
  if (s.passes < 2 && s.moves < limit(s.size)) return null;
  if (a === b) return { winners: [], label: a ? 'Even captures' : 'Nothing captured' };
  return {
    winners: [a > b ? 0 : 1],
    label: `More captures, ${Math.max(a, b)} to ${Math.min(a, b)}`,
  };
}
