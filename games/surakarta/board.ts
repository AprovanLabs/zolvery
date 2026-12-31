// The 6 by 6 board of Surakarta and the two looping circuits that run through it.
import { ALL_DIRS, lineBoard, type Result, refuse, type Seat } from 'zolvery';

export const g = lineBoard(6, 6, 'straight');

/**
 * Each circuit is 24 stops: four straight lines of six, joined by a loop at
 * every corner. Circuit 0 has the small loops and circuit 1 the large ones.
 */
export const CIRCUITS: number[][] = [1, 2].map((k) => {
  const far = 5 - k;
  const out: number[] = [];
  for (let i = 0; i < 6; i++) out.push(g.at(5 - i, k));
  for (let i = 0; i < 6; i++) out.push(g.at(k, i));
  for (let i = 0; i < 6; i++) out.push(g.at(i, far));
  for (let i = 0; i < 6; i++) out.push(g.at(far, 5 - i));
  return out;
});
/** Both circuits end to end. */
const FLAT = Int8Array.from([...CIRCUITS[0], ...CIRCUITS[1]]);
/** The stop after and before each one. */
const NEXT = new Int8Array(48);
const PREV = new Int8Array(48);
/** Up to two stops, counted through both circuits, for each point. */
const STOPS = new Int8Array(72).fill(-1);
for (let s = 0; s < 48; s++) {
  const base = s < 24 ? 0 : 24;
  NEXT[s] = base + ((s + 1) % 24);
  PREV[s] = base + ((s + 23) % 24);
  STOPS[FLAT[s] * 2 + (STOPS[FLAT[s] * 2] < 0 ? 0 : 1)] = s;
}

/** Every point one step away, diagonals too. */
export const NEAR: number[][] = g.cells.map((i) =>
  ALL_DIRS.map(([dr, dc]) => g.at(g.row(i) + dr, g.col(i) + dc)).filter((j) => j >= 0),
);
/** How many lines of a circuit cross each point. */
export const WORTH: number[] = g.cells.map((i) =>
  STOPS[i * 2] < 0 ? 0 : STOPS[i * 2 + 1] < 0 ? 1 : 2,
);

export type Cells = number[] | Int8Array;
/** The stop a capture leaves from and its signed length. */
export type Run = [stop: number, length: number];

export interface Move {
  from: number;
  to: number;
  /** Set on a capture. */
  run?: Run;
}

const along = (stop: number, by: number) => {
  const base = stop < 24 ? 0 : 24;
  return base + ((stop - base + by + 48) % 24);
};

/**
 * How far a capture runs from `stop` in direction `d`, or 0 when there is none.
 * A piece may cross the point it left.
 */
function reach(b: Cells, stop: number, d: number): number {
  const from = FLAT[stop];
  const foe = 3 - b[from];
  let at = stop;
  let looped = false;
  for (let n = 1; n < 24; n++) {
    if (d > 0) {
      at = NEXT[at];
      if (at % 6 === 0) looped = true;
    } else {
      if (at % 6 === 0) looped = true;
      at = PREV[at];
    }
    const c = FLAT[at];
    if (c === from || !b[c]) continue;
    return looped && b[c] === foe ? n : 0;
  }
  return 0;
}

/** The first point the piece on `from` can capture, or -1. */
export function firstPrey(b: Cells, from: number): number {
  for (let k = 0; k < 2; k++) {
    const stop = STOPS[from * 2 + k];
    if (stop < 0) break;
    for (let d = -1; d <= 1; d += 2) {
      const n = reach(b, stop, d);
      if (n) return FLAT[along(stop, n * d)];
    }
  }
  return -1;
}

/**
 * Follows every way out of `from` for the bot. Calls `prey` with each point it
 * can capture and returns how many empty points it covers beyond a loop.
 */
export function sweep(b: Cells, from: number, prey: (to: number) => void): number {
  const foe = 3 - b[from];
  let covered = 0;
  for (let k = 0; k < 2; k++) {
    const stop = STOPS[from * 2 + k];
    if (stop < 0) break;
    for (let d = -1; d <= 1; d += 2) {
      let at = stop;
      let looped = false;
      for (let n = 1; n < 24; n++) {
        if (d > 0) {
          at = NEXT[at];
          if (at % 6 === 0) looped = true;
        } else {
          if (at % 6 === 0) looped = true;
          at = PREV[at];
        }
        const c = FLAT[at];
        if (c !== from && b[c]) {
          if (looped && b[c] === foe) prey(c);
          break;
        }
        if (looped) covered++;
      }
    }
  }
  return covered;
}

