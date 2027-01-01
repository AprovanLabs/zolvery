import {
  ALL_DIRS,
  type Biome,
  type FloodBoard,
  type GridShape,
  grid,
  type Random,
  type Result,
  readChoice,
  refuse,
  routes,
  type Seat,
  scatter,
  terrain,
} from 'zolvery';

export type Land = 'w' | 'm' | 'f' | 'h';
export type Kind = 'guard' | 'slinger' | 'rider';
export type Craft = 'mills' | 'padding' | 'trails';
export type Shape = 'continent' | 'islands' | 'lakes';

export const LANDS: Record<Land, string> = { w: 'Water', m: 'Meadow', f: 'Woods', h: 'Hill' };

export const UNITS: Record<
  Kind,
  { name: string; cost: number; hp: number; hit: number; move: number; range: number }
> = {
  guard: { name: 'Guard', cost: 2, hp: 5, hit: 2, move: 2, range: 1 },
  slinger: { name: 'Slinger', cost: 3, hp: 3, hit: 2, move: 2, range: 2 },
  rider: { name: 'Rider', cost: 4, hp: 4, hit: 3, move: 3, range: 1 },
};
export const KINDS: Kind[] = ['guard', 'slinger', 'rider'];

export const CRAFTS: Record<Craft, { name: string; cost: number; about: string; long: string }> = {
  mills: { name: 'Mills', cost: 5, about: '+2 coins', long: 'Earn 2 more coins every turn.' },
  padding: { name: 'Padding', cost: 5, about: '+2 health', long: 'Every unit gets 2 more health.' },
  trails: {
    name: 'Trails',
    cost: 4,
    about: 'Cross woods',
    long: 'Woods and hills no longer stop your units.',
  },
};
export const CRAFT_IDS: Craft[] = ['mills', 'padding', 'trails'];

export const TOP = 3;
export const MOST_UNITS = 6;

export interface Town {
  at: number;
  /** -1 while nobody holds it. */
  owner: Seat;
  level: number;
}

export interface Unit {
  id: number;
  seat: Seat;
  kind: Kind;
  at: number;
  hp: number;
  /** 0 ready, 1 moved, 2 done. */
  did: number;
}

export interface Side {
  coins: number;
  crafts: Craft[];
}

export interface News {
  by: Seat;
  did: 'go' | 'hit' | 'hire' | 'grow' | 'learn' | 'end' | 'spend';
  at: number;
  paths?: number[][];
  kind?: Kind;
  craft?: Craft;
  /** Damage dealt. */
  n?: number;
  /** Whose unit or town it was. */
  foe?: Seat;
  felled?: boolean;
  took?: boolean;
  holds?: boolean;
  /** Towns this seat took by holding them into its turn. */
  won?: number[];
  out?: boolean;
  count?: number;
}

export interface State {
  size: number;
  land: string;
  towns: Town[];
  units: Unit[];
  sides: Side[];
  turn: Seat;
  /** Counting from 1. */
  round: number;
  rounds: number;
  next: number;
  over: boolean;
  news: News | null;
}

export interface Order {
  from: number;
  to?: number;
  hit?: number;
}
export type Buy = { grow: number } | { hire: Kind; at: number } | { learn: Craft };
export interface Plan {
  orders?: Order[];
  buys?: Buy[];
  end?: boolean;
}

interface Map8 {
  g: GridShape;
  b: FloodBoard;
}
const maps: Record<number, Map8> = {};
export function mapOf(size: number): Map8 {
  if (!maps[size]) {
    const g = grid(size);
    const near = g.cells.map((i) => g.neighbors(i, ALL_DIRS));
    maps[size] = { g, b: { size: g.size, neighbors: (i) => near[i] } };
  }
  return maps[size];
}

const BIOMES: Biome<Land>[] = [
  { id: 'h', share: 0.16, on: 'high' },
  { id: 'f', share: 0.28, on: 'wet' },
  { id: 'm' },
];

