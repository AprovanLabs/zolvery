// Kōnane on eight by eight squares. Seat 0 plays stone 1 and seat 1 plays stone 2.
import { grid, ORTHO } from 'zolvery';

export const G = grid(8);
export const EMPTY = 0;

/** For each square, the jumps out of it as pairs of the square crossed and the landing. */
export const JUMPS = G.fill((i) => {
  const out: number[][] = [];
  for (const d of ORTHO) {
    if (G.step(i, d, 2) < 0) continue;
    const line: number[] = [];
    for (let k = 2; G.step(i, d, k) >= 0; k += 2) line.push(G.step(i, d, k - 1), G.step(i, d, k));
    out.push(line);
  }
  return out;
});

export interface Jump {
  from: number;
  to: number;
}

export interface State {
  board: number[];
  turn: number;
  /** Stones lifted to open the board, in order. */
  opened: number[];
  last: { from: number; to: number; taken: number[] } | null;
  /** True once the seat after `turn` has no jump. */
  over: boolean;
}

export const opening = () => G.fill((_, r, c) => ((r + c) % 2 === 0 ? 1 : 2));

export const start = (board = opening(), turn = 0, opened: number[] = []): State => ({
  board,
  turn,
  opened,
  last: null,
  over: false,
});

const FIRST = [G.at(3, 3), G.at(4, 4), G.at(0, 0), G.at(7, 7)];

/** Stones the seat to move may lift while the board is being opened. */
export function liftable(s: State): number[] {
  if (s.opened.length === 0) return FIRST.filter((i) => s.board[i] === 1);
  if (s.opened.length === 1) return G.neighbors(s.opened[0]).filter((i) => s.board[i] === 2);
  return [];
}

export function lift(s: State, at: number) {
  s.board[at] = EMPTY;
  s.opened.push(at);
  s.turn = 1 - s.turn;
}

export function jumps(b: number[], seat: number): Jump[] {
  const out: Jump[] = [];
  const me = seat + 1;
  const foe = 2 - seat;
  for (let i = 0; i < 64; i++) {
    if (b[i] !== me) continue;
    const lines = JUMPS[i];
    for (let k = 0; k < lines.length; k++) {
      const l = lines[k];
      for (let j = 0; j < l.length && b[l[j]] === foe && b[l[j + 1]] === EMPTY; j += 2)
        out.push({ from: i, to: l[j + 1] });
    }
  }
  return out;
}

function canJump(b: number[], seat: number): boolean {
  const me = seat + 1;
  const foe = 2 - seat;
  for (let i = 0; i < 64; i++) {
    if (b[i] !== me) continue;
    const lines = JUMPS[i];
    for (let k = 0; k < lines.length; k++)
      if (b[lines[k][0]] === foe && b[lines[k][1]] === EMPTY) return true;
  }
  return false;
}

/** The squares crossed and landed on along a straight jump. */
export function route({ from, to }: Jump): number[] {
  const step = Math.abs(to - from) < 8 ? Math.sign(to - from) : Math.sign(to - from) * 8;
  const out: number[] = [];
  for (let i = from + step; ; i += step) {
    out.push(i);
    if (i === to) return out;
  }
}

/** Plays a jump in place and returns the squares it emptied of stones. */
export function hop(b: number[], m: Jump): number[] {
  const path = route(m);
  const taken: number[] = [];
  for (let j = 0; j < path.length; j += 2) {
    b[path[j]] = EMPTY;
    taken.push(path[j]);
  }
  b[m.to] = b[m.from];
  b[m.from] = EMPTY;
  return taken;
}

export function advance(s: State, m: Jump) {
  s.last = { from: m.from, to: m.to, taken: hop(s.board, m) };
  if (canJump(s.board, 1 - s.turn)) s.turn = 1 - s.turn;
  else s.over = true;
}

export function count(b: number[], seat: number) {
  let n = 0;
  for (let i = 0; i < 64; i++) if (b[i] === seat + 1) n++;
  return n;
}
