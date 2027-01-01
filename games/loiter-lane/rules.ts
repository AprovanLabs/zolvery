import { type Random, type Result, refuse } from 'zolvery';

/** Bonus points for one find of each kind. */
export const SET = 4;

/** By number of players: stops each walker may make, stops per row, and the values in each half of the lane. */
export const SIZES: Record<number, { stops: number; cols: number; half: string }> = {
  2: { stops: 4, cols: 5, half: '1112233344' },
  3: { stops: 3, cols: 6, half: '111222333444' },
  4: { stops: 3, cols: 6, half: '111122223334444' },
};

/** The cell of stop `i` on a lane that winds back and forth, `cols` stops to a row. */
export function cellOf(i: number, cols: number): number {
  const row = Math.floor(i / cols);
  const col = i % cols;
  return row * cols + (row % 2 ? cols - 1 - col : col);
}

export interface Walker {
  seat: number;
  /** Stop it stands on. Negative while it waits in line at the start. */
  at: number;
  /** Stops it may still make. Zero once it has gone home. */
  left: number;
}

export interface State {
  /** Kind of find at each stop. */
  kinds: number[];
  /** Points at each stop. */
  worth: number[];
  /** Seat that took each stop's find, or -1. */
  taken: number[];
  walkers: Walker[];
  /** Points collected by each seat, without sets. */
  points: number[];
  /** Finds of each kind, by seat. */
  finds: number[][];
  /** The walker to move, or -1 when all have gone home. */
  mover: number;
  last: { walker: number; from: number; to: number; set: boolean; stranded: number[] } | null;
}

export const sets = (f: readonly number[]) => Math.min(f[0], f[1], f[2]);
export const score = (s: State, seat: number) => s.points[seat] + SET * sets(s.finds[seat]);
export const scores = (s: State) => s.points.map((_, i) => score(s, i));

/** The walker furthest back that still has stops left, or -1. */
export function rearmost(walkers: readonly Walker[]): number {
  let best = -1;
  for (let w = 0; w < walkers.length; w++)
    if (walkers[w].left > 0 && (best < 0 || walkers[w].at < walkers[best].at)) best = w;
  return best;
}

/** Sends home every walker at the back with nowhere left to go. */
function settle(s: State): number[] {
  const stranded: number[] = [];
  const end = s.taken.lastIndexOf(-1);
  for (;;) {
    s.mover = rearmost(s.walkers);
    if (s.mover < 0 || s.walkers[s.mover].at < end) return stranded;
    s.walkers[s.mover].left = 0;
    stranded.push(s.mover);
  }
}

export function start(seats: number, random: Random): State {
  const { half, stops } = SIZES[seats];
  const length = half.length * 2;
  const order = random.shuffle([0, 1, 2]);
  // Every stretch of three stops holds one of each kind, so no kind bunches up.
  const kinds: number[] = [];
  while (kinds.length < length) {
    let three = random.shuffle(order);
    if (three[0] === kinds[kinds.length - 1]) three = [three[1], three[0], three[2]];
    kinds.push(...three);
  }
  kinds.length = length;
  // Each half of the lane gets the same mix of values.
  const values = half.split('').map(Number);
  const worth = [...random.shuffle(values), ...random.shuffle(values)];

  // The second walkers set off in reverse order, which evens out the start.
  const line = Array.from({ length: seats }, (_, i) => i);
  const queue = [...line, ...line.slice().reverse()];
  const s: State = {
    kinds,
    worth,
    taken: worth.map(() => -1),
    walkers: queue.map((seat, i) => ({ seat, at: i - queue.length, left: stops })),
    points: line.map(() => 0),
    finds: line.map(() => [0, 0, 0]),
    mover: 0,
    last: null,
  };
  settle(s);
  return s;
}

/** Stops the moving walker may go to. */
export function choices(s: State): number[] {
  const out: number[] = [];
  if (s.mover < 0) return out;
  for (let i = Math.max(0, s.walkers[s.mover].at + 1); i < s.taken.length; i++)
    if (s.taken[i] < 0) out.push(i);
  return out;
}

/** Points this stop would add for `seat`, counting a finished set. */
export function gain(s: State, seat: number, to: number): number {
  const f = s.finds[seat];
  const k = s.kinds[to];
  const done = f[k] < f[(k + 1) % 3] && f[k] < f[(k + 2) % 3];
  return s.worth[to] + (done ? SET : 0);
}

export function walk(s: State, seat: number, to: number) {
  if (!Number.isInteger(to) || to < 0 || to >= s.taken.length) refuse('Pick a stop on the lane');
  const w = s.walkers[s.mover];
  if (to <= w.at) refuse('Walkers only go forward');
  if (s.taken[to] >= 0) refuse('That stop is already taken');
  const got = gain(s, seat, to);
  const from = w.at;
  const walker = s.mover;
  w.at = to;
  w.left--;
  s.taken[to] = seat;
  s.points[seat] += s.worth[to];
  s.finds[seat][s.kinds[to]]++;
  const stranded = settle(s);
  s.last = { walker, from, to, set: got > s.worth[to], stranded };
}

/** Walkers still out, from the back of the lane forward, as they would stand after a move `to`. */
export function lineup(s: State, to = -1): number[] {
  const walkers = s.walkers.map((w, i) =>
    to >= 0 && i === s.mover ? { at: to, left: w.left - 1 } : w,
  );
  let end = s.taken.length - 1;
  while (end >= 0 && (end === to || s.taken[end] >= 0)) end--;
  return walkers
    .flatMap((w, i) => (w.left > 0 && w.at < end ? [i] : []))
    .sort((a, b) => walkers[a].at - walkers[b].at);
}

/** Of these seats, the one whose furthest stop is nearest the start. */
export function loiterer(s: State, seats: readonly number[]): number {
  let best = seats[0];
  for (const i of seats) if (s.taken.lastIndexOf(i) < s.taken.lastIndexOf(best)) best = i;
  return best;
}

export function outcome(s: State): Result | null {
  if (s.mover >= 0) return null;
  const all = scores(s);
  const top = Math.max(...all);
  const tied = all.flatMap((v, i) => (v === top ? [i] : []));
  if (tied.length === 1) return { winners: tied };
  return { winners: [loiterer(s, tied)], label: 'Tie won by staying nearer the start' };
}
