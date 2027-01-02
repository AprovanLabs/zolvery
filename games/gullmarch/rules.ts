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

/** How one game of a pair ended. */
export interface Leg {
  /** The winner, or -1 for a tie. */
  winner: number;
  /** The round it ended in, counting from 1. */
  round: number;
  /** Whether it ended before the last round was played out. */
  early: boolean;
  lands: number[];
  troops: number[];
}

/** The same map played twice, with sides and turn order swapped. */
export interface Pair {
  /** The opening of the first game, until it ends. */
  open?: { owner: number[]; troops: number[] };
  /** The first game, once over. */
  first?: Leg;
  /** Where the first game stopped. */
  ended?: { owner: number[]; troops: number[]; last: Last | null };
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
  pair?: Pair;
}

export interface Options {
  /** Whether a duel gets matching halves. Defaults to true. */
  symmetric?: boolean;
  /** Whether a duel plays the map twice, once from each side. */
  both?: boolean;
}

export function start(
  seats: number,
  random: Random,
  shape?: unknown,
  { symmetric = true, both = false }: Options = {},
): State {
  const size = forTable(SIZES, seats);
  const duel = seats === 2 && symmetric;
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
  if (both && seats === 2) s.pair = { open: { owner: owner.slice(), troops: troops.slice() } };
  return s;
}

/** The seat that moves first in each round. */
export const opener = (s: State): Seat => (s.pair?.first ? 1 : 0);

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
    if (s.turn === opener(s)) s.round++;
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
  } else if (o.end || s.left <= 0 || !canMarch(s, me)) next(s);
  if (s.over && s.pair?.open) swapSides(s, s.pair.open);
}

/** Keeps how the first game ended and begins the second from the other side. */
function swapSides(s: State, open: { owner: number[]; troops: number[] }) {
  s.pair = { first: legOf(s), ended: { owner: s.owner, troops: s.troops, last: s.last } };
  s.owner = open.owner.map((o) => (o < 0 ? -1 : 1 - o));
  s.troops = open.troops;
  s.turn = 1;
  s.round = 0;
  s.fresh = income(s, 1);
  s.left = MARCHES;
  s.last = null;
  s.over = false;
}

const lands = (n: number) => `${n} ${n === 1 ? 'territory' : 'territories'}`;

export function outcome(s: State): Result | null {
  if (!s.over) return null;
  return s.pair?.first ? verdict(s.pair.first, legOf(s)) : single(s);
}

export function legOf(s: State): Leg {
  const { winners } = single(s)!;
  const lands = scores(s);
  return {
    winner: winners.length === 1 ? winners[0] : -1,
    round: s.round + 1,
    early: lands.some((n) => n >= s.goal || n === 0),
    lands,
    troops: lands.map((_, i) => army(s, i)),
  };
}

/** How soon a game was won. Every game played out to the end is equally slow. */
export const pace = (l: Leg) => (l.early ? l.round : ROUNDS + 1);

/** What `seat` gained over the other in a game. */
const lead = (list: number[], seat: Seat) => list[seat] - list[1 - seat];

/** Games each seat has won in a pair. */
export function wins(s: State): number[] {
  const out = [0, 0];
  const first = s.pair?.first;
  if (first) {
    if (first.winner >= 0) out[first.winner]++;
    if (s.over) {
      const w = legOf(s).winner;
      if (w >= 0) out[w]++;
    }
  }
  return out;
}

/** More games won, then the faster win, the wider margin in land, and the wider margin in troops. */
export function verdict(a: Leg, b: Leg): Result {
  const won = [0, 1].map((i) => +(a.winner === i) + +(b.winner === i));
  const tally = `${Math.max(...won)}–${Math.min(...won)}`;
  if (won[0] !== won[1])
    return {
      winners: [won[0] > won[1] ? 0 : 1],
      label: won[0] + won[1] === 2 ? 'Won from both sides, 2–0' : `Won ${tally} over both sides`,
    };
  const split = a.winner >= 0 ? 'Split 1–1' : 'Tied both games';
  if (a.winner >= 0 && pace(a) !== pace(b)) {
    const [quick, slow] = pace(a) < pace(b) ? [a, b] : [b, a];
    return {
      winners: [quick.winner],
      label: slow.early
        ? `${split}. Won faster, in round ${quick.round} against ${slow.round}`
        : `${split}. Won faster, in round ${quick.round}`,
    };
  }
  const land = lead(a.lands, 0) + lead(b.lands, 0);
  if (land)
    return {
      winners: [land > 0 ? 0 : 1],
      label: `${split}. Won by ${Math.abs(land)} more ${Math.abs(land) === 1 ? 'territory' : 'territories'}`,
    };
  const force = lead(a.troops, 0) + lead(b.troops, 0);
  if (force) {
    const n = Math.abs(force);
    return {
      winners: [force > 0 ? 0 : 1],
      label: `${split}. Won by ${n} more ${n === 1 ? 'troop' : 'troops'}`,
    };
  }
  return { winners: [], label: `${split}, level on land and troops` };
}

/**
 * What the player who lost the first game needs in the second to take the
 * match: a win at a `pace` below `before`, or at that pace by more than `by`
 * territories. Null when the first game was tied.
 */
export function chase(first: Leg): { seat: Seat; before: number; by: number } | null {
  if (first.winner < 0) return null;
  return {
    seat: 1 - first.winner,
    before: pace(first),
    by: lead(first.lands, first.winner),
  };
}

function single(s: State): Result | null {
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
