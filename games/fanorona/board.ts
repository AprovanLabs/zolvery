import { ALL_DIRS, type LineBoard, lineBoard, type Result, refuse, type Seat } from 'zolvery';

export const WIDTHS: Record<string, number> = { small: 5, full: 9 };
/** Moves in a row without a capture that end the game in a draw. */
export const QUIET_LIMIT = 40;

export interface Shape {
  g: LineBoard;
  /** The next point from each point in each of eight directions, or -1. */
  next: Int16Array;
  /** Worth of standing on each point. */
  worth: number[];
}

function make(cols: number): Shape {
  const g = lineBoard(5, cols, 'crossed');
  const next = new Int16Array(g.size * 8);
  for (const i of g.cells) for (let d = 0; d < 8; d++) next[i * 8 + d] = g.step(i, ALL_DIRS[d]);
  const worth = g.cells.map((i) => {
    const links = g.neighbors(i).length;
    const r = Math.abs(g.row(i) - 2);
    const c = Math.abs(g.col(i) - (cols - 1) / 2);
    return links * 3 - r * 3 - c * 2;
  });
  return { g, next, worth };
}
const SHAPES: Record<number, Shape> = { 5: make(5), 9: make(9) };
export const shape = (cols: number) => SHAPES[cols];

/** One step. `take` is 'a' for approach, 'w' for withdrawal, or '' for a plain move. */
export interface Step {
  from: number;
  to: number;
  take: '' | 'a' | 'w';
}

export interface Play extends Step {
  dir: number;
  taken: number[];
}

/** A capturing sequence under way. */
export interface Chain {
  path: number[];
  dir: number;
}

export interface State {
  cols: number;
  /** 0 empty, 1 for seat 0, 2 for seat 1. */
  board: number[];
  turn: Seat;
  chain: Chain | null;
  /** The latest turn so far. */
  path: number[];
  taken: number[];
  quiet: number;
  seen: string[];
  over: '' | 'taken' | 'stuck' | 'quiet' | 'repeat';
}

export function start(cols: number): State {
  const { g } = shape(cols);
  const mid = (cols - 1) / 2;
  const board = g.fill((_, r, c) => {
    if (r < 2) return 2;
    if (r > 2) return 1;
    if (c === mid) return 0;
    return (c < mid ? c : c - 1) % 2 ? 1 : 2;
  });
  return { cols, board, turn: 0, chain: null, path: [], taken: [], quiet: 0, seen: [], over: '' };
}

type Cells = number[] | Int8Array;

function line(next: Int16Array, b: Cells, i: number, d: number, foe: number) {
  const out: number[] = [];
  for (let j = i; j >= 0 && b[j] === foe; j = next[j * 8 + d]) out.push(j);
  return out;
}

/** Captures the piece on `from` can make. */
export function captures(
  next: Int16Array,
  b: Cells,
  from: number,
  chain: Chain | null,
  out: Play[],
) {
  const foe = 3 - b[from];
  for (let d = 0; d < 8; d++) {
    const to = next[from * 8 + d];
    if (to < 0 || b[to]) continue;
    if (chain && (d === chain.dir || chain.path.includes(to))) continue;
    const ahead = next[to * 8 + d];
    if (ahead >= 0 && b[ahead] === foe)
      out.push({ from, to, take: 'a', dir: d, taken: line(next, b, ahead, d, foe) });
    const back = (d + 4) & 7;
    const behind = next[from * 8 + back];
    if (behind >= 0 && b[behind] === foe)
      out.push({ from, to, take: 'w', dir: d, taken: line(next, b, behind, back, foe) });
  }
  return out;
}

export function legal(sh: Shape, b: Cells, seat: Seat, chain: Chain | null = null): Play[] {
  const { next } = sh;
  if (chain) return captures(next, b, chain.path[chain.path.length - 1], chain, []);
  const me = seat + 1;
  const out: Play[] = [];
  for (let i = 0; i < b.length; i++) if (b[i] === me) captures(next, b, i, null, out);
  if (out.length) return out;
  for (let i = 0; i < b.length; i++) {
    if (b[i] !== me) continue;
    for (let d = 0; d < 8; d++) {
      const to = next[i * 8 + d];
      if (to >= 0 && !b[to]) out.push({ from: i, to, take: '', dir: d, taken: [] });
    }
  }
  return out;
}

export function apply(b: Cells, m: Play) {
  b[m.to] = b[m.from];
  b[m.from] = 0;
  for (let k = 0; k < m.taken.length; k++) b[m.taken[k]] = 0;
  return b;
}

export const keyOf = (b: ArrayLike<number>, turn: Seat) =>
  `${turn}${Array.prototype.join.call(b, '')}`;

function finish(s: State, captured: boolean) {
  s.chain = null;
  s.turn = 1 - s.turn;
  if (!s.board.includes(s.turn + 1)) {
    s.over = 'taken';
    return;
  }
  if (!legal(shape(s.cols), s.board, s.turn).length) {
    s.over = 'stuck';
    return;
  }
  const key = keyOf(s.board, s.turn);
  if (captured) {
    s.quiet = 0;
    s.seen = [key];
    return;
  }
  s.quiet++;
  s.seen.push(key);
  if (s.seen.filter((k) => k === key).length >= 3) s.over = 'repeat';
  else if (s.quiet >= QUIET_LIMIT) s.over = 'quiet';
}

export function step(s: State, m: Step) {
  const sh = shape(s.cols);
  if (!m || typeof m !== 'object' || !sh.g.isCell(m.from) || !sh.g.isCell(m.to))
    refuse('Pick a piece and where it goes');
  const list = legal(sh, s.board, s.turn, s.chain);
  const here = list.filter((x) => x.from === m.from && x.to === m.to);
  if (!here.length) {
    if (s.chain) refuse('Keep capturing with the same piece, or end your turn');
    if (list[0].take) refuse('You must capture when you can');
    refuse('Move one step along a line to an empty point');
  }
  const pick = here.length === 1 ? here[0] : here.find((x) => x.take === m.take);
  if (!pick) refuse('Choose which pieces to capture');
  apply(s.board, pick);
  s.path = s.chain ? [...s.chain.path, pick.to] : [pick.from, pick.to];
  s.taken = s.chain ? [...s.taken, ...pick.taken] : pick.taken.slice();
  if (pick.take) {
    const chain = { path: s.path, dir: pick.dir };
    if (legal(sh, s.board, s.turn, chain).length) {
      s.chain = chain;
      return;
    }
  }
  finish(s, !!pick.take);
}

export function stop(s: State) {
  if (!s.chain) refuse('Make a move first');
  finish(s, true);
}

export function outcome(s: State): Result | null {
  if (!s.over) return null;
  if (s.over === 'taken') return { winners: [1 - s.turn], label: 'Captured every piece' };
  if (s.over === 'stuck') return { winners: [1 - s.turn], label: 'No moves left' };
  if (s.over === 'repeat') return { winners: [], label: 'Same position three times' };
  return { winners: [], label: 'No capture for 20 moves each' };
}
