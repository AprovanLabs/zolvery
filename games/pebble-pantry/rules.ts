import { type Random, type Result, refuse } from 'zolvery';

/** Columns and rows of each rack. */
export const SIZE = 4;
export const SHAPES = 3;
export const PER_BOWL = 4;
/** Points for a full row of one shape, of all three shapes, and of any other mix. */
export const SAME = 6;
export const VARIED = 4;
export const OTHER = 1;
/** Extra points for clearing two or more rows with one drop. */
export const COMBO = 2;
/** Most pebbles of one shape the shared pile holds. */
export const PILE_MAX = 3;
/** Turns each player gets. */
export const TURNS = 12;

export const BOWLS = 4;

/** Columns of a rack, each listing its pebbles from the bottom up. */
export type Rack = number[][];

export interface Take {
  /** The bowl taken from. The last index is the shared pile. */
  from: number;
  shape: number;
  col: number;
}

export interface Last extends Take {
  seat: number;
  count: number;
  /** Pebbles that didn't fit. */
  spilled: number;
  /** Rows cleared, bottom first, each with its pebbles from left to right. */
  rows: number[][];
  /** The rack as it stood before the rows cleared. */
  filled: Rack;
  refilled: boolean;
}

export interface State {
  /** Pebbles of each shape in each bowl. The last entry is the shared pile. */
  bowls: number[][];
  racks: Rack[];
  scores: number[];
  /** Moves made so far. */
  moves: number;
  last: Last | null;
}

export const total = (counts: readonly number[]) => counts[0] + counts[1] + counts[2];
export const pileOf = (s: State) => s.bowls.length - 1;
export const over = (s: State) => s.moves >= TURNS * s.racks.length;
export const turnOf = (s: State) => s.moves % s.racks.length;
/** Turns `seat` has left, counting one in progress. */
export function turnsLeft(s: State, seat: number): number {
  const n = s.racks.length;
  const done = Math.floor(s.moves / n) + (seat < s.moves % n ? 1 : 0);
  return TURNS - done;
}

export function rowScore(row: readonly number[]): number {
  let mask = 0;
  for (const k of row) mask |= 1 << k;
  return mask === 7 ? VARIED : mask & (mask - 1) ? OTHER : SAME;
}

/** The best a started row can still score. */
export function rowHope(row: readonly number[]): number {
  let mask = 0;
  for (const k of row) mask |= 1 << k;
  if (!(mask & (mask - 1))) return SAME;
  return mask === 7 || row.length < SIZE ? VARIED : OTHER;
}

/** Points for the rows one drop clears, before spills. */
export function worthOf(rows: readonly (readonly number[])[]): number {
  let v = rows.length > 1 ? COMBO : 0;
  for (const row of rows) v += rowScore(row);
  return v;
}

/** Fills the bowls from an even mix, with at most three of a shape in any bowl. */
export function fill(count: number, random: Random): number[][] {
  const shift = random.int(0, SHAPES - 1);
  const bag: number[] = [];
  for (let i = 0; i < count * PER_BOWL; i++) bag.push((i + shift) % SHAPES);
  const mixed = random.shuffle(bag);
  const bowls: number[][] = [];
  for (let b = 0; b < count; b++) {
    const bowl = [0, 0, 0];
    for (let i = 0; i < PER_BOWL; i++) bowl[mixed[b * PER_BOWL + i]]++;
    bowls.push(bowl);
  }
  for (const bowl of bowls) {
    const k = bowl.indexOf(PER_BOWL);
    if (k < 0) continue;
    for (const other of bowls) {
      if (other[k] >= PER_BOWL - 1) continue;
      const j = other.findIndex((c, i) => i !== k && c > 0);
      if (j < 0) continue;
      bowl[k]--;
      bowl[j]++;
      other[k]++;
      other[j]--;
      break;
    }
  }
  return bowls;
}

export function start(seats: number, random: Random): State {
  const line = Array.from({ length: seats }, (_, i) => i);
  // Three pebbles of one shape and two of another wait in the pile, which evens out the opening.
  const pile = [0, 0, 0];
  const k = random.int(0, SHAPES - 1);
  pile[k] = 3;
  pile[(k + random.int(1, 2)) % SHAPES] = 2;
  return {
    bowls: [...fill(BOWLS, random), pile],
    racks: line.map(() => [[], [], [], []]),
    scores: line.map(() => 0),
    moves: 0,
    last: null,
  };
}

export interface Drop {
  /** The rack with the pebbles in, before rows clear. */
  filled: Rack;
  rack: Rack;
  rows: number[][];
  spilled: number;
  /** Change in score. */
  gain: number;
}

/** What dropping `count` pebbles of `shape` into column `col` does. */
export function drop(rack: Rack, col: number, shape: number, count: number): Drop {
  const fit = Math.min(count, SIZE - rack[col].length);
  const filled = rack.map((c, i) => {
    const next = c.slice();
    if (i === col) for (let j = 0; j < fit; j++) next.push(shape);
    return next;
  });
  let low = SIZE;
  for (const c of filled) low = Math.min(low, c.length);
  const rows: number[][] = [];
  for (let y = 0; y < low; y++) rows.push(filled.map((c) => c[y]));
  const gain = worthOf(rows) - (count - fit);
  return {
    filled,
    rack: low ? filled.map((c) => c.slice(low)) : filled,
    rows,
    spilled: count - fit,
    gain,
  };
}

const within = (v: unknown, n: number): v is number =>
  Number.isInteger(v) && (v as number) >= 0 && (v as number) < n;

export function take(s: State, seat: number, arg: Take, random: Random) {
  if (!arg || typeof arg !== 'object') refuse('Pick some pebbles');
  const { from, shape, col } = arg;
  if (!within(from, s.bowls.length) || !within(shape, SHAPES)) refuse('Pick some pebbles');
  if (!within(col, SIZE)) refuse('Pick a column');
  const src = s.bowls[from];
  const count = src[shape];
  if (!count) refuse('Those pebbles are gone');
  if (s.racks[seat][col].length >= SIZE) refuse('That column is full');
  const pile = s.bowls[pileOf(s)];
  if (src === pile) pile[shape] = 0;
  else
    for (let k = 0; k < SHAPES; k++) {
      if (k !== shape) pile[k] = Math.min(PILE_MAX, pile[k] + src[k]);
      src[k] = 0;
    }
  const d = drop(s.racks[seat], col, shape, count);
  s.racks[seat] = d.rack;
  s.scores[seat] += d.gain;
  s.moves++;
  const bowls = pileOf(s);
  const refilled = !over(s) && s.bowls.every((b, i) => i === bowls || !total(b));
  if (refilled) s.bowls = [...fill(bowls, random), pile];
  s.last = {
    seat,
    from,
    shape,
    col,
    count,
    spilled: d.spilled,
    rows: d.rows,
    filled: d.filled,
    refilled,
  };
}

/** The highest score wins. A tie goes to whoever has fewer pebbles left in their rack. */
export function outcome(s: State): Result | null {
  if (!over(s)) return null;
  const top = Math.max(...s.scores);
  const tied = s.scores.flatMap((v, i) => (v === top ? [i] : []));
  if (tied.length === 1) return { winners: tied };
  const left = (i: number) => s.racks[i].reduce((n, c) => n + c.length, 0);
  const least = Math.min(...tied.map(left));
  const winners = tied.filter((i) => left(i) === least);
  return winners.length === 1
    ? { winners, label: `Tied on ${top}, won with fewer pebbles left` }
    : { winners };
}
