// Generates Killer Sudoku puzzles: fill a 6 by 6 grid, split it into groups
// without repeats, and keep boards that reasoning alone solves.
import type { Random, Strength } from 'zolvery';
import {
  boxOf,
  CELLS,
  deducer,
  open,
  read,
  search,
  shape,
  spell,
  turn,
} from '../../games/killer-sudoku/cages';
import { fill } from './bank';

// `sizes` weighs groups of 2, 3, and 4. `left` bounds the cells still open
// after the plainest steps.
const LEVELS = {
  easy: { singles: [4, 5], sizes: [6, 4, 0], left: [0, 0] },
  medium: { singles: [1, 2], sizes: [6, 4, 1], left: [0, 10] },
  hard: { singles: [0, 0], sizes: [4, 5, 2], left: [8, 36] },
};

function weigh(random: Random, w: number[]) {
  let x = random.next() * w.reduce((a, b) => a + b, 0);
  for (let i = 0; i < w.length; i++) {
    x -= w[i];
    if (x < 0) return i;
  }
  return w.length - 1;
}

function square(random: Random): number[] {
  const out = Array<number>(CELLS).fill(0);
  const used = Array<number>(18).fill(0);
  const go = (i: number): boolean => {
    if (i === CELLS) return true;
    const r = shape.row(i);
    const c = 6 + shape.col(i);
    const b = 12 + boxOf(i);
    for (const d of random.shuffle([1, 2, 3, 4, 5, 6])) {
      const m = 1 << d;
      if ((used[r] | used[c] | used[b]) & m) continue;
      used[r] |= m;
      used[c] |= m;
      used[b] |= m;
      out[i] = d;
      if (go(i + 1)) return true;
      used[r] ^= m;
      used[c] ^= m;
      used[b] ^= m;
    }
    return false;
  };
  go(0);
  return out;
}

function make(level: Strength, random: Random): string | null {
  const o = LEVELS[level];
  const answer = square(random);
  const owner = shape.fill(-1);
  const groups: number[][] = [];
  const fits = (g: number[], i: number) => !g.some((j) => answer[j] === answer[i]);
  const cap = o.sizes[2] ? 4 : 3;
  for (const start of random.shuffle(shape.cells)) {
    if (owner[start] >= 0) continue;
    const want = 2 + weigh(random, o.sizes);
    const cells = [start];
    owner[start] = groups.length;
    while (cells.length < want) {
      const free = cells
        .flatMap((i) => shape.neighbors(i))
        .filter((j) => owner[j] < 0 && fits(cells, j));
      if (!free.length) break;
      const j = random.pick(free);
      owner[j] = groups.length;
      cells.push(j);
    }
    groups.push(cells);
  }
  for (const cells of groups) {
    if (cells.length !== 1) continue;
    const near = shape
      .neighbors(cells[0])
      .map((j) => groups[owner[j]])
      .filter((g) => g.length < cap && fits(g, cells[0]));
    if (!near.length) return null;
    random.pick(near).push(cells.pop()!);
  }
  const list = groups.filter((g) => g.length);
  // Give away a few numbers by taking an end cell off a larger group.
  const singles = random.int(o.singles[0], o.singles[1]);
  const taken: number[] = [];
  for (const g of random.shuffle(list.filter((g) => g.length === 3))) {
    if (taken.length === singles) break;
    const end = g.find((i) => {
      const [x, y] = g.filter((j) => j !== i);
      return shape.neighbors(x).includes(y) && !taken.some((t) => shape.distance(t, i) < 2);
    });
    if (end === undefined) continue;
    g.splice(g.indexOf(end), 1);
    taken.push(end);
    list.push([end]);
  }
  if (taken.length < singles) return null;
  const text = spell({
    cages: list.map((cells) => ({ cells, total: cells.reduce((a, i) => a + answer[i], 0) })),
  });
  const p = read(text);
  const d = deducer(p);
  const s = d.start();
  if (!d.settle(s, false)) return null;
  const left = open(s);
  if (left < o.left[0] || left > o.left[1]) return null;
  if (left && (!d.settle(s, true) || open(s))) return null;
  const found = search(p, 2, 1);
  return found.found === 1 && found.list[0].join() === answer.join() ? text : null;
}

await fill('killer-sudoku', {
  make,
  same: (p) => [0, 1, 2, 3].map((w) => turn(p, w)).sort()[0],
});
