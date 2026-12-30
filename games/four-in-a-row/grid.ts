import { type Dir, grid } from 'zolvery';

export const G = grid(6, 7);
export const EMPTY = -1;
export const AXES: Dir[] = [
  [0, 1],
  [1, 0],
  [1, 1],
  [1, -1],
];

/** Each cell holds a seat or EMPTY. */
export type Cells = number[];

export interface State {
  cells: Cells;
  turn: number;
  /** Number of tokens dropped. */
  drops: number;
  /** The cell of the latest token, or -1. */
  last: number;
  /** Every cell of every winning run through `last`. */
  won: number[];
}

export const emptyGrid = (): Cells => G.fill(EMPTY);

/** The cell a token dropped in `col` lands in, or -1 when the column is full. */
export function landing(cells: Cells, col: number): number {
  if (cells[col] !== EMPTY) return -1;
  let i = col;
  while (i + G.cols < G.size && cells[i + G.cols] === EMPTY) i += G.cols;
  return i;
}

/** Every cell of every run of four or more through `at`, in board order. */
export function winningCells(cells: Cells, at: number): number[] {
  const marked = new Set<number>();
  for (const axis of AXES) {
    const run = G.run(cells, at, [axis]);
    if (run.length >= 4) for (const i of run) marked.add(i);
  }
  return [...marked].sort((a, b) => a - b);
}
