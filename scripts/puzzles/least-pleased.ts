// Generates islands for Least Pleased and finds the best split of each.
// Islands are kept when handing each animal its favorite land falls well short.
import { generate, type Point, type Random, type Strength, scatter } from 'zolvery';
import {
  balance,
  favorites,
  type Island,
  LOVE,
  score,
  value,
  write,
} from '../../games/least-pleased/island';
import {
  makeRegions,
  type RegionMap,
  regionMap,
  spreadTerrain,
} from '../../games/least-pleased/regions';
import { fill } from './bank';
import { solve } from './least-pleased-solve';

interface Level {
  count: number;
  bays: number;
  /** How far the best split beats the best one that hands out the most favorites. */
  gap: number;
  /** How far it beats always feeding the least pleased. */
  edge: number;
  /** Most splits that reach the best score. */
  ways: number;
  /** Most parcels given to an animal that gets nothing from them. */
  waste: number;
  low: number;
  high: number;
}

const LEVELS: Record<Strength, Level> = {
  easy: { count: 10, bays: 0.4, gap: 1, edge: 0, ways: 8, waste: 1, low: 5, high: 8 },
  medium: { count: 12, bays: 0.6, gap: 2, edge: 1, ways: 5, waste: 2, low: 6, high: 10 },
  hard: { count: 14, bays: 0.7, gap: 3, edge: 2, ways: 3, waste: 3, low: 7, high: 11 },
};

let shape: { level: Strength; points: Point[]; map: RegionMap; uses: number } | null = null;

function cast(r: Random): number[] {
  // One lover of each kind of land.
  return r.shuffle([0, 1, 2]).map((land) => land * 2 + r.int(0, 1));
}

function counts(r: Random, n: number): number[] {
  const c = [2, 2, 2];
  for (let k = 6; k < n; k++) c[r.int(0, 2)]++;
  return c;
}

await fill('least-pleased', {
  same: (p) => p.split(' ')[0],
  make(level, r) {
    const L = LEVELS[level];
    if (!shape || shape.level !== level || shape.uses-- <= 0) {
      const points = makeRegions(r, { count: L.count, bays: L.bays });
      if (!points) return null;
      shape = { level, points, map: regionMap(points, false), uses: 25 };
    }
    const { points, map } = shape;
    const near = map.neighbors;
    const cells = points.map((_, i) => i);
    const made = generate<string | null>(r, {
      tries: 1,
      fallback: null,
      make(q) {
        const who = cast(q);
        const land = spreadTerrain(q, near, counts(q, L.count), 0.3 + q.next() * 0.5);
        const homes = scatter(q, 3, {
          from: cells,
          gap: 2,
          apart: (a, b) => (a === b ? 0 : near[a].includes(b) ? 1 : 2),
        });
        if (homes.length < 3) return null;
        const s: Island = { points, near, land, cast: who, homes };
        // Nobody starts somewhere they hate.
        if (homes.some((h, k) => value(s, k, h) === 0)) return null;
        const naive = score(s, favorites(s));
        const greedy = score(s, balance(s));
        const top = solve(s);
        if (top.score < L.low || top.score > L.high) return null;
        if (top.score - top.fond < L.gap || top.score - naive < L.gap + 1) return null;
        if (top.score - greedy < L.edge || greedy < top.score / 2) return null;
        if (top.best.filter((k, i) => value(s, k, i) === 0).length > L.waste) return null;
        if (top.ways > L.ways) return null;
        // Every animal gets a real share and at least one favorite.
        for (let k = 0; k < 3; k++) {
          const mine = cells.filter((i) => top.best[i] === k);
          if (mine.length < 3 || !mine.some((i) => value(s, k, i) === LOVE)) return null;
        }
        return write(s, top.best);
      },
    });
    if (made) shape = null;
    return made;
  },
});
