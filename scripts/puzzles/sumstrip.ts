// Generates Sumstrip puzzles: fills a grid, picks a strip in each row, and
// keeps the grids where several strips fit each row but only one set fits all.
import { onlySolution, type Random, type Strength } from 'zolvery';
import {
  deducer,
  type Field,
  mirror,
  options,
  search,
  spell,
  total,
} from '../../games/sumstrip/strips';
import { fill } from './bank';

const LEVELS = {
  // `open` bounds the spare strips across all rows, `sure` the rows with one strip.
  easy: { size: 4, top: 6, open: 3, most: 6, sure: 2, shared: 0.6, guess: false },
  medium: { size: 5, top: 7, open: 6, most: 10, sure: 1, shared: 0.9, guess: false },
  hard: { size: 6, top: 8, open: 9, most: 18, sure: 1, shared: 1, guess: true },
};

function make(level: Strength, random: Random): string | null {
  const o = LEVELS[level];
  const n = o.size;
  const f: Field = {
    size: n,
    nums: Array.from({ length: n * n }, () => random.int(1, o.top)),
    rows: [],
    cols: Array(n).fill(0),
  };
  for (let r = 0; r < n; r++) {
    const strips: [number, number, number][] = [];
    for (let from = 0; from < n; from++)
      for (let to = from; to < n; to++)
        if (to - from < n - 1) strips.push([from, to, total(f, r, from, to)]);
    // Prefer totals that more than one strip reaches, and strips longer than one.
    const shared = strips.filter(([, , sum]) => strips.filter((x) => x[2] === sum).length > 1);
    const long = shared.filter(([from, to]) => to > from);
    const pool =
      random.next() < o.shared && shared.length
        ? long.length && random.next() < 0.9
          ? long
          : shared
        : strips.filter(([a, b]) => b > a || random.next() < 0.3);
    const [from, to, sum] = random.pick(pool);
    f.rows.push(sum);
    for (let c = from; c <= to; c++) f.cols[c] += f.nums[r * n + c];
  }
  if (f.cols.includes(0)) return null;
  const all = options(f);
  const open = all.reduce((k, l) => k + l.length - 1, 0);
  if (open < o.open || open > o.most) return null;
  if (all.filter((l) => l.length === 1).length > o.sure) return null;
  const d = deducer(f, all);
  const can = d.start();
  d.narrow(can);
  const left = can.filter((l) => l.length > 1).length;
  if (o.guess ? left < 2 : left > 0) return null;
  return onlySolution(search(f)) ? spell(f) : null;
}

await fill('sumstrip', {
  make,
  same: (p) => [0, 1, 2, 3].map((w) => mirror(p, w)).sort()[0],
});
