import { type Dir, grid } from 'zolvery';

// A grid is one string, row by row: '#' is a block, '.' an empty cell.

export interface Entry {
  number: number;
  down: boolean;
  cells: number[];
}

export const ACROSS: Dir = [0, 1];
export const DOWN: Dir = [1, 0];

/** Numbers the grid and lists its entries, across entries first. */
export function layout(letters: string, rows: number, cols: number) {
  const g = grid(rows, cols);
  const open = (i: number) => i >= 0 && letters[i] !== '#';
  const numbers = g.fill(0);
  const across: Entry[] = [];
  const down: Entry[] = [];
  let n = 0;
  const run = (i: number, d: Dir) => {
    if (open(g.step(i, d, -1)) || !open(g.step(i, d))) return null;
    const cells = [i];
    for (let j = g.step(i, d); open(j); j = g.step(j, d)) cells.push(j);
    return cells;
  };
  for (const i of g.cells) {
    if (!open(i)) continue;
    const a = run(i, ACROSS);
    const b = run(i, DOWN);
    if (!a && !b) continue;
    numbers[i] = ++n;
    if (a) across.push({ number: n, down: false, cells: a });
    if (b) down.push({ number: n, down: true, cells: b });
  }
  return { g, numbers, entries: [...across, ...down] };
}

export const spell = (letters: string, e: Entry) => e.cells.map((i) => letters[i]).join('');
export const nameOf = (e: Entry) => `${e.number} ${e.down ? 'Down' : 'Across'}`;

/** [cell, letter], with '.' to erase. */
export type Edit = [cell: number, letter: string];

export interface Sheet {
  grid: string;
  /** Cells a check found wrong, until they change. */
  wrong: number[];
}

export function apply<S extends Sheet>(s: S, [i, k]: Edit): S {
  if (s.grid[i] === k) return s;
  return {
    ...s,
    grid: s.grid.slice(0, i) + k + s.grid.slice(i + 1),
    wrong: s.wrong.filter((w) => w !== i),
  };
}

/** The entry through `i` in the wanted direction, or the other one. */
export function entryAt(entries: Entry[], i: number, down: boolean): number {
  let other = -1;
  for (let k = 0; k < entries.length; k++) {
    if (!entries[k].cells.includes(i)) continue;
    if (entries[k].down === down) return k;
    other = k;
  }
  return other;
}

export interface Spot {
  at: number;
  down: boolean;
}

const spot = (e: Entry, letters: string): Spot => ({
  at: e.cells.find((i) => letters[i] === '.') ?? e.cells[0],
  down: e.down,
});

/** The next or previous entry, at its first empty cell. */
export function skip(entries: Entry[], letters: string, from: Spot, by: number): Spot {
  const k = entryAt(entries, from.at, from.down);
  return spot(entries[(k + by + entries.length) % entries.length], letters);
}

/** Where the cursor goes after a letter is typed at `from`. `letters` includes that letter. */
export function advance(entries: Entry[], letters: string, from: Spot): Spot {
  const k = entryAt(entries, from.at, from.down);
  const { cells, down } = entries[k];
  const rest = cells.slice(cells.indexOf(from.at) + 1);
  const gap = rest.find((i) => letters[i] === '.');
  if (gap !== undefined) return { at: gap, down };
  const earlier = cells.find((i) => letters[i] === '.');
  if (earlier !== undefined) return { at: earlier, down };
  if (rest.length) return { at: rest[0], down };
  for (let n = 1; n < entries.length; n++) {
    const e = entries[(k + n) % entries.length];
    if (e.cells.some((i) => letters[i] === '.')) return spot(e, letters);
  }
  return { at: from.at, down };
}
