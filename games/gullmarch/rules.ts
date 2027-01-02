// Gullmarch: raise troops and march across a new map of regions, mountains, rivers, and passes.
import {
  dealTerritories,
  flood,
  forTable,
  type LandShape,
  leaders,
  type Random,
  type Result,
  refuse,
  routes,
  type Seat,
  type TerritoryMap,
  territoryGraph,
  territoryMap,
} from 'zolvery';

export const MARCHES = 3;
/** Territories each player starts with. */
export const START = 3;
export const ROUNDS = 8;
/** Troops everyone raises each turn. */
export const BASE = 3;
export const REGION = 2;
export const PASS = 1;
/** Territories that raise one more troop. */
export const LANDS = 3;

export const SHAPES: LandShape[] = ['mainland', 'isthmus', 'islands', 'ring'];

/** `extra` evens out the order of play with a few starting troops. */
const SIZES: Record<number, { count: number; regions: number; goal: number; extra: number[] }> = {
  2: { count: 16, regions: 4, goal: 11, extra: [0, 2] },
  3: { count: 20, regions: 5, goal: 11, extra: [1, 0, 2] },
  4: { count: 24, regions: 6, goal: 10, extra: [2, 1, 0, 0] },
  5: { count: 27, regions: 7, goal: 10, extra: [2, 1, 1, 0, 1] },
  6: { count: 30, regions: 7, goal: 10, extra: [3, 1, 1, 0, 0, 0] },
};

export interface March {
  from: number;
  to: number;
}

/** One step of a turn. The first step of a turn says where recruits go. */
export interface Order {
  place?: number;
  from?: number;
  to?: number;
  /** Ends the turn after this step. */
  end?: boolean;
}

export interface Last {
  seat: Seat;
  /** Where recruits went, or -1. */
  placed: number;
  /** Territories marched through, or empty. */
  path: number[];
  /** Who held the territory taken, -1 for nobody, or -2 when none was taken. */
  took: number;
}

export interface State {
  map: TerritoryMap;
  seats: number;
  /** The seat holding each territory, or -1. */
  owner: number[];
  troops: number[];
  turn: Seat;
  /** Counting from 0. */
  round: number;
  /** Recruits still to place this turn. */
  fresh: number;
  /** Marches left this turn. */
  left: number;
  goal: number;
  last: Last | null;
  over: boolean;
}

export function start(seats: number, random: Random, shape?: unknown): State {
  const size = forTable(SIZES, seats);
  const duel = seats === 2;
  let land = SHAPES.includes(shape as LandShape) ? (shape as LandShape) : undefined;
  if (duel) land ??= random.pick(SHAPES);
  const map = territoryMap(random, {
    count: size.count,
    regions: size.regions,
    shape: land,
    rivers: Math.round(size.count / 7),
    crossings: seats > 3 ? 3 : 2,
    // Duels pair their harbors. Four on islands would favor the second player.
    harbors: duel ? (land === 'islands' ? 2 : 4) : Math.max(3, seats),
    symmetry: duel ? 'half-turn' : undefined,
  });
  const owner = dealTerritories(map, seats, random, { each: START });
  const troops = owner.map((o) => (o < 0 ? 1 : 2));
  const given = new Array<number>(seats).fill(0);
  const give = (i: number) => {
    const o = owner[i];
    if (o < 0) return;
    const extra = size.extra[o] ?? 0;
    if (given[o] === 0) troops[i] += 1;
    troops[i] += Math.floor(extra / START) + (given[o] < extra % START ? 1 : 0);
    given[o]++;
  };
  const { twins, half } = map;
  if (twins && half) {
    // Spare troops go to the front first, alike on both sides.
    const home = half.filter((i) => owner[i] >= 0);
    const { steps } = routes(
      territoryGraph(map),
      home.map((i) => twins[i]),
    );
    home.sort((a, b) => steps[a] - steps[b] || a - b);
    for (const i of home) {
      give(i);
      give(twins[i]);
    }
  } else for (let i = 0; i < owner.length; i++) give(i);
  const s: State = {
    map,
    seats,
    owner,
    troops,
    turn: 0,
    round: 0,
    fresh: 0,
    left: MARCHES,
    goal: size.goal,
    last: null,
    over: false,
  };
  s.fresh = income(s, 0);
  return s;
}

