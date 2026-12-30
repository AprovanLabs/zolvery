// Boards played on points joined by lines, as in Alquerque, Bagh-Chal, and Fanorona.
import { ALL_DIRS, type Dir, type GridShape, grid } from './grid';

/**
 * Which lines join the points. `straight` joins rows and columns, `all` adds
 * every diagonal, and `crossed` adds diagonals only through every other point,
 * starting at the top left, as on an Alquerque board. A list draws just those lines.
 */
export type LinePattern = 'straight' | 'all' | 'crossed' | readonly (readonly [number, number])[];

/** A `grid` whose steps, neighbors, and rays follow its lines. */
export interface LineBoard extends GridShape {
  /** Every cell that a line touches. */
  readonly points: readonly number[];
  /** Every line once, ready for `points` on `Grid`. */
  readonly links: readonly (readonly [from: number, to: number])[];
  /** Checks a value from a player. */
  isPoint(value: unknown): value is number;
}

/**
 * Geometry for a board of points and lines. `step`, `neighbors`, `ray`, and `line`
 * move along lines, and `neighbors` defaults to every joined point. Pass it to
 * `jumps` and give `links` to `<Grid points>`. Create it once at the top of a file.
 */
export function lineBoard(
  rows: number,
  cols: number = rows,
  pattern: LinePattern = 'crossed',
): LineBoard {
  const g = grid(rows, cols);
  const way = (dr: number, dc: number) => ALL_DIRS.findIndex((d) => d[0] === dr && d[1] === dc);
  const axes = ALL_DIRS.slice(1, 5);
  const next = new Int16Array(g.size * 8).fill(-1);
  const links: [number, number][] = [];
  const near: number[][] = g.cells.map(() => []);
  const join = (a: number, b: number) => {
    if (!g.isCell(a) || !g.isCell(b)) return;
    const dr = Math.sign(g.row(b) - g.row(a));
    const dc = Math.sign(g.col(b) - g.col(a));
    const d = way(dr, dc);
    if (d < 0 || next[a * 8 + d] >= 0) return;
    next[a * 8 + d] = b;
    next[b * 8 + ((d + 4) % 8)] = a;
    links.push([a, b]);
  };
  if (typeof pattern !== 'string') for (const [a, b] of pattern) join(a, b);
  else
    for (const i of g.cells) {
      const slant = pattern === 'all' || (pattern === 'crossed' && (g.row(i) + g.col(i)) % 2 === 0);
      // Only the ways that lead forward, so each line is made once.
      for (let d = 2; d < 6; d++) {
        if (d % 2 && !slant) continue;
        const j = g.step(i, ALL_DIRS[d]);
        if (j >= 0) join(i, j);
      }
    }
  for (const i of g.cells)
    for (let d = 0; d < 8; d++) if (next[i * 8 + d] >= 0) near[i].push(next[i * 8 + d]);
  const points = g.cells.filter((i) => near[i].length > 0);

  const step = (i: number, dir: Dir, n = 1) => {
    let d = way(dir[0], dir[1]);
    if (d < 0) return n === 0 ? i : -1;
    if (n < 0) {
      d = (d + 4) % 8;
      n = -n;
    }
    for (let k = 0; k < n && i >= 0; k++) i = next[i * 8 + d];
    return i;
  };
  const isPoint = (v: unknown): v is number => g.isCell(v) && near[v].length > 0;

  return {
    ...g,
    points,
    links,
    isPoint,
    step,
    neighbors(i, dirs) {
      if (!dirs) return near[i].slice();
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
      const d: Dir = [Math.sign(g.row(b) - g.row(a)), Math.sign(g.col(b) - g.col(a))];
      const out = [a];
      for (let i = a; i !== b; ) {
        i = step(i, d);
        if (i < 0) return null;
        out.push(i);
      }
      return out;
    },
    run(values, i, ways = axes) {
      let best = [i];
      for (const d of ways) {
        const out = [i];
        for (let j = step(i, d); j >= 0 && values[j] === values[i]; j = step(j, d)) out.push(j);
        for (let j = step(i, d, -1); j >= 0 && values[j] === values[i]; j = step(j, d, -1))
          out.unshift(j);
        if (out.length > best.length) best = out;
      }
      return best;
    },
    findLine(values, length, ways = axes) {
      for (const i of points) {
        if (!values[i]) continue;
        for (const d of ways) {
          const out = [i];
          for (let j = step(i, d); j >= 0 && values[j] === values[i] && out.length < length; ) {
            out.push(j);
            j = step(j, d);
          }
          if (out.length === length) return out;
        }
      }
      return null;
    },
  };
}
