// Cut the Cart Road: build road to villages, or ride out and cut your rival's.
import {
  flood,
  type Result,
  refuse,
  routes,
  type Seat,
  type TerritoryMap,
  territoryGraph,
} from 'zolvery';
import type { Land } from './land';

/** Turns each player gets. */
export const EACH = 14;
export const TURNS = EACH * 2;
/** Steps a rider may take in a turn. */
export const RIDE = 3;
/** Points the second player starts with. */
export const HEAD_START = 1;

export interface Act {
  seat: Seat;
  kind: 'build' | 'ride';
  at: number;
  /** The territories a rider passed, both ends included. */
  path: number[];
  /** Rival road removed, the territory hit first. */
  cut: number[];
  /** Points scored after it. */
  earned: number;
  /** The seat that had to pass after it, or -1. */
  passed: number;
}

export interface State {
  map: TerritoryMap;
  homes: number[];
  villages: number[];
  /** The seat whose road is on each territory, or -1. */
  road: number[];
  riders: number[];
  scores: number[];
  /** Turns gone by, passes included. */
  made: number;
  turn: Seat;
  last: Act | null;
}

/** What stays the same about a map all game. */
export interface Ground {
  size: number;
  near: number[][];
  /** Cost of stepping onto each neighbor. */
  cost: number[][];
  high: boolean[];
  village: boolean[];
  villages: number[];
  homes: number[];
  /** Steps between every pair of territories, row by row. */
  far: Uint8Array;
  neighbors(i: number): number[];
}

const grounds = new WeakMap<TerritoryMap, Ground>();

export function groundOf(s: Pick<State, 'map' | 'homes' | 'villages'>): Ground {
  const known = grounds.get(s.map);
  if (known && known.homes === s.homes && known.villages === s.villages) return known;
  const g = territoryGraph(s.map);
  const near = g.cells.map((i) => g.neighbors(i));
  const far = new Uint8Array(g.size * g.size);
  for (const i of g.cells) far.set(routes(g, i).steps, i * g.size);
  const made: Ground = {
    size: g.size,
    near,
    cost: g.cells.map((i) => near[i].map((j) => (g.border(i, j) === 'open' ? 1 : 2))),
    high: s.map.territories.map((t) => t.terrain === 'mountain'),
    village: g.cells.map((i) => s.villages.includes(i)),
    villages: s.villages,
    homes: s.homes,
    far,
    neighbors: (i) => near[i],
  };
  grounds.set(s.map, made);
  return made;
}

export interface Board {
  road: ArrayLike<number>;
  riders: ArrayLike<number>;
}

/** Territories `seat` may build road on. */
export function builds(g: Ground, b: Board, seat: Seat): number[] {
  const out: number[] = [];
  const foe = b.riders[1 - seat];
  for (let i = 0; i < g.size; i++) {
    if (b.road[i] >= 0 || i === foe) continue;
    const near = g.near[i];
    for (let k = 0; k < near.length; k++)
      if (b.road[near[k]] === seat) {
        out.push(i);
        break;
      }
  }
  return out;
}

/** Where `seat`'s rider may go. Mountains and rival road end the ride. */
export function rides(g: Ground, b: Board, seat: Seat) {
  const foe = 1 - seat;
  return routes(g, b.riders[seat], {
    most: RIDE,
    open: (i) => i !== b.riders[foe] && i !== g.homes[foe],
    halt: (i) => g.high[i] || b.road[i] === foe,
    cost: (i, from) => g.cost[from][g.near[from].indexOf(i)],
  });
}

/** Road `seat` loses when `at` is cut, `at` first. */
export function cuts(g: Ground, road: ArrayLike<number>, seat: Seat, at: number): number[] {
  if (road[at] !== seat || at === g.homes[seat]) return [];
  const kept = new Uint8Array(g.size);
  kept[g.homes[seat]] = 1;
  for (const i of flood(g, g.homes[seat], (j) => j !== at && road[j] === seat)) kept[i] = 1;
  const out = [at];
  for (let i = 0; i < g.size; i++) if (road[i] === seat && !kept[i] && i !== at) out.push(i);
  return out;
}

/** Villages on `seat`'s road. */
export function income(g: Ground, road: ArrayLike<number>, seat: Seat): number {
  let n = 0;
  for (let k = 0; k < g.villages.length; k++) if (road[g.villages[k]] === seat) n++;
  return n;
}

export function start(land: Land): State {
  const road = land.map.territories.map(() => -1);
  land.homes.forEach((h, seat) => {
    road[h] = seat;
  });
  return {
    map: land.map,
    homes: land.homes,
    villages: land.villages,
    road,
    riders: land.homes.slice(),
    scores: [0, HEAD_START],
    made: 0,
    turn: 0,
    last: null,
  };
}

export const over = (s: State) => s.made >= TURNS;

/** Turns `seat` has left. */
export const left = (s: State, seat: Seat) =>
  Math.max(0, EACH - Math.floor((s.made + 1 - seat) / 2));

const stuck = (g: Ground, s: State, seat: Seat) =>
  !builds(g, s, seat).length && !rides(g, s, seat).reached.length;

export function act(s: State, seat: Seat, kind: Act['kind'], at: number) {
  const g = groundOf(s);
  if (!Number.isInteger(at) || at < 0 || at >= g.size) refuse('Pick a territory');
  let path: number[] = [];
  let cut: number[] = [];
  if (kind === 'build') {
    if (s.road[at] >= 0) refuse('There is a road here already');
    if (at === s.riders[1 - seat]) refuse('Their rider is in the way');
    if (!g.near[at].some((j) => s.road[j] === seat)) refuse('Build beside your road');
    s.road[at] = seat;
  } else {
    const way = rides(g, s, seat);
    if (at === s.riders[seat] || way.steps[at] < 0) refuse("Your rider can't reach that");
    path = way.path(at)!.reverse();
    s.riders[seat] = at;
    cut = cuts(g, s.road, 1 - seat, at);
    for (const i of cut) s.road[i] = -1;
  }
  const earned = income(g, s.road, seat);
  s.scores[seat] += earned;
  s.made++;
  let passed = -1;
  // Whoever can't move passes, and villages keep paying.
  while (s.made < TURNS && stuck(g, s, s.made & 1)) {
    const p = s.made & 1;
    if (passed < 0) passed = p;
    s.scores[p] += income(g, s.road, p);
    s.made++;
  }
  s.turn = s.made & 1;
  s.last = { seat, kind, at, path, cut, earned, passed };
}

export function outcome(s: State): Result | null {
  if (!over(s)) return null;
  const [a, b] = s.scores;
  if (a === b) return { winners: [1], label: `${a}–${b}, tie goes to the second player` };
  return { winners: [a > b ? 0 : 1], label: `${Math.max(a, b)}–${Math.min(a, b)}` };
}
