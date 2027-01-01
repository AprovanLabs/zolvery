// Sealed Routes: claim roads between towns to join secret pairs of towns.
import {
  type EdgeNet,
  edgeNet,
  forTable,
  type Random,
  type Result,
  refuse,
  type Seat,
} from 'zolvery';

/** [from, to, length]. A short road is 1 long and a long road 2. */
export type Road = [number, number, number];
/** [from, to, points]. */
export type Route = [number, number, number];

/** Road length one turn may claim. */
export const PER_TURN = 2;
/** Most roads of other players that one route may use. */
export const MAX_TOLLS = 2;
/** Points paid to the owner of each such road. */
export const TOLL = 1;

interface Size {
  rows: number[];
  thin: number;
  longs: number;
}

/** Turns each player gets. */
export const TURNS = 6;

const SIZES: Record<number, Size> = {
  2: { rows: [4, 3, 4, 3, 4], thin: 6, longs: 11 },
  3: { rows: [4, 4, 4, 4, 4, 4], thin: 7, longs: 13 },
  4: { rows: [4, 4, 4, 4, 4, 4], thin: 4, longs: 13 },
};
/** Lengths of the routes dealt to each player. The last is the spare. */
const BANDS = [5, 6, 7, 7];

export interface Last {
  seat: Seat;
  roads: number[];
  spare: boolean;
}

export interface Table {
  /** Towns in hundredths of a road. */
  towns: [number, number][];
  roads: Road[];
  /** The seat that claimed each road, plus one. */
  owner: number[];
  turn: Seat;
  /** Turns played so far by everyone. */
  played: number;
  /** Whether each seat took on its spare route. */
  took: boolean[];
  last: Last | null;
}

export interface State extends Table {
  routes: Route[][];
  spare: Route[];
}

export interface View extends Table {
  me: Seat;
  /** Each seat's routes, or null while sealed. */
  routes: (Route[] | null)[];
  spare: Route | null;
}

/** One turn: roads up to `PER_TURN` long, or none and the spare route. */
export interface Claim {
  roads: number[];
  spare?: boolean;
}

// Maps

let cached: { key: string; net: EdgeNet; pool: Route[] | null } | null = null;

export function netOf(t: Pick<Table, 'towns' | 'roads'>): EdgeNet {
  const key = `${t.towns.join(';')}|${t.roads.join(';')}`;
  if (cached?.key !== key)
    cached = {
      key,
      pool: null,
      net: edgeNet(
        t.towns.map(([x, y]) => [x / 100, y / 100] as const),
        t.roads.map(([a, b]) => [a, b] as const),
      ),
    };
  return cached.net;
}

export const townName = (i: number) => 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'[i] ?? String(i + 1);

function makeMap(size: Size, random: Random) {
  const wide = Math.max(...size.rows);
  const even = size.rows.every((n) => n === wide);
  const grid: [number, number][] = [];
  size.rows.forEach((n, r) => {
    const off = even ? (r % 2) * 0.5 : (wide - n) / 2;
    for (let c = 0; c < n; c++) grid.push([c + off, r * 0.87]);
  });
  let links: [number, number][] = [];
  for (let i = 0; i < grid.length; i++)
    for (let j = i + 1; j < grid.length; j++)
      if (Math.hypot(grid[i][0] - grid[j][0], grid[i][1] - grid[j][1]) < 1.1) links.push([i, j]);
  const deg = grid.map(() => 0);
  for (const [a, b] of links) {
    deg[a]++;
    deg[b]++;
  }
  let cut = 0;
  for (const l of random.shuffle(links)) {
    if (cut >= size.thin) break;
    if (deg[l[0]] > 3 && deg[l[1]] > 3) {
      links = links.filter((x) => x !== l);
      deg[l[0]]--;
      deg[l[1]]--;
      cut++;
    }
  }
  const roads: Road[] = links.map(([a, b]) => [a, b, 1]);
  const longAt = grid.map(() => 0);
  let longs = 0;
  for (const r of random.shuffle(roads)) {
    if (longs >= size.longs) break;
    if (longAt[r[0]] >= 2 || longAt[r[1]] >= 2) continue;
    if (longAt[r[0]] >= deg[r[0]] - 1 || longAt[r[1]] >= deg[r[1]] - 1) continue;
    r[2] = 2;
    longAt[r[0]]++;
    longAt[r[1]]++;
    longs++;
  }
  // Loosen the lattice, stretching long roads a little.
  const at = grid.map(([x, y]) => [
    x + (random.next() - 0.5) * 0.16,
    y + (random.next() - 0.5) * 0.12,
  ]);
  for (let k = 0; k < 12; k++) {
    for (const [a, b, n] of roads) {
      const dx = at[b][0] - at[a][0];
      const dy = at[b][1] - at[a][1];
      const d = Math.hypot(dx, dy);
      const push = ((n === 2 ? 1.2 : 0.97) - d) * 0.12;
      at[a][0] -= (dx / d) * push;
      at[a][1] -= (dy / d) * push;
      at[b][0] += (dx / d) * push;
      at[b][1] += (dy / d) * push;
    }
  }
  const x0 = Math.min(...at.map((p) => p[0]));
  const y0 = Math.min(...at.map((p) => p[1]));
  const towns = at.map(([x, y]): [number, number] => [
    Math.round((x - x0) * 100),
    Math.round((y - y0) * (even ? 90 : 100)),
  ]);
  return { towns, roads };
}

