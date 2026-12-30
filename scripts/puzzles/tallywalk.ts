// Generates Tallywalk puzzles: a random walk through every square, mushrooms
// spread along it, and enough numbers that only that walk fits.
import { grid, type Random, type Strength } from 'zolvery';
import { search } from '../../games/tallywalk/trail';
import { fill, sameBoard } from './bank';

const LEVELS = {
  easy: { n: 5, food: 5, trees: 0, want: 6, most: 7, least: 0, cap: 800 },
  medium: { n: 6, food: 7, trees: 2, want: 8, most: 10, least: 50, cap: 1500 },
  hard: { n: 7, food: 9, trees: 3, want: 11, most: 13, least: 150, cap: 4000 },
};

function wander(near: number[][], cells: number[], random: Random): number[] | null {
  const seen = new Set<number>();
  const path = [random.pick(cells)];
  seen.add(path[0]);
  let left = 400;
  const free = (i: number) => near[i].filter((j) => !seen.has(j));
  const go = (): boolean => {
    if (path.length === cells.length) return true;
    if (--left < 0) return false;
    const next = random.shuffle(free(path[path.length - 1]));
    next.sort((a, b) => free(a).length - free(b).length);
    for (const j of next) {
      seen.add(j);
      path.push(j);
      if (go()) return true;
      path.pop();
      seen.delete(j);
    }
    return false;
  };
  if (!go()) return null;
  // Backbite moves even out the walk.
  for (let k = 0; k < cells.length * 40; k++) {
    if (random.next() < 0.5) path.reverse();
    const i = path.indexOf(random.pick(near[path[path.length - 1]]));
    if (i < path.length - 2) path.push(...path.splice(i + 1).reverse());
  }
  return path;
}

function make(level: Strength, random: Random): string | null {
  const { n, food, trees, want, most, least, cap } = LEVELS[level];
  const g = grid(n);
  const wood = new Set<number>();
  for (const c of random.shuffle(g.cells)) {
    if (wood.size >= trees) break;
    const around = g.neighbors(c);
    if (around.length === 4 && !around.some((j) => wood.has(j))) wood.add(c);
  }
  const near = g.cells.map((i) => g.neighbors(i).filter((j) => !wood.has(j)));
  const path = wander(
    near,
    g.cells.filter((i) => !wood.has(i)),
    random,
  );
  if (!path) return null;
  const len = path.length;
  let turns = 0;
  for (let i = 2; i < len; i++) if (path[i] - path[i - 1] !== path[i - 1] - path[i - 2]) turns++;
  if (turns < len * 0.35) return null;

  const map = g.fill((i) => (wood.has(i) ? '#' : '.'));
  map[path[0]] = 'S';
  map[path[len - 1]] = 'H';
  for (let f = 0; f < food; f++) {
    const a = 1 + Math.floor((f * (len - 2)) / food);
    const b = 1 + Math.floor(((f + 1) * (len - 2)) / food);
    map[path[random.int(a, b - 1)]] = '*';
  }
  const held = g.fill(0);
  let k = 0;
  for (const i of path) {
    if (map[i] === '*') k++;
    held[i] = k;
  }
  const spots = path.filter((i) => map[i] === '.');
  const show = (i: number) => {
    map[i] = String(held[i]);
  };
  const one = (nodes: number) => {
    const r = search(map.join(''), 2, nodes);
    return !r.cut && r.found === 1;
  };
  spots.forEach(show);
  if (!one(cap)) return null;
  for (const i of random.shuffle(spots)) {
    map[i] = '.';
    if (!one(Math.min(cap, 2000))) show(i);
  }
  // Put back numbers that spread over the walk and the board.
  const shown = spots.filter((i) => map[i] !== '.');
  if (shown.length > most) return null;
  while (shown.length < want) {
    let best = -1;
    let top = -Infinity;
    for (const i of spots) {
      if (map[i] !== '.') continue;
      const same = shown.filter((x) => held[x] === held[i]).length;
      const beside = shown.filter((x) => near[i].includes(x)).length;
      const edge = held[i] === 0 || held[i] === food ? 1.5 : 0;
      const score = random.next() * 2 - same * 3 - beside * 4 - edge;
      if (score > top) {
        top = score;
        best = i;
      }
    }
    show(best);
    shown.push(best);
  }
  const r = search(map.join(''), 2, cap);
  if (r.cut || r.found !== 1 || r.tried < least) return null;
  return map.join('');
}

await fill('tallywalk', { make, same: sameBoard });