type Land = Pick<State, 'map' | 'owner' | 'troops'>;

export function held(s: Land, seat: Seat) {
  let n = 0;
  for (const o of s.owner) if (o === seat) n++;
  return n;
}

export function army(s: Land, seat: Seat) {
  let n = 0;
  s.owner.forEach((o, i) => {
    if (o === seat) n += s.troops[i];
  });
  return n;
}

export const scores = (s: State) => Array.from({ length: s.seats }, (_, i) => held(s, i));

export function regionsOf(s: Land, seat: Seat) {
  const g = territoryGraph(s.map);
  let n = 0;
  for (let r = 0; r < s.map.regions.length; r++) if (g.holder(r, (i) => s.owner[i]) === seat) n++;
  return n;
}

/** Troops a seat raises at the start of its turn. */
export function income(s: Land, seat: Seat) {
  let lands = 0;
  let passes = 0;
  s.owner.forEach((o, i) => {
    if (o !== seat) return;
    lands++;
    if (s.map.territories[i].pass) passes++;
  });
  return BASE + Math.floor(lands / LANDS) + passes * PASS + regionsOf(s, seat) * REGION;
}

const ways = new WeakMap<TerritoryMap, { size: number; neighbors(i: number): number[] }>();

/** Neighbors, with every harbor joined to every other by sea. */
export function waysOf(map: TerritoryMap) {
  let w = ways.get(map);
  if (!w) {
    const g = territoryGraph(map);
    const docks = g.cells.filter((i) => map.territories[i].harbor);
    const lists = g.cells.map((i) =>
      map.territories[i].harbor
        ? [...g.neighbors(i), ...docks.filter((j) => j !== i && !g.border(i, j))]
        : g.neighbors(i),
    );
    w = { size: g.size, neighbors: (i) => lists[i] };
    ways.set(map, w);
  }
  return w;
}

/** What lies on the way between two territories, or null. */
export function crossing(map: TerritoryMap, from: number, to: number) {
  const kind = territoryGraph(map).border(from, to);
  if (kind) return kind;
  const ts = map.territories;
  return from !== to && ts[from].harbor && ts[to].harbor ? 'sea' : null;
}

/** Extra troops it costs to take `to` from `from`. */
export function rough(map: TerritoryMap, from: number, to: number) {
  const kind = crossing(map, from, to);
  return (map.territories[to].terrain === 'mountain' ? 1 : 0) + (kind && kind !== 'open' ? 1 : 0);
}

/** Troops lost in marching from `from` to `to`. */
export const cost = (s: Land, from: number, to: number) =>
  s.owner[to] === s.owner[from] ? 0 : s.troops[to] + rough(s.map, from, to);

export const canTake = (s: Land, from: number, to: number) =>
  s.owner[to] !== s.owner[from] && s.troops[from] - 1 > cost(s, from, to);

/** Everywhere the troops at `from` may march. */
export function targets(s: Land, from: number): number[] {
  if (s.troops[from] < 2) return [];
  const g = waysOf(s.map);
  const me = s.owner[from];
  return [
    ...g.neighbors(from).filter((j) => canTake(s, from, j)),
    ...flood(g, from, (j) => s.owner[j] === me),
  ];
}

export function attacks(s: Land, seat: Seat): March[] {
  const g = waysOf(s.map);
  const out: March[] = [];
  for (let i = 0; i < g.size; i++) {
    if (s.owner[i] !== seat || s.troops[i] < 2) continue;
    for (const j of g.neighbors(i)) if (canTake(s, i, j)) out.push({ from: i, to: j });
  }
  return out;
}