export function start(seats: number, shape: Shape, rounds: number, random: Random): State {
  const size = seats === 2 ? 9 : 10;
  const { g } = mapOf(size);
  const made = terrain<Land>(random, g, {
    shape,
    sea: shape === 'islands' ? 0.42 : shape === 'lakes' ? 0.14 : 0.22,
    water: 'w',
    biomes: BIOMES,
    starts: seats,
    dirs: ALL_DIRS,
    home: ['m', 'f', 'm'],
    reach: 1,
  });
  const land = made.tiles.slice();
  const inner = g.cells.filter((i) => {
    const r = g.row(i);
    const c = g.col(i);
    return r > 0 && c > 0 && r < size - 1 && c < size - 1;
  });
  const dry = inner.filter((i) => land[i] !== 'w');
  const others = (k: number, i: number) =>
    Math.min(...made.starts.filter((_, j) => j !== k).map((o) => g.distance(o, i)));

  // Every start gets the same two free towns on its own side of the map.
  const free: number[] = [];
  for (const far of [2, 3])
    made.starts.forEach((st, k) => {
      const near = (list: readonly number[], lo: number, hi: number, edge: number) =>
        scatter(random, 1, {
          from: list,
          gap: 2,
          apart: g.distance,
          taken: [...made.starts, ...free],
          fits: (i) => {
            const d = g.distance(st, i);
            return d >= lo && d <= hi && others(k, i) >= d + edge;
          },
        })[0];
      const at =
        near(dry, far, far, 2) ??
        near(dry, far, far + 1, 2) ??
        near(dry, far, far, 1) ??
        near(inner, far, far, 2) ??
        near(inner, far, far, 1) ??
        near(g.cells, far, far, 1) ??
        near(g.cells, 2, 4, 1) ??
        near(g.cells, 2, 4, 0);
      if (at !== undefined) free.push(at);
    });

  const spots = [...made.starts, ...free];
  for (const i of spots) land[i] = 'm';
  const towns: Town[] = spots.map((at, k) => ({ at, owner: k < seats ? k : -1, level: 1 }));

  const s: State = {
    size,
    land: land.join(''),
    towns,
    units: made.starts.map((at, seat) => ({
      id: seat,
      seat,
      kind: 'guard',
      at,
      hp: UNITS.guard.hp,
      did: 0,
    })),
    sides: made.starts.map(() => ({ coins: 3, crafts: [] })),
    turn: 0,
    round: 1,
    rounds,
    next: seats,
    over: false,
    news: null,
  };
  s.sides[0].coins += income(s, 0);
  return s;
}

export const townAt = (s: State, i: number) => s.towns.find((t) => t.at === i);
export const unitAt = (s: State, i: number) => s.units.find((u) => u.at === i);
export const has = (s: State, seat: Seat, c: Craft) => s.sides[seat].crafts.includes(c);
export const maxHp = (s: State, u: { seat: Seat; kind: Kind }) =>
  UNITS[u.kind].hp + (has(s, u.seat, 'padding') ? 2 : 0);
/** What the next level of a town costs. */
export const growCost = (t: Town) => 2 + t.level * 2;

export function score(s: State, seat: Seat) {
  let n = 0;
  for (const t of s.towns) if (t.owner === seat) n += t.level;
  return n;
}
export const scores = (s: State) => s.sides.map((_, i) => score(s, i));
export const held = (s: State, seat: Seat) => s.towns.filter((t) => t.owner === seat).length;
export const alive = (s: State, seat: Seat) => s.towns.some((t) => t.owner === seat);

export function income(s: State, seat: Seat) {
  return score(s, seat) + (has(s, seat, 'mills') ? 2 : 0);
}

export const army = (s: State, seat: Seat) => s.units.filter((u) => u.seat === seat).length;
export const room = (s: State, seat: Seat) => Math.min(MOST_UNITS, held(s, seat) + 2);

export const covered = (s: State, i: number) => s.land[i] === 'h' || !!townAt(s, i);

/** Where a unit can walk now. */
export function walks(s: State, u: Unit) {
  const { b } = mapOf(s.size);
  const busy = new Set(s.units.map((o) => o.at));
  const prize = new Set(s.towns.filter((t) => t.owner !== u.seat).map((t) => t.at));
  const trails = has(s, u.seat, 'trails');
  return routes(b, u.at, {
    most: u.did ? 0 : UNITS[u.kind].move,
    open: (i) => !busy.has(i),
    halt: (i) => prize.has(i) || (trails ? s.land[i] === 'w' : s.land[i] !== 'm'),
  });
}

export function targets(s: State, u: Unit, from = u.at): Unit[] {
  if (u.did > 1) return [];
  const { g } = mapOf(s.size);
  const r = UNITS[u.kind].range;
  return s.units.filter((o) => o.seat !== u.seat && g.distance(from, o.at) <= r);
}

