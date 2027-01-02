// Makes the land for a duel: a symmetric map with a home for each side and villages in matched pairs.
import {
  dealTerritoryGroups,
  type LandShape,
  type Random,
  routes,
  type TerritoryMap,
  territoryGraph,
  territoryMap,
} from 'zolvery';

const COUNT = 28;
/** Pairs of villages. */
const PAIRS = 3;
/** Steps between the homes, as a share of the map's length. */
const APART = 0.75;

export interface Land {
  map: TerritoryMap;
  /** Each seat's home. */
  homes: number[];
  villages: number[];
}

/** The most steps between any two territories. */
function length(map: TerritoryMap) {
  const g = territoryGraph(map);
  const end = (from: number) => {
    const { reached, steps } = routes(g, from);
    const last = reached[reached.length - 1] ?? from;
    return [last, steps[last]];
  };
  return end(end(0)[0])[1];
}

/**
 * Chooses `pairs` matching pairs of territories on a symmetric map, kept apart
 * from each other and from `homes` and favoring land between the homes.
 */
export function pairSites(
  map: TerritoryMap,
  homes: readonly number[],
  random: Random,
  pairs = PAIRS,
  gap = 2,
): number[] {
  const g = territoryGraph(map);
  const sym = g.symmetry!;
  const [a, b] = homes.map((h) => routes(g, h).steps);
  const worth = new Map(
    sym.half.map((i) => [i, random.next() * 2 - Math.abs(a[i] - b[i]) * 0.7] as const),
  );
  const order = sym.half.slice().sort((x, y) => worth.get(y)! - worth.get(x)! || x - y);
  const far = new Map(sym.half.map((i) => [i, routes(g, i).steps]));
  const out: number[] = [];
  for (let d = gap; d >= 1 && out.length < pairs * 2; d--)
    for (const i of order) {
      if (out.length >= pairs * 2) break;
      const twin = sym.twin(i);
      const steps = far.get(i)!;
      if (out.includes(i) || steps[twin] < d || Math.min(a[i], b[i]) < d) continue;
      if (out.some((j) => steps[j] < d)) continue;
      out.push(i, twin);
    }
  return out;
}

export function makeLand(random: Random, shape?: LandShape): Land {
  const map = territoryMap(random, {
    count: COUNT,
    shape: shape ?? ['mainland', 'isthmus', 'ring'],
    symmetry: 'half-turn',
    landFront: 2,
    regions: 1,
    mountains: 0.2,
    rivers: 4,
    crossings: 0,
    harbors: 0,
    passes: false,
  });
  const apart = Math.max(4, Math.round(length(map) * APART));
  const { starts } = dealTerritoryGroups(map, 2, random, {
    each: 1,
    gap: [apart - 1, apart + 1],
    fits: (i) => map.territories[i].terrain !== 'mountain',
  });
  // The first seat always starts in the lower half.
  const homes = map.half!.includes(starts[0]) ? starts.slice() : [starts[1], starts[0]];
  const villages = pairSites(map, homes, random);
  // Villages stand on open ground, where they are easy to see.
  for (const v of villages) map.territories[v].terrain = 'plain';
  return { map, homes, villages };
}
