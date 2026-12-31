// Generates gardens for One Leaky Can and finds the best walk through each.
// Gardens are kept when planning beats heading for the nearest good flower.
import type { Strength } from 'zolvery';
import {
  type Garden,
  g,
  greedy,
  N,
  ROCK,
  WORTH,
  walk,
  write,
} from '../../games/one-leaky-can/garden';
import { fill, sameBoard } from './bank';

const LEVELS: Record<Strength, { drops: number; flowers: number[]; rocks: number; gap: number }> = {
  easy: { drops: 10, flowers: [1, 1, 1, 1, 2, 2, 2], rocks: 2, gap: 2 },
  medium: { drops: 12, flowers: [1, 1, 1, 2, 2, 2, 3, 3], rocks: 3, gap: 3 },
  hard: { drops: 14, flowers: [1, 1, 2, 2, 2, 2, 3, 3, 3], rocks: 3, gap: 4 },
};

const NEAR = g.cells.map((i) => g.neighbors(i));

function solve(gd: Garden): { score: number; route: number[] } {
  const { bed } = gd;
  const flowers = g.cells.filter((i) => bed[i] > 0);
  const wet = g.fill(0);
  const seen = new Set<number>();
  const cur: number[] = [];
  let score = 0;
  let route: number[] = [];
  const val = (i: number) => (bed[i] > 0 && wet[i] === bed[i] ? WORTH[bed[i]] : 0);
  const go = (at: number, back: number, left: number, now: number) => {
    if (now > score || (now === score && now > 0 && cur.length < route.length)) {
      score = now;
      route = cur.slice();
    }
    let key = at * 26 + back + 1;
    for (const f of flowers) key = key * 5 + Math.min(wet[f], bed[f] + 1);
    key = key * 16 + left;
    if (seen.has(key)) return;
    seen.add(key);
    if (!left) return;
    for (const j of NEAR[at]) {
      if (j === back || bed[j] === ROCK) continue;
      const was = val(j);
      wet[j]++;
      cur.push(j);
      go(j, at, left - 1, now - was + val(j));
      cur.pop();
      wet[j]--;
    }
  };
  go(gd.tap, -1, gd.drops, 0);
  return { score, route };
}

await fill('one-leaky-can', {
  make(level, random) {
    const L = LEVELS[level];
    const cells = random.shuffle(g.cells);
    const bed = g.fill(0);
    const tap = cells[0];
    L.flowers.forEach((v, k) => {
      bed[cells[k + 1]] = v;
    });
    for (let k = 0; k < L.rocks; k++) bed[cells[N * N - 1 - k]] = ROCK;
    // No dead ends to get stuck in.
    for (const i of g.cells)
      if (bed[i] !== ROCK && NEAR[i].filter((j) => bed[j] !== ROCK).length < 2) return null;
    const gd = { bed, tap, drops: L.drops };
    const easy = walk(gd, greedy(gd)).score;
    const top = solve(gd);
    if (top.score - easy < L.gap || top.route.length < L.drops - 2) return null;
    const w = walk(gd, top.route);
    if (w.blooms < 3) return null;
    if (level !== 'easy' && !g.cells.some((i) => bed[i] === 3 && w.wet[i] === 3)) return null;
    return write(gd, top.route);
  },
  same: (p) => sameBoard(p.split(' ')[0]),
});
