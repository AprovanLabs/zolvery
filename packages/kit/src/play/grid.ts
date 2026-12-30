// Geometry of a rectangular board stored as one flat list, row by row from the top left.

/** `[rows down, columns right]` */
export type Dir = readonly [row: number, col: number];

export const ORTHO: readonly Dir[] = [
  [-1, 0],
  [0, 1],
  [1, 0],
  [0, -1],
];
export const DIAGONAL: readonly Dir[] = [
  [-1, 1],
  [1, 1],
  [1, -1],
  [-1, -1],
];
export const ALL_DIRS: readonly Dir[] = [
  [-1, 0],
  [-1, 1],
  [0, 1],
  [1, 1],
  [1, 0],
  [1, -1],
  [0, -1],
  [-1, -1],
];
const AXES: readonly Dir[] = [
  [0, 1],
  [1, 0],
  [1, 1],
  [1, -1],
];

/** Cells are indexes. A position off the board is -1. */
export interface GridShape {
  readonly rows: number;
  readonly cols: number;
  readonly size: number;
  /** Every cell in order. */
  readonly cells: readonly number[];
  at(row: number, col: number): number;
  row(cell: number): number;
  col(cell: number): number;
  /** Checks a value from a player. */
  isCell(value: unknown): value is number;
  /** A new list with one value per cell. */
  fill<T>(value: T | ((cell: number, row: number, col: number) => T)): T[];
  /** The cell `n` steps away, or -1. */
  step(cell: number, dir: Dir, n?: number): number;
  /** Defaults to `ORTHO`. */
  neighbors(cell: number, dirs?: readonly Dir[]): number[];
  /** Cells from `cell` (excluded) to the edge. */
  ray(cell: number, dir: Dir): number[];
  /** Cells from `a` to `b`, both included, when they share a row, column, or diagonal. */
  line(a: number, b: number): number[] | null;
  /** King moves between two cells. */
  distance(a: number, b: number): number;
  /** The longest straight run of equal values through `cell`. */
  run<T>(values: readonly T[], cell: number, axes?: readonly Dir[]): number[];
  /** The first run of `length` equal values that aren't null, 0, false, or ''. */
  findLine<T>(values: readonly T[], length: number, axes?: readonly Dir[]): number[] | null;
  /** True on the dark squares of a checkerboard, where the bottom left is dark. */
  dark(cell: number): boolean;
  /** Chess-style name, with `a1` at the bottom left. */
  name(cell: number): string;
  parse(name: string): number;
}

/** Geometry for a board. Create it once at the top of a file. */
export function grid(rows: number, cols: number = rows): GridShape {
  const size = rows * cols;
  const row = (i: number) => Math.floor(i / cols);
  const col = (i: number) => i % cols;
  const at = (r: number, c: number) =>
    r >= 0 && r < rows && c >= 0 && c < cols ? r * cols + c : -1;
  const step = (i: number, d: Dir, n = 1) => at(row(i) + d[0] * n, col(i) + d[1] * n);
  const cells: number[] = [];
  for (let i = 0; i < size; i++) cells.push(i);

  const through = <T>(values: readonly T[], i: number, d: Dir): number[] => {
    const v = values[i];
    const out = [i];
    for (let j = step(i, d); j >= 0 && values[j] === v; j = step(j, d)) out.push(j);
    for (let j = step(i, d, -1); j >= 0 && values[j] === v; j = step(j, d, -1)) out.unshift(j);
    return out;
  };

  return {
    rows,
    cols,
    size,
    cells,
    at,
    row,
    col,
    isCell: (v): v is number => Number.isInteger(v) && (v as number) >= 0 && (v as number) < size,
    fill: (v) =>
      cells.map((i) =>
        typeof v === 'function'
          ? (v as (i: number, r: number, c: number) => any)(i, row(i), col(i))
          : v,
      ),
    step,
    neighbors(i, dirs = ORTHO) {
      const out: number[] = [];
      for (const d of dirs) {
        const j = step(i, d);
        if (j >= 0) out.push(j);
      }
      return out;
    },
    ray(i, d) {
      const out: number[] = [];
      if (!d[0] && !d[1]) return out;
      for (let j = step(i, d); j >= 0; j = step(j, d)) out.push(j);
      return out;
    },
    line(a, b) {
      const dr = row(b) - row(a);
      const dc = col(b) - col(a);
      if (dr && dc && Math.abs(dr) !== Math.abs(dc)) return null;
      const d: Dir = [Math.sign(dr), Math.sign(dc)];
      const out = [a];
      for (let i = a; i !== b; ) {
        i = step(i, d);
        out.push(i);
      }
      return out;
    },
    distance: (a, b) => Math.max(Math.abs(row(a) - row(b)), Math.abs(col(a) - col(b))),
    run(values, i, axes = AXES) {
      let best: number[] = [i];
      for (const d of axes) {
        const r = through(values, i, d);
        if (r.length > best.length) best = r;
      }
      return best;
    },
    findLine(values, length, axes = AXES) {
      for (let i = 0; i < size; i++) {
        const v = values[i];
        if (!v) continue;
        for (const d of axes) {
          if (step(i, d, length - 1) < 0) continue;
          const out = [i];
          for (let k = 1; k < length; k++) {
            const j = step(i, d, k);
            if (values[j] !== v) break;
            out.push(j);
          }
          if (out.length === length) return out;
        }
      }
      return null;
    },
    dark: (i) => (rows - 1 - row(i) + col(i)) % 2 === 0,
    name: (i) => `${String.fromCharCode(97 + col(i))}${rows - row(i)}`,
    parse(name) {
      const m = /^([a-z])(\d+)$/.exec(name);
      return m ? at(rows - Number(m[2]), m[1].charCodeAt(0) - 97) : -1;
    },
  };
}
