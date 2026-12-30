// English draughts (American checkers). Seat 0 starts at the bottom and moves up.
import { type Dir, grid } from 'zolvery';

export const G = grid(8);
export const EMPTY = 0;
/** Plies without a capture or a move by an uncrowned piece that end in a draw. */
export const QUIET_LIMIT = 80;

export const man = (seat: number) => seat * 2 + 1;
export const king = (seat: number) => seat * 2 + 2;
export const owner = (p: number) => (p === EMPTY ? -1 : (p - 1) >> 1);
export const isKing = (p: number) => p !== EMPTY && (p & 1) === 0;

/** The 32 squares in play. */
export const SQUARES = G.cells.filter(G.dark);

// Up-left, up-right, down-left, down-right.
const DIRS: Dir[] = [
  [-1, -1],
  [-1, 1],
  [1, -1],
  [1, 1],
];
const STEP = G.fill((i) => DIRS.map((d) => G.step(i, d)));
const JUMP = G.fill((i) => DIRS.map((d) => G.step(i, d, 2)));
// The range of directions each piece may take.
const FIRST = [0, 0, 0, 2, 0];
const END = [0, 2, 4, 4, 4];

export const crowns = (p: number, to: number) => (p === 1 ? to < 8 : p === 3 && to >= 56);

export interface Play {
  /** The starting square, then every square landed on. */
  path: number[];
  taken: number[];
}

export interface State {
  board: number[];
  turn: number;
  /** Path of the latest move. */
  last: number[];
  /** Plies since the last capture or move by an uncrowned piece. */
  quiet: number;
  /** Positions since then, for threefold repetition. */
  seen: string[];
  over: 'win' | 'repeat' | 'quiet' | null;
}

export const opening = () =>
  G.fill((i, r) => (!G.dark(i) ? EMPTY : r < 3 ? man(1) : r > 4 ? man(0) : EMPTY));

export function positionKey(board: number[], turn: number) {
  let key = String(turn);
  for (let k = 0; k < 32; k++) key += board[SQUARES[k]];
  return key;
}

function jumps(board: number[], sq: number, p: number, play: Play, out: Play[]) {
  const foe = p < 3 ? 3 : 1;
  let more = false;
  for (let d = FIRST[p]; d < END[p]; d++) {
    const to = JUMP[sq][d];
    if (to < 0 || board[to] !== EMPTY) continue;
    const mid = STEP[sq][d];
    const victim = board[mid];
    if ((victim !== foe && victim !== foe + 1) || play.taken.includes(mid)) continue;
    more = true;
    play.path.push(to);
    play.taken.push(mid);
    if (crowns(p, to)) out.push({ path: play.path.slice(), taken: play.taken.slice() });
    else jumps(board, to, p, play, out);
    play.path.pop();
    play.taken.pop();
  }
  if (!more && play.taken.length) out.push({ path: play.path.slice(), taken: play.taken.slice() });
}

/** Every capture open to `seat`. */
export function captures(board: number[], seat: number): Play[] {
  const out: Play[] = [];
  const m = seat * 2 + 1;
  const foe = 4 - m;
  for (let k = 0; k < 32; k++) {
    const sq = SQUARES[k];
    const p = board[sq];
    if (p !== m && p !== m + 1) continue;
    for (let d = FIRST[p]; d < END[p]; d++) {
      const to = JUMP[sq][d];
      if (to < 0 || board[to] !== EMPTY) continue;
      const v = board[STEP[sq][d]];
      if (v !== foe && v !== foe + 1) continue;
      // The starting square is free while the piece is on its way.
      board[sq] = EMPTY;
      jumps(board, sq, p, { path: [sq], taken: [] }, out);
      board[sq] = p;
      break;
    }
  }
  return out;
}

/** Every legal move for `seat`. Captures are compulsory. */
export function legalMoves(board: number[], seat: number): Play[] {
  const out = captures(board, seat);
  if (out.length) return out;
  const m = seat * 2 + 1;
  for (let k = 0; k < 32; k++) {
    const sq = SQUARES[k];
    const p = board[sq];
    if (p !== m && p !== m + 1) continue;
    for (let d = FIRST[p]; d < END[p]; d++) {
      const to = STEP[sq][d];
      if (to >= 0 && board[to] === EMPTY) out.push({ path: [sq, to], taken: [] });
    }
  }
  return out;
}

/** Whether `seat` has any legal move. */
export function canMove(board: number[], seat: number): boolean {
  const m = seat * 2 + 1;
  const foe = 4 - m;
  for (let k = 0; k < 32; k++) {
    const sq = SQUARES[k];
    const p = board[sq];
    if (p !== m && p !== m + 1) continue;
    for (let d = FIRST[p]; d < END[p]; d++) {
      const to = STEP[sq][d];
      if (to < 0) continue;
      const v = board[to];
      if (v === EMPTY) return true;
      const far = JUMP[sq][d];
      if (far >= 0 && board[far] === EMPTY && (v === foe || v === foe + 1)) return true;
    }
  }
  return false;
}

export function apply(board: number[], play: Play) {
  const from = play.path[0];
  const to = play.path[play.path.length - 1];
  const p = board[from];
  board[from] = EMPTY;
  for (let i = 0; i < play.taken.length; i++) board[play.taken[i]] = EMPTY;
  board[to] = crowns(p, to) ? p + 1 : p;
  return board;
}

export const samePath = (a: readonly unknown[], b: readonly number[]) =>
  a.length === b.length && b.every((sq, i) => a[i] === sq);

export function count(board: number[], seat: number) {
  let n = 0;
  for (const sq of SQUARES) if (owner(board[sq]) === seat) n++;
  return n;
}

export function start(board = opening(), turn = 0): State {
  return { board, turn, last: [], quiet: 0, seen: [positionKey(board, turn)], over: null };
}

/** Plays a legal move in place and settles the result. */
export function advance(s: State, play: Play) {
  const seat = s.turn;
  const progress = play.taken.length > 0 || !isKing(s.board[play.path[0]]);
  apply(s.board, play);
  s.last = play.path.slice();
  const key = positionKey(s.board, 1 - seat);
  if (progress) {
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