export const worth = (length: number) => length + 1;
/** What the spare route is worth. */
const SPARE_WORTH = 10;

/** Every pair of towns that could be dealt as a route, as [from, to, length]. */
export function candidates(t: Pick<Table, 'towns' | 'roads'>): Route[] {
  const net = netOf(t);
  if (cached!.pool) return cached!.pool;
  const out: Route[] = [];
  const len = t.roads.map((r) => r[2]);
  for (const a of net.cells) {
    const d = net.distances(a, len);
    for (let b = a + 1; b < net.size; b++) if (d[b] >= 5 && d[b] <= 7) out.push([a, b, d[b]]);
  }
  cached!.pool = out;
  return out;
}

function deal(t: Pick<Table, 'towns' | 'roads'>, seats: number, random: Random): Route[][] {
  const pool = random.shuffle(candidates(t));
  const used = t.towns.map(() => 0);
  const hands: Route[][] = Array.from({ length: seats }, () => []);
  const taken = new Set<Route>();
  for (const want of BANDS) {
    for (const s of random.shuffle(hands.map((_, i) => i))) {
      let best = pool[0];
      let least = Infinity;
      for (const r of pool) {
        if (taken.has(r)) continue;
        let c = used[r[0]] + used[r[1]];
        if (r[2] !== want) c += 4 * Math.abs(r[2] - want);
        for (const h of hands[s])
          if (h[0] === r[0] || h[0] === r[1] || h[1] === r[0] || h[1] === r[1]) c += 10;
        if (c < least) {
          least = c;
          best = r;
        }
      }
      taken.add(best);
      used[best[0]]++;
      used[best[1]]++;
      hands[s].push([best[0], best[1], worth(best[2])]);
    }
  }
  return hands;
}

export function start(seats: number, random: Random): State {
  const map = makeMap(forTable(SIZES, seats), random);
  const hands = deal(map, seats, random);
  return {
    ...map,
    owner: map.roads.map(() => 0),
    turn: 0,
    played: 0,
    took: hands.map(() => false),
    last: null,
    spare: hands.map((h): Route => {
      const [a, b] = h.pop()!;
      return [a, b, SPARE_WORTH];
    }),
    routes: hands,
  };
}

// Turns

export const seatsOf = (t: Table) => t.took.length;
export const totalTurns = (t: Table) => TURNS * seatsOf(t);
export const over = (t: Table) => t.played >= totalTurns(t);

/** Who plays turn `k`. At tables of three or four the order turns back each round. */
export function seatAt(k: number, seats: number): Seat {
  const i = k % seats;
  return seats > 2 && Math.floor(k / seats) % 2 ? seats - 1 - i : i;
}

export function turnsLeft(t: Table, seat: Seat): number {
  const n = seatsOf(t);
  let left = 0;
  for (let k = t.played; k < TURNS * n; k++) if (seatAt(k, n) === seat) left++;
  return left;
}

export function claim(s: State, c: Claim) {
  if (!c || typeof c !== 'object' || !Array.isArray(c.roads)) refuse('Pick a road to claim');
  const net = netOf(s);
  const seat = s.turn;
  const spare = c.spare === true;
  if (spare && s.took[seat]) refuse('You already took on your spare route');
  if (!c.roads.length && !spare) refuse('Pick a road to claim');
  if (c.roads.length > PER_TURN) refuse('Claim at most two roads');
  if (spare && c.roads.length) refuse('The spare route takes a whole turn');
  let cost = 0;
  for (let i = 0; i < c.roads.length; i++) {
    const e = c.roads[i];
    if (!net.isEdge(e)) refuse('Pick a road on the map');
    if (s.owner[e] || c.roads.indexOf(e) !== i) refuse('That road is taken');
    cost += s.roads[e][2];
  }
  if (cost > PER_TURN) refuse('Claim one long road or two short ones');
  for (const e of c.roads) s.owner[e] = seat + 1;
  if (spare) {
    s.took[seat] = true;
    s.routes[seat].push(s.spare[seat]);
  }
  s.last = { seat, roads: c.roads.slice(), spare };
  s.played++;
  // End early if every road is taken.
  if (!s.owner.includes(0)) s.played = totalTurns(s);
  s.turn = seatAt(s.played, seatsOf(s));
}

