import { ALL_DIRS, grid, type Random, type Result, refuse, type Seat } from 'zolvery';

export const SIZE = 5;
export const g = grid(SIZE);
/** The level that wins. */
export const TOP = 4;

/** The squares touching each square. */
export const NEAR: number[][] = g.cells.map((i) => g.neighbors(i, ALL_DIRS));

/**
 * Where the first player's pieces start. The second player's mirror them
 * through the center. Each pair tested close to even in bot play.
 */
export const OPENINGS: readonly (readonly [number, number])[] = [
  [15, 19],
  [17, 19],
  [15, 23],
  [16, 24],
  [18, 22],
  [21, 24],
  [22, 24],
];

export interface Move {
  from: number;
  to: number;
}

export interface State {
  /** The level of every square. */
  levels: number[];
  /** Where the pieces stand: the first two belong to seat 0, the last two to seat 1. */
  pieces: number[];
  turn: Seat;
  made: number;
  last: (Move & { seat: Seat }) | null;
  winner: Seat | null;
}

export const owner = (k: number): Seat => k >> 1;

export function start(random: Random): State {
  const [a, b] = random.pick(OPENINGS);
  const mirror = random.next() < 0.5;
  const at = (i: number) => (mirror ? g.at(g.row(i), SIZE - 1 - g.col(i)) : i);
  const mine = [at(a), at(b)];
  return {
    levels: g.fill(0),
    pieces: [...mine, ...mine.map((i) => g.size - 1 - i)],
    turn: 0,
    made: 0,
    last: null,
    winner: null,
  };
}

export const canClimb = (levels: ArrayLike<number>, from: number, to: number) =>
  levels[to] <= levels[from] + 1;

export function movesOf(s: State, seat: Seat = s.turn): Move[] {
  const out: Move[] = [];
  for (let k = seat * 2; k < seat * 2 + 2; k++) {
    const from = s.pieces[k];
    for (const to of NEAR[from])
      if (!s.pieces.includes(to) && canClimb(s.levels, from, to)) out.push({ from, to });
  }
  return out;
}

export function step(s: State, seat: Seat, move: unknown) {
  const { from, to } = (move ?? {}) as Move;
  if (!g.isCell(from) || !g.isCell(to)) refuse('Pick a piece and where it goes');
  const k = s.pieces.indexOf(from);
  if (k < 0 || owner(k) !== seat) refuse('Move one of your own pieces');
  if (!NEAR[from].includes(to)) refuse('Move one square in any direction');
  if (s.pieces.includes(to)) refuse('That square is taken');
  if (!canClimb(s.levels, from, to)) refuse('You can climb only one level at a time');
  s.pieces = s.pieces.map((p, i) => (i === k ? to : p));
  s.levels = s.levels.map((v, i) => (i === from ? v + 1 : v));
  s.made++;
  s.last = { from, to, seat };
  if (s.levels[to] === TOP) s.winner = seat;
  else if (!movesOf(s, 1 - seat).length) s.winner = seat;
  else s.turn = 1 - seat;
}

export const reachedTop = (s: State) => !!s.last && s.levels[s.last.to] === TOP;

export function outcome(s: State): Result | null {
  return s.winner === null ? null : { winners: [s.winner] };
}
