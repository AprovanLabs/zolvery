import {
  COVERED,
  countsOf,
  deduce,
  type Field,
  pack,
  shapeOf,
  spell,
  uncover,
  unpack,
} from '../../games/clear-the-mines/field';
import type { Random, Strength } from '../../packages/kit/src/api';
import { fill } from './bank';

const PLAN: Record<
  Strength,
  { cols: number; rows: number; mines: number; pairs: [number, number]; opening: number }
> = {
  easy: { cols: 8, rows: 8, mines: 9, pairs: [0, 0], opening: 0.45 },
  medium: { cols: 9, rows: 10, mines: 15, pairs: [1, 4], opening: 0.4 },
  hard: { cols: 10, rows: 12, mines: 24, pairs: [4, 20], opening: 0.35 },
};

function make(level: Strength, r: Random): string | null {
  const { cols, rows, mines, pairs, opening } = PLAN[level];
  const g = shapeOf(rows, cols);
  const start = g.at(r.int(2, rows - 3), r.int(2, cols - 3));
  const spots = r.shuffle(g.cells.filter((i) => g.distance(i, start) > 1)).slice(0, mines);
  const f: Field = { cols, rows, start, mines: spots.sort((a, b) => a - b) };
  const counts = countsOf(f);
  if (counts.some((n) => n > 6 && n < 9)) return null;
  const seen = g.fill(COVERED);
  uncover(g, counts, seen, start);
  const first = seen.filter((v) => v !== COVERED).length;
  if (first < 12 || first > g.size * opening) return null;
  const known = new Uint8Array(g.size);
  let used = 0;
  let cleared = first;
  while (cleared < g.size - mines) {
    const found = deduce(rows, cols, seen, mines, known, pairs[1] > 0);
    if (!found.safe.length && !found.mines.length) return null;
    if (found.how === 2 && ++used > pairs[1]) return null;
    for (const i of found.mines) known[i] = 1;
    for (const i of found.safe) uncover(g, counts, seen, i);
    cleared = seen.filter((v) => v !== COVERED).length;
  }
  return used >= pairs[0] ? pack(f) : null;
}

const same = (p: string) => {
  const f = unpack(p);
  const flip = (i: number, w: number) => {
    const y = Math.floor(i / f.cols);
    const x = i % f.cols;
    return (w & 1 ? f.rows - 1 - y : y) * f.cols + (w & 2 ? f.cols - 1 - x : x);
  };
  return [0, 1, 2, 3]
    .map((w) =>
      spell({ ...f, start: 0, mines: f.mines.map((i) => flip(i, w)).sort((a, b) => a - b) }),
    )
    .sort()[0];
};

await fill('clear-the-mines', { make, same });
