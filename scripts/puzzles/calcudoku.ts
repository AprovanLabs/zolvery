// Generates Calcudoku puzzles: fill a Latin square, split it into groups,
// choose an operation for each, and keep boards that reasoning alone solves.
import { grid, onlySolution, type Random, type Strength } from 'zolvery';
import {
  type Cage,
  deducer,
  made,
  type Op,
  open,
  type Puzzle,
  read,
  search,
  spell,
  turn,
} from '../../games/calcudoku/cages';
import { fill } from './bank';

// `sizes` weighs group sizes 2, 3, and 4. `ops` weighs +, -, *, /.
// `left` bounds how many cells stay open after the plainest steps.
const LEVELS = {
  easy: { size: 4, singles: 1, sizes: [8, 2, 0], ops: [5, 3, 2, 1], left: [0, 0] },
  medium: { size: 5, singles: 1, sizes: [7, 3, 0], ops: [4, 3, 3, 2], left: [0, 8] },
  hard: { size: 6, singles: 0, sizes: [6, 4, 1], ops: [3, 3, 4, 2], left: [6, 36] },
};
const OPS: Op[] = ['+', '-', '*', '/'];

function weigh(random: Random, w: number[]) {
  let x = random.next() * w.reduce((a, b) => a + b, 0);
  for (let i = 0; i < w.length; i++) {
    x -= w[i];
    if (x < 0) return i;
  }
  return w.length - 1;
}

function square(n: number, random: Random): number[] | null {
  const out = Array<number>(n * n).fill(0);
  const rows = Array<number>(n).fill(0);
  const cols = Array<number>(n).fill(0);
  let tries = 0;
  const go = (i: number): boolean => {
    if (i === n * n) return true;
    if (++tries > 500) return false;
    const r = Math.floor(i / n);
    const c = i % n;
    for (const d of random.shuffle(Array.from({ length: n }, (_, k) => k + 1))) {
      const b = 1 << d;
      if ((rows[r] | cols[c]) & b) continue;
      rows[r] |= b;
      cols[c] |= b;
      out[i] = d;
      if (go(i + 1)) return true;
      rows[r] ^= b;
      cols[c] ^= b;
    }
    return false;
  };
  return go(0) ? out : null;
}

function make(level: Strength, random: Random): string | null {
  const o = LEVELS[level];
  const n = o.size;
  const answer = square(n, random);
  if (!answer) return null;
  const g = grid(n);
  const owner = g.fill(-1);
  const groups: number[][] = [];
  for (const start of random.shuffle(g.cells)) {
    if (owner[start] >= 0) continue;
    const want = 2 + weigh(random, o.sizes);
    const cells = [start];
    owner[start] = groups.length;
    while (cells.length < want) {
      const free = cells.flatMap((i) => g.neighbors(i)).filter((j) => owner[j] < 0);
      if (!free.length) break;
      const j = random.pick(free);
      owner[j] = groups.length;
      cells.push(j);
    }
    groups.push(cells);
  }
  // Fold spare single cells into a neighbor.
  let singles = 0;
  for (const cells of groups) {
    if (cells.length !== 1) continue;
    if (singles < o.singles && random.next() < 0.7) {
      singles++;
      continue;
    }
    const near = g.neighbors(cells[0]).filter((j) => groups[owner[j]].length < (n > 5 ? 4 : 3));
    if (!near.length) return null;
    groups[owner[random.pick(near)]].push(cells.pop()!);
  }

  const cages = groups
    .filter((c) => c.length)
    .map((cells): Cage => {
      const v = cells.map((i) => answer[i]);
      if (v.length === 1) return { cells, target: v[0], op: '' };
      const w = OPS.map((op, k) => {
        const t = made(op, v);
        if ((op === '-' || op === '/') && v.length !== 2) return 0;
        if (op === '/' && !Number.isInteger(t)) return 0;
        if (op === '*' && (t > 120 || (t === v[0] * v[1] && v.includes(1) && random.next() < 0.7)))
          return 0;
        return op === '/' ? o.ops[k] * 2 : o.ops[k];
      });
      const op = OPS[weigh(random, w)];
      return { cells, target: made(op, v), op };
    });
  if (new Set(cages.map((c) => c.op).filter(Boolean)).size < 3) return null;

  const p: Puzzle = read(spell({ size: n, cages }));
  const d = deducer(p);
  if (!d) return null;
  const s = d.start();
  if (!d.settle(s, false)) return null;
  const left = open(s);
  if (left < o.left[0] || left > o.left[1]) return null;
  if (left && (!d.settle(s, true) || open(s))) return null;
  const found = onlySolution(search(p, 2, 1));
  return found && found.join() === answer.join() ? spell(p) : null;
}

await fill('calcudoku', {
  make,
  same: (p) => [0, 1, 2, 3, 4, 5, 6, 7].map((w) => turn(p, w)).sort()[0],
});
