// A grid is one string of lowercase letters, row by row. A placement is the
// cells of a word's first and last letters.
import { type Dir, type GridShape, grid } from 'zolvery';

export type Span = [from: number, to: number];

/** The first four read forward: right, down, and the two rightward diagonals. */
export const DIRS: readonly Dir[] = [
  [0, 1],
  [1, 0],
  [1, 1],
  [-1, 1],
  [0, -1],
  [-1, 0],
  [-1, -1],
  [1, -1],
];

const shapes: Record<number, GridShape> = {};
export const shapeOf = (size: number): GridShape => (shapes[size] ??= grid(size));

export const same = (p: Span, q: Span) =>
  (p[0] === q[0] && p[1] === q[1]) || (p[0] === q[1] && p[1] === q[0]);

/** Every place each of `words` can be read, found in one pass. A palindrome counts once. */
export function locateAll(grid: string, size: number, words: string[]): Span[][] {
  const found: Span[][] = words.map(() => []);
  const starts: Record<string, number[]> = {};
  words.forEach((w, i) => {
    starts[w[0]] = starts[w[0]] ?? [];
    starts[w[0]].push(i);
  });
  for (let a = 0; a < grid.length; a++) {
    const here = starts[grid[a]];
    if (!here) continue;
    const r = Math.floor(a / size);
    const c = a % size;
    for (const i of here) {
      const w = words[i];
      const n = w.length - 1;
      for (const [dr, dc] of DIRS) {
        const er = r + dr * n;
        const ec = c + dc * n;
        if (er < 0 || ec < 0 || er >= size || ec >= size) continue;
        const step = dr * size + dc;
        let k = 1;
        while (k <= n && grid[a + k * step] === w[k]) k++;
        if (k <= n) continue;
        const span: Span = [a, a + n * step];
        if (!found[i].some((f) => same(f, span))) found[i].push(span);
      }
    }
  }
  return found;
}

export const locate = (grid: string, size: number, word: string): Span[] =>
  locateAll(grid, size, [word])[0];

/** The end cell of the straight line from `a` that best follows a drag to `b`. */
export function snap(size: number, a: number, b: number): number {
  const g = shapeOf(size);
  const dr = g.row(b) - g.row(a);
  const dc = g.col(b) - g.col(a);
  const eighth = Math.round(Math.atan2(dr, dc) / (Math.PI / 4));
  const d: Dir = [
    Math.round(Math.sin((eighth * Math.PI) / 4)),
    Math.round(Math.cos((eighth * Math.PI) / 4)),
  ];
  let n = Math.round(d[0] && d[1] ? (Math.abs(dr) + Math.abs(dc)) / 2 : g.distance(a, b));
  while (n > 0 && g.step(a, d, n) < 0) n--;
  return g.step(a, d, n);
}

/** The letters along a span. */
export const spell = (letters: string, size: number, [a, b]: Span) =>
  (shapeOf(size).line(a, b) ?? []).map((i) => letters[i]).join('');