/** The points a capture passes, with each loop between them written as `-1 - loop`. */
export function trailOf([stop, length]: Run): number[] {
  const d = length > 0 ? 1 : -1;
  const out = [FLAT[stop] as number];
  let at = stop;
  for (let n = 0; n < Math.abs(length); n++) {
    const next = along(at, d);
    const edge = d > 0 ? next : at;
    if (edge % 6 === 0) out.push(-1 - edge / 6);
    out.push(FLAT[next]);
    at = next;
  }
  return out;
}

/** Captures open to the piece on `from`, each by its shortest way. */
export function captures(b: Cells, from: number): Move[] {
  const out: Move[] = [];
  for (let k = 0; k < 2; k++) {
    const stop = STOPS[from * 2 + k];
    if (stop < 0) break;
    for (let d = -1; d <= 1; d += 2) {
      const n = reach(b, stop, d);
      if (!n) continue;
      const to = FLAT[along(stop, n * d)];
      const known = out.find((m) => m.to === to);
      if (!known) out.push({ from, to, run: [stop, n * d] });
      else if (n < Math.abs(known.run![1])) known.run = [stop, n * d];
    }
  }
  return out;
}

export function legal(b: Cells, seat: Seat): Move[] {
  const out: Move[] = [];
  for (let i = 0; i < 36; i++) if (b[i] === seat + 1) out.push(...captures(b, i));
  for (let i = 0; i < 36; i++)
    if (b[i] === seat + 1) for (const to of NEAR[i]) if (!b[to]) out.push({ from: i, to });
  return out;
}

export const PIECES = 12;
/** Captures that win the shorter game. */
export const QUICK = 6;
/** Moves in a row without a capture that end the game. */
export const QUIET_LIMIT = 40;

export interface State {
  /** 0 empty, 1 for seat 0, 2 for seat 1. */
  board: number[];
  turn: Seat;
  goal: number;
  /** Pieces each seat has captured. */
  taken: number[];
  last: Move | null;
  quiet: number;
  seen: string[];
  over: '' | 'taken' | 'stuck' | 'quiet' | 'repeat';
}

export const keyOf = (b: Cells, turn: number) => `${turn}${Array.prototype.join.call(b, '')}`;

export function start(goal = QUICK): State {
  const board = g.fill((_, r) => (r < 2 ? 2 : r > 3 ? 1 : 0));
  return { board, turn: 0, goal, taken: [0, 0], last: null, quiet: 0, seen: [], over: '' };
}

export function play(s: State, m: { from: number; to: number }) {
  if (!m || !g.isCell(m.from) || !g.isCell(m.to)) refuse('Pick a piece and where it goes');
  if (s.board[m.from] !== s.turn + 1) refuse('Pick one of your pieces');
  const found = s.board[m.to]
    ? captures(s.board, m.from).find((x) => x.to === m.to)
    : NEAR[m.from].includes(m.to)
      ? { from: m.from, to: m.to }
      : undefined;
  if (!found) refuse('That piece cannot move there');
  s.board[found.to] = s.board[found.from];
  s.board[found.from] = 0;
  s.last = found;
  if (found.run) {
    s.taken[s.turn]++;
    s.quiet = 0;
    s.seen = [];
    if (s.taken[s.turn] >= s.goal) s.over = 'taken';
  } else s.quiet++;
  s.turn = 1 - s.turn;
  if (s.over) return;
  const key = keyOf(s.board, s.turn);
  s.seen.push(key);
  if (!legal(s.board, s.turn).length) s.over = 'stuck';
  else if (s.seen.filter((k) => k === key).length >= 3) s.over = 'repeat';
  else if (s.quiet >= QUIET_LIMIT) s.over = 'quiet';
}

/** The winner once over, or -1 for a draw. A stalled game goes to whoever captured more. */
export function winner(s: State): Seat {
  if (s.over === 'taken' || s.over === 'stuck') return 1 - s.turn;
  return s.taken[0] === s.taken[1] ? -1 : s.taken[0] > s.taken[1] ? 0 : 1;
}

export function outcome(s: State): Result | null {
  if (!s.over) return null;
  const w = winner(s);
  if (s.over === 'taken') return { winners: [w] };
  const label =
    s.over === 'stuck'
      ? 'No moves left'
      : s.over === 'repeat'
        ? 'Same position three times'
        : 'No capture for 20 moves each';
  return { winners: w < 0 ? [] : [w], label };
}
