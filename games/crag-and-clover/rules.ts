// Crag and Clover: low land pays most, and high land takes it from above.
import { type Result, refuse, type Seat, type TerritoryMap, territoryGraph } from 'zolvery';
import type { Land } from './land';

/** Turns each player gets. */
export const EACH = 11;
export const TURNS = EACH * 2;
/** Points for a meadow, a hill, and a crag. */
export const WORTH = [3, 2, 1];
/** Steps from your own land that you may claim. */
export const REACH = 2;

export interface Claim {
  seat: Seat;
  at: number;
  /** Territories it took from the rival. */
  took: number[];
  /** The seat that had to pass after it, or -1. */
  passed: number;
}

export interface State {
  map: TerritoryMap;
  height: number[];
  /** The seat holding each territory, or -1. */
  owner: number[];
  /** Turns gone by, passes included. */
  made: number;
  turn: Seat;
  last: Claim | null;
}

/** Neighbors and reach of every territory, worked out once per map. */
export interface Ground {
  size: number;
  near: number[][];
  /** Territories within `REACH` steps. */
  reach: number[][];
  height: number[];
  worth: number[];
}

const grounds = new WeakMap<TerritoryMap, Ground>();

export function groundOf(s: Pick<State, 'map' | 'height'>): Ground {
  const known = grounds.get(s.map);
  if (known && known.height === s.height) return known;
  const g = territoryGraph(s.map);
  const near = g.cells.map((i) => g.neighbors(i));
  const reach = g.cells.map((i) => {
    const out: number[] = [];
    const seen = new Uint8Array(g.size);
    seen[i] = 1;
    let ring = [i];
    for (let d = 0; d < REACH; d++) {
      const next: number[] = [];
      for (const a of ring)
        for (const b of near[a])
          if (!seen[b]) {
            seen[b] = 1;
            next.push(b);
            out.push(b);
          }
      ring = next;
    }
    return out;
  });
  const made = {
    size: g.size,
    near,
    reach,
    height: s.height,
    worth: s.height.map((h) => WORTH[h]),
  };
  grounds.set(s.map, made);
  return made;
}

type Cells = ArrayLike<number>;

/** Empty territories `seat` may claim. */
export function open(g: Ground, owner: Cells, seat: Seat): number[] {
  const seen = new Uint8Array(g.size);
  const out: number[] = [];
  for (let i = 0; i < g.size; i++) {
    if (owner[i] !== seat) continue;
    const r = g.reach[i];
    for (let k = 0; k < r.length; k++) {
      const j = r[k];
      if (owner[j] < 0 && !seen[j]) {
        seen[j] = 1;
        out.push(j);
      }
    }
  }
  return out;
}

/**
 * Rival territories that claiming `at` takes: lower neighbors, and neighbors
 * as high that touch two of the claimer's territories.
 */
export function takes(g: Ground, owner: Cells, seat: Seat, at: number): number[] {
  const out: number[] = [];
  const rival = 1 - seat;
  const h = g.height[at];
  const near = g.near[at];
  for (let k = 0; k < near.length; k++) {
    const j = near[k];
    if (owner[j] !== rival) continue;
    const hj = g.height[j];
    if (hj < h) out.push(j);
    else if (hj === h) {
      const around = g.near[j];
      for (let q = 0; q < around.length; q++)
        if (owner[around[q]] === seat) {
          out.push(j);
          break;
        }
    }
  }
  return out;
}

export function start(land: Land): State {
  return {
    map: land.map,
    height: land.height,
    owner: land.owner.slice(),
    made: 0,
    turn: 0,
    last: null,
  };
}

export const over = (s: State) => s.made >= TURNS;

export function scores(s: State): number[] {
  const out = [0, 0];
  for (let i = 0; i < s.owner.length; i++)
    if (s.owner[i] >= 0) out[s.owner[i]] += WORTH[s.height[i]];
  return out;
}

/** Turns `seat` has left. */
export const left = (s: State, seat: Seat) =>
  Math.max(0, EACH - Math.floor((s.made + 1 - seat) / 2));

export function claim(s: State, seat: Seat, at: number) {
  const g = groundOf(s);
  if (!Number.isInteger(at) || at < 0 || at >= g.size) refuse('Pick a territory');
  if (s.owner[at] >= 0) refuse('That land is taken');
  if (!g.reach[at].some((j) => s.owner[j] === seat)) refuse('Claim land within two steps of yours');
  const took = takes(g, s.owner, seat, at);
  s.owner[at] = seat;
  for (const j of took) s.owner[j] = seat;
  s.made++;
  let passed = -1;
  // Whoever has nowhere to go passes, and the game ends when neither can move.
  if (s.made < TURNS && !open(g, s.owner, s.made & 1).length) {
    passed = s.made & 1;
    s.made++;
    if (s.made < TURNS && !open(g, s.owner, s.made & 1).length) s.made = TURNS;
  }
  s.turn = s.made & 1;
  s.last = { seat, at, took, passed };
}

export function outcome(s: State): Result | null {
  if (!over(s)) return null;
  const [a, b] = scores(s);
  if (a === b) return { winners: [0], label: `${a}–${b}, tie goes to the first player` };
  return { winners: [a > b ? 0 : 1], label: `${Math.max(a, b)}–${Math.min(a, b)}` };
}