// Scoring

export interface Outcome {
  done: boolean;
  /** Points for the route's holder, after tolls. */
  points: number;
  /** The owner paid for each toll. */
  tolls: Seat[];
  roads: number[];
}

/** How a route of `seat` stands on the roads claimed so far. */
export function travel(t: Pick<Table, 'towns' | 'roads' | 'owner'>, seat: Seat, r: Route): Outcome {
  const way = netOf(t).path(r[0], r[1], (e) => {
    const o = t.owner[e];
    if (!o) return Infinity;
    return (o === seat + 1 ? 0 : 1000) + t.roads[e][2];
  });
  const tolls = way
    ? way.edges.filter((e) => t.owner[e] !== seat + 1).map((e) => t.owner[e] - 1)
    : [];
  if (!way || tolls.length > MAX_TOLLS) return { done: false, points: -r[2], tolls: [], roads: [] };
  return { done: true, points: r[2] - tolls.length * TOLL, tolls, roads: way.edges };
}

export interface Ahead {
  need: number;
  tolls: number;
  roads: number[];
}

/**
 * The cheapest way still open for a route: the length of free road it needs
 * and the tolls on the way. Prefers a way that fits in `room`. Null when the
 * towns can't be joined any more.
 */
export function ahead(
  t: Pick<Table, 'towns' | 'roads' | 'owner'>,
  seat: Seat,
  r: Route,
  room = Infinity,
): Ahead | null {
  const net = netOf(t);
  let best: Ahead | null = null;
  let least = Infinity;
  for (const price of [2.5, 5, 100, 0.5]) {
    if (price < 1 && best && best.need <= room) break;
    const way = net.path(
      r[0],
      r[1],
      t.owner.map((o, e) => (!o ? t.roads[e][2] : o === seat + 1 ? 0.01 : price)),
    );
    if (!way) break;
    let need = 0;
    let tolls = 0;
    for (const e of way.edges) {
      if (!t.owner[e]) need += t.roads[e][2];
      else if (t.owner[e] !== seat + 1) tolls++;
    }
    if (tolls > MAX_TOLLS) continue;
    const c = need + tolls * 2 + (need > room ? 100 : 0);
    if (c < least) {
      least = c;
      best = { need, tolls, roads: way.edges };
    }
    if (need <= room) break;
  }
  return best;
}

export interface Tally {
  scores: number[];
  /** Tolls each seat collected. */
  earned: number[];
  /** Routes each seat completed. */
  done: number[];
}

export function tally(t: Table, routes: Route[][]): Tally {
  const out: Tally = {
    scores: routes.map(() => 0),
    earned: routes.map(() => 0),
    done: routes.map(() => 0),
  };
  routes.forEach((hand, s) => {
    for (const r of hand) {
      const o = travel(t, s, r);
      out.scores[s] += o.points;
      if (o.done) out.done[s]++;
      for (const q of o.tolls) {
        out.scores[q] += TOLL;
        out.earned[q] += TOLL;
      }
    }
  });
  return out;
}

export function look(s: State, seat: Seat | null): View {
  const end = over(s);
  const me = seat ?? -1;
  return {
    towns: s.towns,
    roads: s.roads,
    owner: s.owner,
    turn: s.turn,
    played: s.played,
    took: s.took,
    last: s.last,
    me,
    routes: s.routes.map((h, i) => (end || i === me ? h : null)),
    spare: me >= 0 && !s.took[me] && !end ? s.spare[me] : null,
  };
}

export const points = (n: number) => `${n} ${Math.abs(n) === 1 ? 'point' : 'points'}`;

export function outcome(s: State): Result | null {
  if (!over(s)) return null;
  const { scores, done } = tally(s, s.routes);
  const top = Math.max(...scores);
  let winners = scores.flatMap((v, i) => (v === top ? [i] : []));
  if (winners.length > 1) {
    const most = Math.max(...winners.map((i) => done[i]));
    winners = winners.filter((i) => done[i] === most);
    if (winners.length === 1)
      return { winners, label: `Won the tie at ${points(top)} with more routes` };
  }
  if (winners.length > 1)
    return {
      winners: winners.length === scores.length ? [] : winners,
      label: `Tied with ${points(top)} each`,
    };
  return { winners, label: `Won with ${points(top)}` };
}
