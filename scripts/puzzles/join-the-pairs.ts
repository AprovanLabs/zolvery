// Generates Join the Pairs puzzles: grow several paths at once until they
// fill the board, never letting a path run beside itself, and keep boards
// with exactly one solution.
import { grid, type Random, type Strength } from 'zolvery';
import { search } from '../../games/join-the-pairs/paths';
import { fill, sameBoard } from './bank';

const LEVELS = {
  easy: { n: 5, pairs: [4, 5], longest: 5, tries: [0, 60], cap: 300 },
  medium: { n: 6, pairs: [5, 6], longest: 8, tries: [45, 300], cap: 600 },
  hard: { n: 7, pairs: [5, 7], longest: 11, tries: [120, 700], cap: 900 },
};

function make(level: Strength, random: Random): string | null {
  const o = LEVELS[level];
  const g = grid(o.n);
  const near = g.cells.map((i) => g.neighbors(i));
  const count = random.int(o.pairs[0], o.pairs[1]);
  const owner = g.fill(0);
  const paths: number[][] = [];
  for (const i of random.shuffle(g.cells)) {
    if (paths.length === count) break;
    if (near[i].some((j) => owner[j])) continue;
    paths.push([i]);
    owner[i] = paths.length;
  }
  if (paths.length < count) return null;
  const fits = (k: number, j: number) =>
    !owner[j] && near[j].filter((x) => owner[x] === k + 1).length === 1;
  const grow = (k: number, front: boolean, j: number) => {
    owner[j] = k + 1;
    if (front) paths[k].unshift(j);
    else paths[k].push(j);
  };
  let left = g.size - count;
  while (left) {
    // Fill the tightest open square first, so none is stranded.
    let best: [number, boolean, number][] = [];
    let tight = 9;
    for (const j of g.cells) {
      if (owner[j]) continue;
      const room = near[j].filter((x) => !owner[x]).length;
      const ways: [number, boolean, number][] = [];
      for (const x of near[j]) {
        const k = owner[x] - 1;
        if (k < 0 || !fits(k, j)) continue;
        const p = paths[k];
        if (p[0] === x) ways.push([k, true, j]);
        else if (p[p.length - 1] === x) ways.push([k, false, j]);
      }
      if (!ways.length) {
        if (!room) return null;
        continue;
      }
      const score = room <= 1 ? room : 2;
      if (score < tight) {
        tight = score;
        best = ways;
      } else if (score === tight) best.push(...ways);
    }
    if (!best.length) return null;
    const [k, front, j] = random.pick(best);
    grow(k, front, j);
    left--;
  }
  const lengths = paths.map((p) => p.length);
  if (Math.min(...lengths) < 3 || Math.max(...lengths) < o.longest) return null;
  const map = g.fill('.');
  paths
    .map((p) => [p[0], p[p.length - 1]].sort((a, b) => a - b))
    .sort((a, b) => a[0] - b[0])
    .forEach(([a, b], k) => {
      map[a] = map[b] = String(k + 1);
    });
  const text = map.join('');
  const found = search(text, 2, o.cap);
  if (found.cut || found.found !== 1) return null;
  return found.tried >= o.tries[0] && found.tried <= o.tries[1] ? text : null;
}

await fill('join-the-pairs', { make, same: sameBoard });
