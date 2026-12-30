// Reversi on eight by eight squares. Seat 0 plays disc 1 and seat 1 plays disc 2.
import { ALL_DIRS, grid } from 'zolvery';

export const G = grid(8);
export const EMPTY = 0;

/** Rays from each square that are long enough to trap a disc. */
const RAYS = G.fill((i) => ALL_DIRS.map((d) => G.ray(i, d)).filter((r) => r.length > 1));
export const AROUND = G.fill((i) => G.neighbors(i, ALL_DIRS));

export interface State {
  board: number[];
  turn: number;
  /** The latest placement and the discs it turned. */
  last: { seat: number; at: number; flipped: number[] } | null;
  /** The seat that had to pass after the latest move, or -1. */
  passed: number;
  over: boolean;
}

export function opening() {
  const b = G.fill(EMPTY);
  b[G.at(3, 3)] = 2;
  b[G.at(4, 4)] = 2;
  b[G.at(3, 4)] = 1;
  b[G.at(4, 3)] = 1;
  return b;
}

export const start = (board = opening(), turn = 0): State => ({
  board,
  turn,
  last: null,
  passed: -1,
  over: false,
});

/** The discs `seat` turns by playing at `at`. Empty when the move isn't allowed. */
export function flips(b: number[], at: number, seat: number): number[] {
  const out: number[] = [];
  if (b[at] !== EMPTY) return out;
  const me = seat + 1;
  const foe = 2 - seat;
  const rays = RAYS[at];
  for (let k = 0; k < rays.length; k++) {
    const r = rays[k];
    if (b[r[0]] !== foe) continue;
    let n = 1;
    while (n < r.length && b[r[n]] === foe) n++;
    if (n < r.length && b[r[n]] === me) for (let j = 0; j < n; j++) out.push(r[j]);
  }
  return out;
}

/** Whether `seat` may play at `at`. */
export function legal(b: number[], at: number, seat: number): boolean {
  if (b[at] !== EMPTY) return false;
  const me = seat + 1;
  const foe = 2 - seat;
  const rays = RAYS[at];
  for (let k = 0; k < rays.length; k++) {
    const r = rays[k];
    if (b[r[0]] !== foe) continue;
    let n = 1;
    while (n < r.length && b[r[n]] === foe) n++;
    if (n < r.length && b[r[n]] === me) return true;
  }
  return false;
}

export function moves(b: number[], seat: number): number[] {
  const out: number[] = [];
  for (let i = 0; i < 64; i++) if (b[i] === EMPTY && legal(b, i, seat)) out.push(i);
  return out;
}

export function canMove(b: number[], seat: number): boolean {
  for (let i = 0; i < 64; i++) if (b[i] === EMPTY && legal(b, i, seat)) return true;
  return false;
}

export function count(b: number[], seat: number) {
  let n = 0;
  for (let i = 0; i < 64; i++) if (b[i] === seat + 1) n++;
  return n;
}

/** Plays in place and returns the discs turned. */
export function place(b: number[], at: number, seat: number): number[] {
  const turned = flips(b, at, seat);
  b[at] = seat + 1;
  for (let i = 0; i < turned.length; i++) b[turned[i]] = seat + 1;
  return turned;
}

/** Plays a legal move, passing over a seat that can't answer. */
export function advance(s: State, at: number) {
  const seat = s.turn;
  s.last = { seat, at, flipped: place(s.board, at, seat) };
  s.passed = -1;
  if (canMove(s.board, 1 - seat)) s.turn = 1 - seat;
  else if (canMove(s.board, seat)) s.passed = 1 - seat;
  else s.over = true;
}
