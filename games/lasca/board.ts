// Lasca. Seat 0 starts at the bottom and moves up. Each square holds a column,
// listed from the bottom piece to the commander on top.
import { type Dir, grid } from 'zolvery';

export const G = grid(7);
/** Plies without a capture or a move by a soldier that end in a draw. */
export const QUIET_LIMIT = 60;

export const soldier = (seat: number) => seat;
export const officer = (seat: number) => seat + 2;
export const owner = (p: number) => p & 1;
export const isOfficer = (p: number) => p >= 2;
export const top = (col: readonly number[]) => col[col.length - 1];
/** The seat that commands a column, or -1 for an empty square. */
export const side = (col: readonly number[]) => (col.length ? col[col.length - 1] & 1 : -1);

export const SQUARES = G.cells.filter((i) => i % 2 === 0);

// Up-left, up-right, down-left, down-right.
const DIRS: Dir[] = [
  [-1, -1],
  [-1, 1],
  [1, -1],
  [1, 1],
];
const STEP = G.fill((i) => DIRS.map((d) => G.step(i, d)));
const JUMP = G.fill((i) => DIRS.map((d) => G.step(i, d, 2)));
const FIRST = [0, 2, 0, 0];
const END = [2, 4, 4, 4];

export const promotes = (p: number, to: number) => (p === 0 ? to < 7 : p === 1 && to >= 42);

export type Cells = number[][];

export interface Play {
  /** The starting square, then every square landed on. */
  path: number[];
  taken: number[];
}

export interface State {
  board: Cells;
  turn: number;
  last: number[];
  /** Pieces taken and freed by the latest move. */
  took: number;
  freed: number;
  promoted: boolean;
  quiet: number;
  seen: string[];
  over: 'win' | 'repeat' | 'quiet' | null;
}

export const opening = (): Cells =>
  G.fill((i, r) => (i % 2 ? [] : r < 3 ? [soldier(1)] : r > 3 ? [soldier(0)] : []));

export function positionKey(b: Cells, turn: number) {
  let key = String(turn);
  for (let k = 0; k < 25; k++) key += `,${b[SQUARES[k]].join('')}`;
  return key;
}

function chain(b: Cells, from: number, sq: number, p: number, play: Play, out: Play[]) {
  let more = false;
  for (let d = FIRST[p]; d < END[p]; d++) {
    const to = JUMP[sq][d];
    if (to < 0 || (to !== from && b[to].length)) continue;
    const mid = STEP[sq][d];
    if (side(b[mid]) !== 1 - (p & 1) || play.taken.includes(mid)) continue;
    more = true;
    play.path.push(to);
    play.taken.push(mid);
    chain(b, from, to, p, play, out);
    play.path.pop();
    play.taken.pop();
  }
  if (!more && play.taken.length) out.push({ path: play.path.slice(), taken: play.taken.slice() });
}

export function captures(b: Cells, seat: number): Play[] {
  const out: Play[] = [];
  for (let k = 0; k < 25; k++) {
    const sq = SQUARES[k];
    const col = b[sq];
    if (!col.length) continue;
    const p = col[col.length - 1];
    if ((p & 1) !== seat) continue;
    for (let d = FIRST[p]; d < END[p]; d++) {
      const to = JUMP[sq][d];
      if (to < 0 || b[to].length || side(b[STEP[sq][d]]) !== 1 - seat) continue;
      chain(b, sq, sq, p, { path: [sq], taken: [] }, out);
      break;
    }
  }
  return out;
}

/** Every legal move for `seat`. Captures are compulsory. */
export function legalMoves(b: Cells, seat: number): Play[] {
  const out = captures(b, seat);
  if (out.length) return out;
  for (let k = 0; k < 25; k++) {
    const sq = SQUARES[k];
    const col = b[sq];
    if (!col.length) continue;
    const p = col[col.length - 1];
    if ((p & 1) !== seat) continue;
    for (let d = FIRST[p]; d < END[p]; d++) {
      const to = STEP[sq][d];
      if (to >= 0 && !b[to].length) out.push({ path: [sq, to], taken: [] });
    }
  }
  return out;
}

export function canMove(b: Cells, seat: number) {
  for (let k = 0; k < 25; k++) {
    const sq = SQUARES[k];
    const col = b[sq];
    if (!col.length) continue;
    const p = col[col.length - 1];
    if ((p & 1) !== seat) continue;
    for (let d = FIRST[p]; d < END[p]; d++) {
      const to = STEP[sq][d];
      if (to < 0) continue;
      if (!b[to].length) return true;
      const far = JUMP[sq][d];
      if (far >= 0 && !b[far].length && side(b[to]) !== seat) return true;
    }
  }
  return false;
}

const NONE: number[] = [];

/** Plays a move on `b` in place. Columns themselves are replaced, never changed. */
export function apply(b: Cells, play: Play, promote = true) {
  const from = play.path[0];
  const to = play.path[play.path.length - 1];
  let col = b[from];
  b[from] = NONE;
  if (play.taken.length) {
    const under: number[] = [];
    for (let i = 0; i < play.taken.length; i++) {
      const v = b[play.taken[i]];
      under.unshift(v[v.length - 1]);
      b[play.taken[i]] = v.length > 1 ? v.slice(0, -1) : NONE;
    }
    col = under.concat(col);
  }
  const p = col[col.length - 1];
  if (promote && promotes(p, to)) {
    col = col.slice();
    col[col.length - 1] = p + 2;
  }
  b[to] = col;
  return b;
}

export const samePath = (a: readonly unknown[], b: readonly number[]) =>
  a.length === b.length && b.every((sq, i) => a[i] === sq);

/** Pieces of `seat` that are free, and those held prisoner. */
export function tally(b: Cells, seat: number) {
  let free = 0;
  let held = 0;
  for (const sq of SQUARES) {
    const col = b[sq];
    for (const p of col)
      if (owner(p) === seat) {
        if (side(col) === seat) free++;
        else held++;
      }
  }
  return { free, held };
}

export function start(board = opening(), turn = 0): State {
  return {
    board,
    turn,
    last: [],
    took: 0,
    freed: 0,
    promoted: false,
    quiet: 0,
    seen: [positionKey(board, turn)],
    over: null,
  };
}

export function advance(s: State, play: Play) {
  const seat = s.turn;
  const p = top(s.board[play.path[0]]);
  const to = play.path[play.path.length - 1];
  apply(s.board, play);
  s.last = play.path.slice();
  s.took = play.taken.length;
  s.freed = 0;
  for (const v of play.taken) if (side(s.board[v]) === seat) s.freed += s.board[v].length;
  s.promoted = promotes(p, to);
  const key = positionKey(s.board, 1 - seat);
  if (play.taken.length || !isOfficer(p)) {
    s.quiet = 0;
    s.seen = [key];
  } else {
    s.quiet++;
    s.seen.push(key);
  }
  if (!canMove(s.board, 1 - seat)) s.over = 'win';
  else if (s.seen.filter((k) => k === key).length >= 3) s.over = 'repeat';
  else if (s.quiet >= QUIET_LIMIT) s.over = 'quiet';
  else s.turn = 1 - seat;
}
