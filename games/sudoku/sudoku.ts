import { budget, grid, type Random } from 'zolvery';

// Grids are 81 characters, row by row, with 0 for an empty cell.

export const shape = grid(9);
export const CELLS = 81;
const ALL = 0x1ff;

export const boxOf = (i: number) => Math.floor(i / 27) * 3 + Math.floor((i % 9) / 3);
export const bit = (d: number) => 1 << (d - 1);

export const isGrid = (g: unknown): g is string => typeof g === 'string' && /^[0-9]{81}$/.test(g);
export const digit = (g: string, i: number) => g.charCodeAt(i) - 48;
export const put = (g: string, i: number, d: number) => g.slice(0, i) + d + g.slice(i + 1);

const ROW = new Int8Array(CELLS);
const COL = new Int8Array(CELLS);
const BOX = new Int8Array(CELLS);
const COUNT = new Int8Array(512);
const DIGIT = new Int8Array(512);
for (let i = 0; i < CELLS; i++) {
  ROW[i] = shape.row(i);
  COL[i] = shape.col(i);
  BOX[i] = boxOf(i);
}
for (let m = 1; m < 512; m++) COUNT[m] = COUNT[m >> 1] + (m & 1);
for (let d = 1; d <= 9; d++) DIGIT[bit(d)] = d;

export const peers = (a: number, b: number) =>
  a !== b && (ROW[a] === ROW[b] || COL[a] === COL[b] || BOX[a] === BOX[b]);

/** Cells whose digit repeats in a row, column, or box. */
export function clashes(g: string): boolean[] {
  const out = Array<boolean>(CELLS).fill(false);
  for (let a = 0; a < CELLS; a++) {
    if (g[a] === '0') continue;
    for (let b = a + 1; b < CELLS; b++) {
      if (g[a] === g[b] && peers(a, b)) out[a] = out[b] = true;
    }
  }
  return out;
}

interface Search {
  found: number;
  first: string | null;
  /** True when the search stopped at its node limit. */
  cut: boolean;
}

/**
 * Counts solutions up to `limit`. Each step fills the cell with the fewest
 * candidates. `nodes` bounds the work.
 */
export function search(g: string, limit = 2, nodes = 4000): Search {
  const grid = new Int8Array(CELLS);
  const rows = new Int16Array(9);
  const cols = new Int16Array(9);
  const boxes = new Int16Array(9);
  const open: number[] = [];
  const out: Search = { found: 0, first: null, cut: false };
  for (let i = 0; i < CELLS; i++) {
    const d = digit(g, i);
    if (!d) {
      open.push(i);
      continue;
    }
    const b = bit(d);
    if ((rows[ROW[i]] | cols[COL[i]] | boxes[BOX[i]]) & b) return out;
    grid[i] = d;
    rows[ROW[i]] |= b;
    cols[COL[i]] |= b;
    boxes[BOX[i]] |= b;
  }
  const n = open.length;
  const work = budget(nodes);
  const step = (k: number): void => {
    if (k === n) {
      if (!out.found++) out.first = Array.prototype.join.call(grid, '');
      return;
    }
    if (!work.spend()) {
      out.cut = true;
      return;
    }
    let at = k;
    let mask = 0;
    let fewest = 10;
    for (let j = k; j < n; j++) {
      const i = open[j];
      const m = ALL & ~(rows[ROW[i]] | cols[COL[i]] | boxes[BOX[i]]);
      const c = COUNT[m];
      if (c < fewest) {
        fewest = c;
        mask = m;
        at = j;
        if (c <= 1) break;
      }
    }
    if (!mask) return;
    const i = open[at];
    open[at] = open[k];
    open[k] = i;
    const r = ROW[i];
    const c = COL[i];
    const x = BOX[i];
    while (mask) {
      const b = mask & -mask;
      mask ^= b;
      grid[i] = DIGIT[b];
      rows[r] |= b;
      cols[c] |= b;
      boxes[x] |= b;
      step(k + 1);
      rows[r] ^= b;
      cols[c] ^= b;
      boxes[x] ^= b;
      if (out.found >= limit || out.cut) return;
    }
    grid[i] = 0;
  };
  step(0);
  return out;
}

/** The one solution of `g`, or null when it has none, several, or is too costly to check. */
export function unique(g: string, nodes?: number): string | null {
  const s = search(g, 2, nodes);
  return s.found === 1 && !s.cut ? s.first : null;
}

/** A random order of rows or columns that keeps each band of three together. */
function lines(random: Random): number[] {
  return random
    .shuffle([0, 1, 2])
    .flatMap((band) => random.shuffle([0, 1, 2]).map((k) => band * 3 + k));
}

/**
 * Relabels digits, reorders rows, columns, and bands, and may swap rows with
 * columns. None of these changes how many solutions a puzzle has or how hard it is.
 */
export function disguise(g: string, random: Random): string {
  const map = [0, ...random.shuffle([1, 2, 3, 4, 5, 6, 7, 8, 9])];
  const rows = lines(random);
  const cols = lines(random);
  const turn = random.int(0, 1) === 1;
  let out = '';
  for (let r = 0; r < 9; r++) {
    for (let c = 0; c < 9; c++) {
      const i = turn ? cols[c] * 9 + rows[r] : rows[r] * 9 + cols[c];
      out += map[digit(g, i)];
    }
  }
  return out;
}

export type Level = 'easy' | 'medium' | 'hard';
export const LEVELS: Level[] = ['easy', 'medium', 'hard'];
export const LEVEL_NAMES: Record<Level, string> = { easy: 'Easy', medium: 'Medium', hard: 'Hard' };

/** One change to a cell: [cell, digit, notes]. Notes are a bit per digit. */
export type Edit = [cell: number, digit: number, notes: number];

export interface Sheet {
  grid: string;
  notes: number[];
  /** Cells a check found wrong, until they change. */
  wrong: number[];
}

/** Applies an edit. A placed digit leaves the notes of its row, column, and box. */
export function apply<S extends Sheet>(sheet: S, [i, d, notes]: Edit): S {
  const next = sheet.notes.slice();
  next[i] = d ? 0 : notes;
  if (d && d !== digit(sheet.grid, i)) {
    const b = bit(d);
    for (let j = 0; j < CELLS; j++) if (next[j] & b && peers(i, j)) next[j] &= ~b;
  }
  const changed = d !== digit(sheet.grid, i);
  return {
    ...sheet,
    grid: changed ? put(sheet.grid, i, d) : sheet.grid,
    notes: next,
    wrong: changed ? sheet.wrong.filter((w) => w !== i) : sheet.wrong,
  };
}

/** The edits that take `after` back to `before`. */
export function revert(before: Sheet, after: Sheet): Edit[] {
  const out: Edit[] = [];
  for (let i = 0; i < CELLS; i++) {
    const d = digit(before.grid, i);
    if (d !== digit(after.grid, i) || before.notes[i] !== after.notes[i]) {
      out.push([i, d, before.notes[i]]);
    }
  }
  return out;
}
