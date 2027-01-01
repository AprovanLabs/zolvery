// The land the wagon crosses: an island whose regions each carry a suit and points.
import { generate, type Random, routes, SUITS, type Suit } from 'zolvery';
import { ground, type Island, makeIsland } from './regions';

export interface Land extends Island {
  suits: Suit[];
  /** What each region pays. The start pays nothing. */
  points: number[];
  start: number;
}

const ROWS = [
  [3, 4, 5, 4],
  [4, 3, 4, 5],
  [5, 4, 3, 4],
  [4, 5, 4, 5],
  [4, 5, 4, 3],
  [5, 4, 5, 4],
];

/** Where the wagon may go next: unvisited neighbors, or the nearest unvisited regions when boxed in. */
export function ahead(near: readonly number[][], route: readonly number[]): number[] {
  const here = route[route.length - 1];
  const open = near[here].filter((i) => !route.includes(i));
  if (open.length) return open;
  const way = routes(ground(near), here);
  const first = way.reached.find((i) => !route.includes(i));
  if (first === undefined) return [];
  return way.reached.filter((i) => way.steps[i] === way.steps[first] && !route.includes(i));
}

/** How often a wandering wagon has a real choice over `steps` moves. */
function roomy(near: readonly number[][], start: number, steps: number, random: Random) {
  let choices = 0;
  let stuck = 0;
  for (let w = 0; w < 6; w++) {
    const route = [start];
    for (let k = 0; k < steps; k++) {
      const here = route[route.length - 1];
      const next = ahead(near, route);
      if (!near[here].includes(next[0])) stuck++;
      else if (next.length > 1) choices++;
      route.push(random.pick(next));
    }
  }
  return choices - stuck * 4;
}

function fill(island: Island, start: number, random: Random): Land {
  const n = island.at.length;
  const suits = random.shuffle(Array.from({ length: n }, (_, i) => SUITS[i % 4]));
  const bag = random.shuffle(Array.from({ length: n - 1 }, (_, i) => (i % 3) + 1));
  const points = island.at.map((_, i) => (i === start ? 0 : bag.pop()!));
  return { ...island, suits, points, start };
}

/** Higher when neighbors differ in suit and worth, so each stop offers a trade. */
function variety(land: Land): number {
  let score = 0;
  land.near.forEach((near, i) => {
    const suits = new Set<Suit>();
    const worth = new Set<number>();
    for (const j of near) {
      if (j === land.start) continue;
      suits.add(land.suits[j]);
      worth.add(land.points[j]);
      if (j > i && land.suits[j] === land.suits[i]) score -= 4;
      if (j > i && land.points[j] === 3 && land.points[i] === 3) score -= 2;
    }
    score += suits.size * 2 + worth.size * 2;
    if (i === land.start) score += suits.size * 3 + worth.size * 3;
  });
  return score;
}

/** A fresh map for a hand of `steps` moves. */
export function makeLand(random: Random, steps: number): Land {
  const island = makeIsland(random, { rows: ROWS });
  const starts = island.near.map((_, i) => i).filter((i) => island.near[i].length >= 3);
  const start = generate(random, {
    make: (r) => r.pick(starts),
    score: (i) => roomy(island.near, i, steps, random),
    tries: 6,
    fallback: starts[0],
  });
  return generate(random, {
    make: (r) => fill(island, start, r),
    score: variety,
    tries: 16,
    fallback: () => fill(island, start, random),
  });
}
