// Rules and solver for Clear the Mines. A field is written as its width and
// height, the opening square, and the mines: `8x8:27:0,5,63`. Squares count row
// by row from 0.
import { ALL_DIRS, type GridShape, grid, type Strength } from 'zolvery';

export const COVERED = -1;
export const MINE = 9;

export interface Field {
  cols: number;
  rows: number;
  start: number;
  mines: number[];
}

interface Shape extends GridShape {
  around: number[][];
}
const shapes = new Map<string, Shape>();
export function shapeOf(rows: number, cols: number): Shape {
  const key = `${rows}x${cols}`;
  let g = shapes.get(key);
  if (!g) {
    const base = grid(rows, cols);
    g = { ...base, around: base.fill((i) => base.neighbors(i, ALL_DIRS)) };
    shapes.set(key, g);
  }
  return g;
}

export function read(text: string): Field {
  const m = /^(\d{1,2})x(\d{1,2}):(\d{1,3}):([\d,]+)$/.exec(text);
  if (!m) throw new Error('A field is written like 8x8:27:0,5,63');
  const cols = Number(m[1]);
  const rows = Number(m[2]);
  const start = Number(m[3]);
  const mines = m[4].split(',').map(Number);
  if (cols < 5 || rows < 5 || cols > 12 || rows > 14) {
    throw new Error('A field is 5 to 12 wide and 5 to 14 tall');
  }
  const g = shapeOf(rows, cols);
  if (!g.isCell(start) || mines.some((i, k) => !g.isCell(i) || mines.indexOf(i) !== k)) {
    throw new Error('Every square must be on the field, once');
  }
  if (mines.some((i) => g.distance(i, start) <= 1)) throw new Error('The opening must be clear');
  if (mines.length > (g.size - 9) / 2) throw new Error('Too many mines');
  return { cols, rows, start, mines: mines.sort((a, b) => a - b) };
}

export const spell = (f: Field) => `${f.cols}x${f.rows}:${f.start}:${f.mines.join(',')}`;

const DIGITS = '0123456789abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ-_';
export function pack(f: Field): string {
  let out = DIGITS[f.cols] + DIGITS[f.rows] + DIGITS[f.start >> 6] + DIGITS[f.start & 63];
  let last = -1;
  for (const i of f.mines) {
    let gap = i - last - 1;
    for (; gap >= 64; gap -= 64) out += '~';
    out += DIGITS[gap];
    last = i;
  }
  return out;
}
export function unpack(text: string): Field {
  const d = (k: number) => DIGITS.indexOf(text[k]);
  const f: Field = { cols: d(0), rows: d(1), start: d(2) * 64 + d(3), mines: [] };
  let at = 0;
  for (let k = 4; k < text.length; k++) {
    if (text[k] === '~') at += 64;
    else {
      at += d(k);
      f.mines.push(at++);
    }
  }
  return f;
}

/** Mines beside each square, or MINE. */
export function countsOf(f: Field): number[] {
  const g = shapeOf(f.rows, f.cols);
  const out: number[] = new Array(g.size).fill(0);
  for (const i of f.mines) out[i] = MINE;
  for (const i of f.mines) for (const j of g.around[i]) if (out[j] !== MINE) out[j]++;
  return out;
}

/** Uncovers square i and, from a zero, everything around it. */
export function uncover(g: Shape, counts: number[], seen: number[], i: number, flags?: number[]) {
  const todo = [i];
  while (todo.length) {
    const j = todo.pop()!;
    if (seen[j] !== COVERED) continue;
    seen[j] = counts[j];
    if (flags) flags[j] = 0;
    if (counts[j] === 0) for (const k of g.around[j]) if (seen[k] === COVERED) todo.push(k);
  }
}

export interface Found {
  safe: number[];
  mines: number[];
  /** 1 when one number was enough, 2 when two were compared, 3 when the total decided. */
  how: number;
}

interface Rule {
  cells: number[];
  n: number;
}

/**
 * What follows for certain from the uncovered squares. `known` marks mines
 * already worked out. With `deep` off, only single numbers are read.
 */
export function deduce(
  rows: number,
  cols: number,
  seen: readonly number[],
  total: number,
  known: Uint8Array,
  deep = true,
): Found {
  const g = shapeOf(rows, cols);
  const out: Found = { safe: [], mines: [], how: 1 };
  const isMine = (i: number) => known[i] === 1 || seen[i] === MINE;
  const open = (i: number) => seen[i] === COVERED && !known[i];
  const rules: Rule[] = [];
  const mark = new Uint8Array(g.size);
  const take = (cells: number[], mine: boolean) => {
    for (const i of cells) {
      if (mark[i]) continue;
      mark[i] = 1;
      (mine ? out.mines : out.safe).push(i);
    }
  };
  let left = total;
  for (let i = 0; i < g.size; i++) {
    if (isMine(i)) left--;
    if (seen[i] <= 0 || seen[i] === MINE) continue;
    let n = seen[i];
    const cells: number[] = [];
    for (const j of g.around[i]) {
      if (isMine(j)) n--;
      else if (open(j)) cells.push(j);
    }
    if (!cells.length) continue;
    if (n === 0) take(cells, false);
    else if (n === cells.length) take(cells, true);
    else rules.push({ cells, n });
  }
  if (out.safe.length || out.mines.length || !deep) return out;

  out.how = 2;
  const by = new Map<number, number[]>();
  rules.forEach((r, k) => {
    for (const i of r.cells) {
      const list = by.get(i);
      if (list) list.push(k);
      else by.set(i, [k]);
    }
  });
  for (let a = 0; a < rules.length; a++) {
    const A = rules[a];
    const near = new Set<number>();
    for (const i of A.cells) for (const b of by.get(i)!) if (b > a) near.add(b);
    for (const b of near) {
      const B = rules[b];
      const onlyA = A.cells.filter((i) => B.cells.indexOf(i) < 0);
      const onlyB = B.cells.filter((i) => A.cells.indexOf(i) < 0);
      const d = A.n - B.n;
      // The most mines onlyA can hold, less the fewest in onlyB, and the reverse.
      if (d === onlyA.length) {
        take(onlyA, true);
        take(onlyB, false);
      } else if (-d === onlyB.length) {
        take(onlyB, true);
        take(onlyA, false);
      }
    }
    if (out.safe.length) return out;
  }
  if (out.mines.length) return out;

  out.how = 3;
  const rest: number[] = [];
  for (let i = 0; i < g.size; i++) if (open(i)) rest.push(i);
  if (rest.length && left === 0) take(rest, false);
  else if (rest.length && left === rest.length) take(rest, true);
  return out;
}

/** The next squares certain to be safe, working through any mines found on the way. */
export function sure(rows: number, cols: number, seen: readonly number[], total: number): number[] {
  const known = new Uint8Array(seen.length);
  for (;;) {
    const f = deduce(rows, cols, seen, total, known);
    if (f.safe.length || !f.mines.length) return f.safe;
    for (const i of f.mines) known[i] = 1;
  }
}

export const STRIKES = 3;
export type Flag = [cell: number, on: number];

export interface Seen {
  cols: number;
  rows: number;
  total: number;
  /** COVERED, a count of mines beside the square, or MINE. */
  seen: number[];
  flags: number[];
  hits: number;
  hints: number;
  last: number;
  level: Strength | null;
}
export function setFlag<S extends Seen>(s: S, [i, on]: Flag): S {
  if (s.seen[i] !== COVERED) return s;
  const flags = s.flags.slice();
  flags[i] = on;
  return { ...s, flags };
}
