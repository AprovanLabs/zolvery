// A Fits Both grid. `answers` lists everything that can be named, best known
// first, as "Name|alias". `cells` holds, for each square row by row, the
// indexes of the answers that fit. `also` holds arguable ones that count too.

export const SIDE = 3;
export const CELLS = SIDE * SIDE;
export const MISSES = 4;

export type Grid = {
  /** What to name, such as "country". */
  kind: string;
  title: string;
  rows: string[];
  cols: string[];
  answers: string[];
  cells: number[][];
  also?: number[][];
};

const texts = (v: unknown, min: number, max: number, len: number): v is string[] =>
  Array.isArray(v) &&
  v.length >= min &&
  v.length <= max &&
  v.every((t) => typeof t === 'string' && t.length > 0 && t.length <= len);

export function readGrid(v: unknown): Grid {
  const g = v as Grid;
  const bad = (why: string) => new Error(`Grid: ${why}`);
  if (!g || typeof g !== 'object') throw bad('expected an object');
  if (!texts([g.kind, g.title], 2, 2, 40)) throw bad('needs a kind and a title');
  if (!texts(g.rows, SIDE, SIDE, 40) || !texts(g.cols, SIDE, SIDE, 40))
    throw bad('needs three rows and three columns');
  if (!texts(g.answers, CELLS, 400, 200)) throw bad('needs a list of answers');
  const lists = (l: unknown, min: number) =>
    Array.isArray(l) &&
    l.length === CELLS &&
    l.every(
      (c) =>
        Array.isArray(c) &&
        c.length >= min &&
        c.every((i) => Number.isInteger(i) && i >= 0 && i < g.answers.length),
    );
  if (!lists(g.cells, 1)) throw bad('every square needs an answer');
  if (g.also !== undefined && !lists(g.also, 0)) throw bad('bad list of extra answers');
  return g;
}

export const fits = (g: Grid, cell: number, i: number) =>
  g.cells[cell].includes(i) || !!g.also?.[cell]?.includes(i);

/**
 * Fills every open square with a different answer, preferring earlier ones.
 * `taken[cell]` is the answer already there or -1. Null when impossible.
 */
export function fill(cells: number[][], taken: number[] = cells.map(() => -1)): number[] | null {
  const out = taken.slice();
  const owner = new Map<number, number>();
  taken.forEach((a, c) => {
    if (a >= 0) owner.set(a, c);
  });
  const place = (c: number, seen: Set<number>): boolean => {
    for (const a of cells[c]) {
      if (seen.has(a)) continue;
      seen.add(a);
      const o = owner.get(a);
      if (o === undefined || (taken[o] < 0 && place(o, seen))) {
        owner.set(a, c);
        out[c] = a;
        return true;
      }
    }
    return false;
  };
  for (let c = 0; c < cells.length; c++) if (out[c] < 0 && !place(c, new Set())) return null;
  return out;
}
