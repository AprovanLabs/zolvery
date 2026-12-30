import { type GridShape, grid, type Random, type Result, refuse, type Seat } from 'zolvery';

export const BLACK = 1;
export const WHITE = 2;
export const SIZES: Record<string, number> = { small: 13, classic: 15 };
/** Stones the opener sets out before the other player picks a color. */
export const OPENING = 3;

const SHAPES: Record<number, GridShape> = { 13: grid(13), 15: grid(15) };
export const shape = (n: number) => SHAPES[n];
export const center = (n: number) => (n * n - 1) / 2;

// Openings that give neither color much of an edge: white's stone and black's
// second, counted in rows and columns from the center.
export const OPENINGS = [
  [0, 1, 1, 0],
  [0, 1, 1, 2],
  [0, 1, 0, -1],
  [0, 1, 2, -1],
  [1, 1, 0, 1],
  [1, 1, 1, 2],
  [1, 1, -1, -1],
];

export function turned(n: number, r: number, c: number, way: number) {
  let y = way & 4 ? c : r;
  let x = way & 4 ? r : c;
  if (way & 1) y = -y;
  if (way & 2) x = -x;
  return center(n) + y * n + x;
}

export interface State {
  size: number;
  /** 0 empty, 1 black, 2 white. */
  board: number[];
  /** The seat that starts. */
  opener: Seat;
  /** The seat playing black. */
  black: Seat;
  /** `set` while the opener places three stones, `pick` while the other chooses a color. */
  swap: 'set' | 'pick' | null;
  moves: number;
  last: number;
  line: number[];
}

/** `dealt` sets out an even opening, `swap` has the opener set one, `free` starts empty. */
export function start(size: number, opener: Seat, opening: string, random: Random): State {
  const s: State = {
    size,
    board: shape(size).fill(0),
    opener,
    black: opener,
    swap: opening === 'free' ? null : 'set',
    moves: 0,
    last: -1,
    line: [],
  };
  if (opening === 'dealt') {
    const [r1, c1, r2, c2] = random.pick(OPENINGS);
    const way = random.int(0, 7);
    for (const i of [center(size), turned(size, r1, c1, way), turned(size, r2, c2, way)])
      place(s, i);
  }
  return s;
}

export const stone = (s: State) => (s.moves % 2 ? WHITE : BLACK);
export const seatOf = (s: State, color: number): Seat => (color === BLACK ? s.black : 1 - s.black);
export const colorOf = (s: State, seat: Seat) => (seat === s.black ? BLACK : WHITE);
export const mover = (s: State): Seat =>
  s.swap === 'set' ? s.opener : s.swap === 'pick' ? 1 - s.opener : seatOf(s, stone(s));
export const over = (s: State) => s.line.length > 0 || s.moves === s.size * s.size;

export function place(s: State, i: unknown) {
  const g = shape(s.size);
  if (s.swap === 'pick') refuse('Choose a color first');
  if (!g.isCell(i)) refuse('Pick a point on the board');
  if (s.board[i]) refuse('That point is taken');
  s.board[i] = stone(s);
  s.moves++;
  s.last = i;
  if (s.swap === 'set' && s.moves === OPENING) s.swap = 'pick';
  const run = g.run(s.board, i);
  if (run.length >= 5) s.line = run;
}

/** The second player takes a color after the opening. */
export function take(s: State, color: unknown) {
  if (s.swap !== 'pick') refuse('Colors are already chosen');
  if (color !== BLACK && color !== WHITE) refuse('Choose black or white');
  s.black = color === BLACK ? 1 - s.opener : s.opener;
  s.swap = null;
}

export function outcome(s: State): Result | null {
  if (s.line.length) return { winners: [seatOf(s, s.board[s.line[0]])] };
  if (s.moves === s.size * s.size) return { winners: [], label: 'The board is full' };
  return null;
}