/** What an attack from `from` would do. */
export function clash(s: State, u: Unit, o: Unit, from = u.at) {
  const { g } = mapOf(s.size);
  const dealt = Math.max(1, UNITS[u.kind].hit - (covered(s, o.at) ? 1 : 0));
  const fells = dealt >= o.hp;
  const back = !fells && g.distance(from, o.at) <= UNITS[o.kind].range ? Math.min(1, u.hp - 1) : 0;
  return { dealt, fells, back };
}

function take(s: State, u: Unit, t: Town, news: News) {
  const was = t.owner;
  t.owner = u.seat;
  news.took = true;
  if (was >= 0) {
    news.foe = was;
    if (!alive(s, was)) {
      news.out = true;
      s.units = s.units.filter((o) => o.seat !== was);
      if (s.sides.filter((_, i) => alive(s, i)).length === 1) s.over = true;
    }
  }
}

/** The rival unit holding this town. */
export function holder(s: State, t: Town) {
  const u = unitAt(s, t.at);
  return u && u.seat !== t.owner ? u : undefined;
}

/** Free towns fall at once. A rival's town must be held until the next turn. */
function claim(s: State, u: Unit, news: News) {
  const t = townAt(s, u.at);
  if (!t || t.owner === u.seat) return;
  u.did = 2;
  if (t.owner < 0) return take(s, u, t, news);
  news.holds = true;
  news.foe = t.owner;
}

export function order(s: State, seat: Seat, o: Order) {
  const { g } = mapOf(s.size);
  if (!o || typeof o !== 'object' || !g.isCell(o.from)) refuse('Choose one of your units');
  const u = unitAt(s, o.from);
  if (!u || u.seat !== seat) refuse('Choose one of your units');
  if (o.to === undefined && o.hit === undefined) refuse('Choose where to go');
  if (u.did > 1) refuse('That unit is done for this turn');
  const news: News = { by: seat, did: 'go', at: u.at, kind: u.kind };
  if (o.to !== undefined) {
    if (u.did) refuse('That unit has already moved');
    const way = walks(s, u);
    if (!g.isCell(o.to) || way.steps[o.to] <= 0) refuse("That unit can't get there");
    news.paths = [way.path(o.to)!.reverse()];
    news.at = o.to;
    u.at = o.to;
    u.did = 1;
    claim(s, u, news);
  }
  if (o.hit !== undefined) {
    if (u.did > 1) refuse('Claiming a town ends that move');
    const foe = g.isCell(o.hit) ? unitAt(s, o.hit) : undefined;
    if (!foe || !targets(s, u).includes(foe)) refuse('That is out of reach');
    const { dealt, fells, back } = clash(s, u, foe);
    Object.assign(news, { did: 'hit', at: foe.at, n: dealt, foe: foe.seat });
    u.did = 2;
    foe.hp -= dealt;
    u.hp -= back;
    if (fells) {
      news.felled = true;
      s.units = s.units.filter((x) => x !== foe);
      if (UNITS[u.kind].range === 1) {
        news.paths = [(news.paths?.[0] ?? [u.at]).concat(foe.at)];
        u.at = foe.at;
        claim(s, u, news);
      }
    }
  }
  s.news = news;
}

/** Why a purchase can't be made, or null. */
export function cant(s: State, seat: Seat, buy: Buy): string | null {
  const coins = s.sides[seat].coins;
  if ('learn' in buy) {
    const c = CRAFTS[buy.learn];
    if (has(s, seat, buy.learn)) return `You already know ${c.name}`;
    return coins < c.cost ? `${c.name} costs ${c.cost} coins` : null;
  }
  const t = townAt(s, 'grow' in buy ? buy.grow : buy.at);
  if (!t || t.owner !== seat) return 'Choose one of your towns';
  if (holder(s, t)) return 'Drive the rival out of this town first';
  if ('grow' in buy) {
    if (t.level >= TOP) return 'This town is fully grown';
    return coins < growCost(t) ? `Growing costs ${growCost(t)} coins` : null;
  }
  if (unitAt(s, t.at)) return 'Move the unit off this town first';
  if (army(s, seat) >= room(s, seat))
    return room(s, seat) < MOST_UNITS
      ? 'Take another town to lead more units'
      : 'Your band is full';
  const k = UNITS[buy.hire];
  return coins < k.cost ? `A ${k.name} costs ${k.cost} coins` : null;
}

