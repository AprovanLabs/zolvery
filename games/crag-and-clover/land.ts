// Makes the land for a duel: a symmetric map in three heights, with a matching start for each side.
import {
  dealTerritoryGroups,
  type LandShape,
  type Random,
  routes,
  type TerritoryMap,
  territoryGraph,
  territoryMap,
} from 'zolvery';

export const MEADOW = 0;
export const HILL = 1;
export const CRAG = 2;
export const LEVELS = ['Meadow', 'Hill', 'Crag'];

/** Territories on a map. */
const COUNT = 28;
/** Territories of each height in one half of the map. */
const SHARES = [5, 5, 4];
/** Steps between the starts, as a share of the map's length. */
const APART = 0.6;

export interface Land {
  map: TerritoryMap;
  /** The height of each territory, from `MEADOW` to `CRAG`. */
  height: number[];
  /** The seat that starts on each territory, or -1. */
  owner: number[];
}

/** Steps from the nearest of `from` to every territory, or `far` where there is none. */
function stepsFrom(map: TerritoryMap, from: number[], far: number) {
  const g = territoryGraph(map);
  if (!from.length) return g.cells.map(() => far);
  return routes(g, from).steps.map((d) => (d < 0 ? far : Math.min(d, far)));
}

/**
 * Gives every territory of a symmetric map one of three heights, rising
 * inland and toward its mountains. `shares` counts each height in one half.
 */
export function raise(map: TerritoryMap, random: Random, shares = SHARES): number[] {
  const g = territoryGraph(map);
  const sym = g.symmetry!;
  const ts = map.territories;
  const inland = stepsFrom(
    map,
    g.cells.filter((i) => ts[i].coast),
    3,
  );
  const peaks = stepsFrom(
    map,
    g.cells.filter((i) => ts[i].terrain === 'mountain'),
    4,
  );
  const raw = g.cells.map(
    (i) => (ts[i].terrain === 'mountain' ? 10 : 0) + inland[i] * 1.5 - peaks[i] + random.next(),
  );
  const order = sym.half.slice().sort((a, b) => raw[a] - raw[b] || a - b);
  const height = g.cells.map(() => MEADOW);
  let k = 0;
  shares.forEach((n, h) => {
    for (let j = 0; j < n && k < order.length; j++) height[order[k++]] = h;
  });
  return sym.copy(height);
}

/** The most steps between any two territories. */
function length(map: TerritoryMap) {
  const g = territoryGraph(map);
  // Two sweeps from an end find the length closely enough.
  const end = (from: number) => {
    const { reached, steps } = routes(g, from);
    const last = reached[reached.length - 1] ?? from;
    return [last, steps[last]];
  };
  return end(end(0)[0])[1];
}

/** A new map for a duel. Its regions follow the heights, so contours divide them. */
export function makeLand(random: Random, shape?: LandShape): Land {
  const map = territoryMap(random, {
    count: COUNT,
    shape: shape ?? ['mainland', 'isthmus', 'ring'],
    symmetry: 'half-turn',
    landFront: 3,
    regions: 1,
    mountains: 0.2,
    rivers: 0,
    crossings: 0,
    harbors: 0,
    passes: false,
  });
  const height = raise(map, random);
  const apart = Math.max(3, Math.round(length(map) * APART));
  const deal = dealTerritoryGroups(map, 2, random, {
    each: 1,
    gap: [apart - 1, apart + 1],
    fits: (i) => height[i] === HILL,
  });
  const owner = deal.owner.slice();
  // The first seat always starts in the lower half.
  if (!map.half!.includes(deal.starts[0]))
    for (let i = 0; i < owner.length; i++) if (owner[i] >= 0) owner[i] = 1 - owner[i];

  map.regions = LEVELS.map((name, h) => ({
    name,
    territories: height.flatMap((v, i) => (v === h ? [i] : [])),
  }));
  map.territories.forEach((t, i) => {
    t.region = height[i];
    t.terrain = height[i] === CRAG ? 'mountain' : 'plain';
  });
  return { map, height, owner };
}