export function canMarch(s: Land, seat: Seat) {
  const g = waysOf(s.map);
  for (let i = 0; i < g.size; i++)
    if (
      s.owner[i] === seat &&
      s.troops[i] > 1 &&
      g.neighbors(i).some((j) => s.owner[j] === seat || canTake(s, i, j))
    )
      return true;
  return false;
}

/** Carries out a march already known to be allowed. */
export function march(s: Land, from: number, to: number) {
  const moving = s.troops[from] - 1;
  s.troops[from] = 1;
  if (s.owner[to] === s.owner[from]) s.troops[to] += moving;
  else {
    s.troops[to] = moving - cost(s, from, to);
    s.owner[to] = s.owner[from];
  }
}

function next(s: State) {
  for (let k = 0; k < s.seats; k++) {
    s.turn = (s.turn + 1) % s.seats;
    if (s.turn === 0) s.round++;
    if (s.round >= ROUNDS) {
      s.round = ROUNDS - 1;
      s.over = true;
      s.fresh = 0;
      s.left = 0;
      return;
    }
    if (held(s, s.turn) > 0) break;
  }
  s.fresh = income(s, s.turn);
  s.left = MARCHES;
}

export function order(s: State, o: Order) {
  if (!o || typeof o !== 'object') refuse('Choose where your troops go');
  const g = territoryGraph(s.map);
  const me = s.turn;
  const mine = (i: unknown): i is number => g.isCell(i) && s.owner[i] === me;
  const going = o.from !== undefined || o.to !== undefined;
  if (s.fresh > 0) {
    if (!mine(o.place)) refuse('Put your new troops on one of your territories');
  } else if (o.place !== undefined) refuse('Your new troops are already placed');
  else if (!going && !o.end) refuse('Choose where your troops go');

  const placed = s.fresh > 0 ? o.place! : -1;
  if (placed >= 0) {
    s.troops[placed] += s.fresh;
    s.fresh = 0;
  }
  const last: Last = { seat: me, placed, path: [], took: -2 };
  if (going) {
    const { from, to } = o;
    if (!mine(from) || !g.isCell(to) || from === to) refuse('March from one of your territories');
    if (s.troops[from] < 2) refuse('One troop must stay behind');
    if (s.owner[to] === me) {
      const path = routes(waysOf(s.map), to, { open: (j) => s.owner[j] === me }).path(from);
      if (!path) refuse('Your land does not reach there');
      last.path = path;
    } else {
      if (!crossing(s.map, from, to)) refuse('That territory is not next to yours');
      if (!canTake(s, from, to)) refuse(`Taking that costs ${cost(s, from, to)} troops`);
      last.path = [from, to];
      last.took = s.owner[to];
    }
    march(s, from, to);
    s.left--;
  }
  s.last = last;
  if (held(s, me) >= s.goal || !s.owner.some((w) => w >= 0 && w !== me)) {
    s.over = true;
    s.left = 0;
    return;
  }
  if (o.end || s.left <= 0 || !canMarch(s, me)) next(s);
}

const lands = (n: number) => `${n} ${n === 1 ? 'territory' : 'territories'}`;

export function outcome(s: State): Result | null {
  if (!s.over) return null;
  const all = scores(s);
  const top = Math.max(...all);
  const lead = leaders(all);
  if (top >= s.goal) return { winners: lead, label: `Took ${lands(top)}` };
  if (all.filter((n) => n > 0).length === 1) return { winners: lead, label: 'Last one standing' };
  if (lead.length === 1) return { winners: lead, label: `Held ${lands(top)}` };
  const best = leaders(all.map((n, i) => (n === top ? army(s, i) : -1)));
  if (best.length === 1)
    return { winners: best, label: `Won the tie at ${lands(top)} with more troops` };
  return {
    winners: best.length === s.seats ? [] : best,
    label: `Tied with ${lands(top)} each`,
  };
}