function readBuy(s: State, raw: unknown): Buy {
  const { g } = mapOf(s.size);
  if (!raw || typeof raw !== 'object') refuse('Choose something to buy');
  const x = raw as Record<string, unknown>;
  if (x.learn !== undefined) return { learn: readChoice(CRAFT_IDS, x.learn, 'No such craft') };
  if (x.grow !== undefined) {
    if (!g.isCell(x.grow)) refuse('Choose one of your towns');
    return { grow: x.grow };
  }
  const hire = readChoice(KINDS, x.hire, 'No such unit');
  if (!g.isCell(x.at)) refuse('Choose one of your towns');
  return { hire, at: x.at };
}

export function buy(s: State, seat: Seat, raw: Buy): News {
  const b = readBuy(s, raw);
  const why = cant(s, seat, b);
  if (why) refuse(why);
  const side = s.sides[seat];
  let news: News;
  if ('learn' in b) {
    side.coins -= CRAFTS[b.learn].cost;
    side.crafts.push(b.learn);
    if (b.learn === 'padding') for (const u of s.units) if (u.seat === seat) u.hp += 2;
    news = { by: seat, did: 'learn', at: -1, craft: b.learn };
  } else if ('grow' in b) {
    const t = townAt(s, b.grow)!;
    side.coins -= growCost(t);
    t.level++;
    news = { by: seat, did: 'grow', at: t.at, n: t.level };
  } else {
    side.coins -= UNITS[b.hire].cost;
    const u: Unit = { id: s.next++, seat, kind: b.hire, at: b.at, hp: 0, did: 2 };
    u.hp = maxHp(s, u);
    s.units.push(u);
    news = { by: seat, did: 'hire', at: b.at, kind: b.hire };
  }
  s.news = news;
  return news;
}

/** Several steps at once, which keeps computer turns short. */
export function plan(s: State, seat: Seat, p: Plan) {
  if (!p || typeof p !== 'object') refuse('Choose something to do');
  const orders = p.orders ?? [];
  const buys = p.buys ?? [];
  if (!Array.isArray(orders) || !Array.isArray(buys)) refuse('Choose something to do');
  if (orders.length > MOST_UNITS || buys.length > 12) refuse('Too much at once');
  if (!orders.length && !buys.length) refuse('Choose something to do');
  let told: News | null = null;
  const paths: number[][] = [];
  for (const o of orders) {
    if (s.over) refuse('The game is over');
    order(s, seat, o);
    const e = s.news!;
    if (e.paths) paths.push(e.paths[0]);
    if (!told || (told.did === 'go' && !told.took)) told = e;
  }
  for (const b of buys) {
    if (s.over) refuse('The game is over');
    buy(s, seat, b);
  }
  if (buys.length > 1 && !told)
    told = { by: seat, did: 'spend', at: s.news!.at, count: buys.length };
  if (told) {
    if (paths.length) told.paths = paths;
    s.news = told;
  }
  if (p.end === true && !s.over) pass(s);
}

function pass(s: State) {
  const seat = s.turn;
  for (const u of s.units) {
    if (u.seat !== seat) continue;
    if (!u.did) u.hp = Math.min(maxHp(s, u), u.hp + (townAt(s, u.at) ? 2 : 1));
    u.did = 0;
  }
  const n = s.sides.length;
  let next = seat;
  do {
    next = (next + 1) % n;
    if (next === 0) {
      if (s.round >= s.rounds) {
        s.over = true;
        return;
      }
      s.round++;
    }
  } while (!alive(s, next));
  s.turn = next;
  const won: number[] = [];
  for (const u of s.units.slice()) {
    if (u.seat !== next || s.over) continue;
    const t = townAt(s, u.at);
    if (!t || t.owner === next) continue;
    take(s, u, t, { by: next, did: 'go', at: t.at });
    won.push(t.at);
  }
  if (won.length && s.news) s.news.won = won;
  if (!s.over) s.sides[next].coins += income(s, next);
}

export function endTurn(s: State, seat: Seat) {
  s.news = { by: seat, did: 'end', at: -1 };
  pass(s);
}

export function outcome(s: State): Result | null {
  if (!s.over) return null;
  const all = scores(s);
  const left = all.filter((n) => n > 0).length;
  const top = Math.max(...all);
  const winners = all.flatMap((n, i) => (n === top ? [i] : []));
  if (left === 1) return { winners, label: 'Last band standing' };
  if (winners.length > 1) return { winners, label: `Tied at ${top} points` };
  return { winners, label: `Won with ${top} points` };
}

export function copy(s: State): State {
  return {
    ...s,
    towns: s.towns.map((t) => ({ ...t })),
    units: s.units.map((u) => ({ ...u })),
    sides: s.sides.map((d) => ({ coins: d.coins, crafts: d.crafts.slice() })),
  };
}
