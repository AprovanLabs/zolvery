import {
  ALL_DIRS,
  type Biome,
  explore,
  type FloodBoard,
  type Fog,
  fogOver,
  type GridShape,
  grid,
  hideInFog,
  isExplored,
  pathInFog,
  type Random,
  type Result,
  readChoice,
  refuse,
  routes,
  type Seat,
  scatter,
  sightFrom,
  terrain,
} from 'zolvery';

export type Land = 'w' | 'm' | 'f' | 'h';
export type Kind = 'guard' | 'slinger' | 'rider' | 'bruiser';
export type Craft = 'riding' | 'slings' | 'sails' | 'trails' | 'padding' | 'trade';
export type Gift = 'market' | 'lookout' | 'walls' | 'bruiser' | 'statue';
export type Loot = 'coins' | 'craft' | 'recruit' | 'chart';
export type Shape = 'continent' | 'islands' | 'lakes';

export const LANDS: Record<Land, string> = { w: 'Water', m: 'Meadow', f: 'Woods', h: 'Hill' };

export const UNITS: Record<
  Kind,
  {
    name: string;
    cost: number;
    hp: number;
    hit: number;
    move: number;
    range: number;
    needs?: Craft;
  }
> = {
  guard: { name: 'Guard', cost: 2, hp: 5, hit: 2, move: 2, range: 1 },
  slinger: { name: 'Slinger', cost: 3, hp: 3, hit: 2, move: 2, range: 2, needs: 'slings' },
  rider: { name: 'Rider', cost: 4, hp: 4, hit: 3, move: 3, range: 1, needs: 'riding' },
  bruiser: { name: 'Bruiser', cost: 8, hp: 8, hit: 3, move: 2, range: 1 },
};
/** Units that can be hired. */
export const KINDS: Kind[] = ['guard', 'slinger', 'rider'];

export const CRAFTS: Record<
  Craft,
  { name: string; cost: number; about: string; long: string; needs?: Craft }
> = {
  riding: { name: 'Riding', cost: 4, about: 'Riders', long: 'Lets you hire riders.' },
  slings: { name: 'Slings', cost: 4, about: 'Slingers', long: 'Lets you hire slingers.' },
  sails: {
    name: 'Sails',
    cost: 3,
    about: 'Boats',
    long: 'Units can sail across water, 3 tiles a turn.',
  },
  trails: {
    name: 'Trails',
    cost: 7,
    about: 'Cross woods',
    long: 'Woods and hills no longer stop your units.',
    needs: 'riding',
  },
  padding: {
    name: 'Padding',
    cost: 7,
    about: '+2 health',
    long: 'Every unit gets 2 more health.',
    needs: 'slings',
  },
  trade: {
    name: 'Trade',
    cost: 7,
    about: '+2 coins',
    long: 'Earn 2 more coins every turn.',
    needs: 'sails',
  },
};
export const CRAFT_IDS: Craft[] = ['riding', 'slings', 'sails', 'trails', 'padding', 'trade'];

export const GIFTS: Record<Gift, { name: string; about: string; long: string }> = {
  market: {
    name: 'Market',
    about: '+1 coin a turn here',
    long: 'This town earns 1 more coin every turn.',
  },
  lookout: {
    name: 'Lookout',
    about: 'Reveal 4 tiles, free guard',
    long: 'Reveals 4 tiles around this town and brings a free guard.',
  },
  walls: {
    name: 'Walls',
    about: '+2 points, 2 less damage',
    long: 'Worth 2 more points. Units inside take 2 less damage in all.',
  },
  statue: {
    name: 'Statue',
    about: '+1 point',
    long: 'Adds 1 point to a fully grown town.',
  },
  bruiser: {
    name: 'Bruiser',
    about: 'A mighty unit joins',
    long: 'A mighty bruiser joins you here.',
  },
};
/** The level at which a town is fully grown. */
export const TOP = 3;

/** The rewards offered on reaching each level. Past the top, only statues. */
export const giftsFor = (level: number): Gift[] =>
  level === 2 ? ['market', 'lookout'] : level === 3 ? ['walls', 'bruiser'] : ['statue'];
export const MOST_UNITS = 7;
export const SAIL = 3;
export const LOOT_COINS = 4;
export const MEET_COINS = 2;

export interface Town {
  at: number;
  /** -1 while nobody holds it. */
  owner: Seat;
  level: number;
  market?: boolean;
  walls?: boolean;
  statues?: number;
}

export interface Unit {
  id: number;
  seat: Seat;
  kind: Kind;
  at: number;
  hp: number;
  /** 0 ready, 1 moved, 2 done. */
  did: number;
  /** Has more than the usual health. */
  padded?: boolean;
}

export interface Cache {
  at: number;
  /** Unknown in a view. */
  loot?: Loot;
}

export interface Side {
  coins: number;
  crafts: Craft[];
  fog: Fog;
  /** Rivals met so far. */
  met: Seat[];
  /** Where this side began. */
  home: number;
  hired: number;
  /** In a view, what this side holds out of sight. */
  unseen?: { score: number; held: number };
}

export interface News {
  by: Seat;
  did: 'go' | 'hit' | 'hire' | 'grow' | 'learn' | 'end' | 'spend';
  at: number;
  paths?: number[][];
  kind?: Kind;
  craft?: Craft;
  gift?: Gift;
  loot?: Loot;
  /** Damage dealt, or a town's new level. */
  n?: number;
  /** Whose unit or town it was. */
  foe?: Seat;
  felled?: boolean;
  took?: boolean;
  holds?: boolean;
  /** A rival met for the first time. */
  met?: Seat;
  /** A rival the next seat met as its turn began. */
  greet?: Seat;
  /** Towns the next seat took by holding them into its turn. */
  won?: { at: number; from: Seat }[];
  count?: number;
}

export interface State {
  size: number;
  /** One letter per cell, `?` where a view hides it. */
  land: string;
  towns: Town[];
  units: Unit[];
  caches: Cache[];
  sides: Side[];
  turn: Seat;
  /** Counting from 1. */
  round: number;
  rounds: number;
  over: boolean;
  news: News | null;
  /** Whose view this is, -1 for a spectator. Absent in the full state. */
  viewer?: Seat;
}

export interface Order {
  from: number;
  to?: number;
  hit?: number;
}
export type Buy = { grow: number; gift: Gift } | { hire: Kind; at: number } | { learn: Craft };
export interface Plan {
  orders?: Order[];
  buys?: Buy[];
  end?: boolean;
}

interface Map8 {
  g: GridShape;
  b: FloodBoard;
  sight: number[][][];
}
const maps: Record<number, Map8> = {};
export function mapOf(size: number): Map8 {
  if (!maps[size]) {
    const g = grid(size);
    const near = g.cells.map((i) => g.neighbors(i, ALL_DIRS));
    maps[size] = { g, b: { size: g.size, neighbors: (i) => near[i] }, sight: [] };
  }
  return maps[size];
}

export function around(size: number, i: number, reach: number) {
  const m = mapOf(size);
  if (!m.sight[reach]) m.sight[reach] = [];
  const list = m.sight[reach];
  if (!list[i]) list[i] = sightFrom(m.g, i, reach, ALL_DIRS);
  return list[i];
}

const BIOMES: Biome<Land>[] = [
  { id: 'h', share: 0.16, on: 'high' },
  { id: 'f', share: 0.28, on: 'wet' },
  { id: 'm' },
];

export function start(seats: number, shape: Shape, rounds: number, random: Random): State {
  const size = seats === 2 ? 10 : 11;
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
  const allDry = g.cells.filter((i) => land[i] !== 'w');
  const others = (k: number, i: number) =>
    Math.min(...made.starts.filter((_, j) => j !== k).map((o) => g.distance(o, i)));
  const taken = made.starts.slice();
  const isles = shape === 'islands';

  /** One spot for every start, on its own side of the map. */
  const each = (lo: number, hi: number) =>
    made.starts.map((st, k) => {
      const isle = made.islands.find((x) => x.includes(st)) ?? [];
      const own = (isles ? dry : dry.filter((i) => isle.includes(i))) as number[];
      const near = (list: readonly number[], a: number, b: number, edge: number) =>
        scatter(random, 1, {
          from: list,
          gap: 2,
          apart: g.distance,
          taken,
          fits: (i) => {
            const d = g.distance(st, i);
            return d >= a && d <= b && others(k, i) >= d + edge;
          },
        })[0];
      const at =
        near(own, lo, hi, 2) ??
        near(own, lo, hi + 1, 2) ??
        near(own, lo, hi, 1) ??
        near(dry, lo, hi, 1) ??
        near(allDry, lo, hi + 1, 1) ??
        near(inner, lo, hi + 1, 1) ??
        near(g.cells, 2, 5, 0) ??
        near(g.cells, 2, 6, -9);
      if (at !== undefined) taken.push(at);
      return at;
    });

  const free = [...each(2, 2), ...each(3, 4)].filter((i) => i !== undefined);
  const loot: Loot[] = ['coins', 'craft', 'recruit', 'chart'];
  const shared = random.pick(loot);
  const caches: Cache[] = each(3, 4)
    .filter((i) => i !== undefined)
    .map((at) => ({ at, loot: shared }));
  // A few more lie between the starts for whoever finds them first.
  const between = scatter(random, seats === 2 ? 1 : 2, {
    from: allDry,
    gap: 2,
    apart: g.distance,
    taken,
    fits: (i) => {
      const d = made.starts.map((st) => g.distance(st, i)).sort((a, b) => a - b);
      return d[0] >= 3 && d[1] - d[0] <= 1;
    },
  });
  for (const at of between) caches.push({ at, loot: random.pick(loot) });

  const spots = [...made.starts, ...free];
  for (const i of spots) land[i] = 'm';
  for (const c of caches) if (land[c.at] === 'w') land[c.at] = 'm';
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
    caches,
    sides: made.starts.map((home) => ({
      // Later seats start a little richer to make up for moving second.
      coins: 3 + made.starts.indexOf(home) * (seats === 2 ? 2 : 1),
      crafts: isles ? ['sails'] : [],
      fog: explore(fogOver(g), around(size, home, 2)),
      met: [],
      home,
      hired: 1,
    })),
    turn: 0,
    round: 1,
    rounds,
    over: false,
    news: null,
  };
  for (let i = 0; i < seats; i++) meet(s, i, { by: i, did: 'end', at: -1 });
  s.sides[0].coins += income(s, 0);
  return s;
}

export const townAt = (s: State, i: number) => s.towns.find((t) => t.at === i);
export const unitAt = (s: State, i: number) => s.units.find((u) => u.at === i);
export const cacheAt = (s: State, i: number) => s.caches.find((c) => c.at === i);
export const has = (s: State, seat: Seat, c: Craft) => s.sides[seat].crafts.includes(c);
export const knows = (s: State, seat: Seat, i: number) => isExplored(s.sides[seat].fog, i);
export const maxHp = (u: { kind: Kind; padded?: boolean }) => UNITS[u.kind].hp + (u.padded ? 2 : 0);
/** What the next level of a town costs, or a statue once it is fully grown. */
export const growCost = (t: Town) => (t.level === 1 ? 4 : t.level === 2 ? 8 : 10);
export const afloat = (s: State, i: number) => s.land[i] === 'w';
export const pace = (s: State, u: Unit) => (afloat(s, u.at) ? SAIL : UNITS[u.kind].move);
export const sight = (s: State, i: number) => (s.land[i] === 'h' ? 2 : 1);

export const points = (t: Town) => t.level + (t.walls ? 2 : 0) + (t.statues ?? 0);

export function score(s: State, seat: Seat) {
  let n = s.sides[seat].unseen?.score ?? 0;
  for (const t of s.towns) if (t.owner === seat) n += points(t);
  return n;
}
export const scores = (s: State) => s.sides.map((_, i) => score(s, i));
export const held = (s: State, seat: Seat) =>
  (s.sides[seat].unseen?.held ?? 0) + s.towns.filter((t) => t.owner === seat).length;
export const alive = (s: State, seat: Seat) => held(s, seat) > 0;

export function income(s: State, seat: Seat) {
  let n = has(s, seat, 'trade') ? 2 : 0;
  for (const t of s.towns) if (t.owner === seat) n += t.level + (t.market ? 1 : 0);
  return n;
}

export const army = (s: State, seat: Seat) => s.units.filter((u) => u.seat === seat).length;
export const room = (s: State, seat: Seat) => Math.min(MOST_UNITS, held(s, seat) + 2);

/** Damage a unit on this cell shrugs off. */
export function cover(s: State, i: number) {
  const t = townAt(s, i);
  if (t) return t.walls ? 2 : 1;
  return s.land[i] === 'h' ? 1 : 0;
}

/** Where a unit can walk now. */
export function walks(s: State, u: Unit) {
  const { b } = mapOf(s.size);
  const fog = s.sides[u.seat].fog;
  const busy = new Set(s.units.map((o) => o.at));
  const prize = new Set(s.caches.map((c) => c.at));
  for (const t of s.towns) if (t.owner !== u.seat) prize.add(t.at);
  const trails = has(s, u.seat, 'trails');
  const sails = has(s, u.seat, 'sails');
  const wet = afloat(s, u.at);
  return routes(b, u.at, {
    most: u.did ? 0 : pace(s, u),
    open: (i) => fog[i] === '1' && !busy.has(i) && (sails || s.land[i] !== 'w'),
    halt: (i) =>
      prize.has(i) || (wet ? s.land[i] !== 'w' : trails ? s.land[i] === 'w' : s.land[i] !== 'm'),
  });
}

export function targets(s: State, u: Unit, from = u.at): Unit[] {
  if (u.did > 1) return [];
  const { g } = mapOf(s.size);
  const r = UNITS[u.kind].range;
  return s.units.filter(
    (o) => o.seat !== u.seat && g.distance(from, o.at) <= r && knows(s, u.seat, o.at),
  );
}

/** What an attack from `from` would do. */
export function clash(s: State, u: Unit, o: Unit, from = u.at) {
  const { g } = mapOf(s.size);
  let hit = UNITS[u.kind].hit;
  if (u.kind === 'rider' && o.kind === 'slinger') hit++;
  if (u.kind === 'rider' && o.kind === 'guard') hit--;
  const dealt = Math.max(1, hit - cover(s, o.at));
  const fells = dealt >= o.hp;
  const back = !fells && g.distance(from, o.at) <= UNITS[o.kind].range ? Math.min(1, u.hp - 1) : 0;
  return { dealt, fells, back };
}

function reveal(s: State, seat: Seat, i: number, reach: number) {
  const side = s.sides[seat];
  side.fog = explore(side.fog, around(s.size, i, reach));
}

/** Rewards the first sight of each rival. */
function meet(s: State, seat: Seat, news: News) {
  const side = s.sides[seat];
  if (side.met.length >= s.sides.length - 1) return;
  const see = (o: Seat, at: number) => {
    if (o < 0 || o === seat || side.fog[at] !== '1' || side.met.includes(o)) return;
    side.met.push(o);
    side.coins += MEET_COINS;
    news.met = o;
  };
  for (const t of s.towns) see(t.owner, t.at);
  for (const u of s.units) see(u.seat, u.at);
}

function enlist(s: State, seat: Seat, kind: Kind, at: number) {
  const side = s.sides[seat];
  const u: Unit = { id: seat + side.hired++ * s.sides.length, seat, kind, at, hp: 0, did: 2 };
  if (has(s, seat, 'padding')) u.padded = true;
  u.hp = maxHp(u);
  s.units.push(u);
  return u;
}

/** A free cell for a new unit at or beside `i`, or -1. */
export function spotNear(s: State, seat: Seat, i: number) {
  const sails = has(s, seat, 'sails');
  for (const j of around(s.size, i, 1)) {
    if (unitAt(s, j) || cacheAt(s, j)) continue;
    const t = townAt(s, j);
    if (t && t.owner !== seat) continue;
    if (s.land[j] === 'w' && !sails) continue;
    return j;
  }
  return -1;
}

function learn(s: State, seat: Seat, c: Craft) {
  s.sides[seat].crafts.push(c);
  if (c === 'padding')
    for (const u of s.units)
      if (u.seat === seat) {
        u.padded = true;
        u.hp += 2;
      }
}

export const learnable = (s: State, seat: Seat) =>
  CRAFT_IDS.filter((c) => !has(s, seat, c) && (!CRAFTS[c].needs || has(s, seat, CRAFTS[c].needs!)));

function take(s: State, u: Unit, t: Town, news: News) {
  const was = t.owner;
  t.owner = u.seat;
  news.took = true;
  reveal(s, u.seat, t.at, 2);
  if (was >= 0) {
    news.foe = was;
    if (!alive(s, was)) {
      s.units = s.units.filter((o) => o.seat !== was);
      if (s.sides.filter((_, i) => alive(s, i)).length === 1) s.over = true;
    }
  }
}

function open(s: State, u: Unit, c: Cache, news: News) {
  s.caches = s.caches.filter((x) => x !== c);
  const side = s.sides[u.seat];
  let loot = c.loot ?? 'coins';
  if (loot === 'craft') {
    const can = learnable(s, u.seat);
    if (can.length) {
      // Fixed by the place, so that a move needs no chance of its own.
      const pick = can[(c.at * 7 + s.round) % can.length];
      learn(s, u.seat, pick);
      news.craft = pick;
    } else loot = 'coins';
  } else if (loot === 'recruit') {
    const at = spotNear(s, u.seat, c.at);
    if (at >= 0 && army(s, u.seat) < MOST_UNITS) enlist(s, u.seat, 'rider', at);
    else loot = 'coins';
  } else if (loot === 'chart') {
    reveal(s, u.seat, c.at, 4);
    side.coins += 2;
  }
  if (loot === 'coins') side.coins += LOOT_COINS;
  news.loot = loot;
}

/** The rival unit holding this town. */
export function holder(s: State, t: Town) {
  const u = unitAt(s, t.at);
  return u && u.seat !== t.owner ? u : undefined;
}

/** Free towns fall at once. A rival's town must be held until the next turn. */
function claim(s: State, u: Unit, news: News) {
  reveal(s, u.seat, u.at, sight(s, u.at));
  const c = cacheAt(s, u.at);
  if (c) {
    u.did = 2;
    return open(s, u, c, news);
  }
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
    const path = way.path(o.to)!.reverse();
    news.paths = [path];
    news.at = o.to;
    for (const i of path) reveal(s, seat, i, 1);
    u.at = o.to;
    u.did = 1;
    claim(s, u, news);
  }
  if (o.hit !== undefined) {
    if (u.did > 1) refuse('That unit is done for this turn');
    const foe = g.isCell(o.hit) ? unitAt(s, o.hit) : undefined;
    if (!foe || !targets(s, u).includes(foe)) refuse('That is out of reach');
    const { dealt, fells, back } = clash(s, u, foe);
    Object.assign(news, { did: 'hit', at: foe.at, n: dealt, foe: foe.seat });
    u.did = 2;
    foe.hp -= dealt;
    u.hp -= back;
    // Whoever is struck sees where the blow came from.
    reveal(s, foe.seat, u.at, 0);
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
  meet(s, seat, news);
  s.news = news;
}

/** Why a purchase can't be made, or null. */
export function cant(s: State, seat: Seat, buy: Buy): string | null {
  const coins = s.sides[seat].coins;
  if ('learn' in buy) {
    const c = CRAFTS[buy.learn];
    if (has(s, seat, buy.learn)) return `You already know ${c.name}`;
    if (c.needs && !has(s, seat, c.needs)) return `Learn ${CRAFTS[c.needs].name} first`;
    return coins < c.cost ? `${c.name} costs ${c.cost} coins` : null;
  }
  const t = townAt(s, 'grow' in buy ? buy.grow : buy.at);
  if (!t || t.owner !== seat) return 'Choose one of your towns';
  if ('hire' in buy) {
    const needs = UNITS[buy.hire].needs;
    if (needs && !has(s, seat, needs)) return `Learn ${CRAFTS[needs].name} in Crafts first`;
  }
  if (holder(s, t)) return 'Drive the rival out of this town first';
  if ('grow' in buy) {
    if (coins < growCost(t))
      return `${t.level < TOP ? 'Growing' : 'A statue'} costs ${growCost(t)} coins`;
    if (buy.gift === 'bruiser' && spotNear(s, seat, t.at) < 0) return 'No room for a bruiser here';
    return null;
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
    const gift = readChoice(Object.keys(GIFTS) as Gift[], x.gift, 'Choose a reward');
    return { grow: x.grow, gift };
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
    learn(s, seat, b.learn);
    news = { by: seat, did: 'learn', at: -1, craft: b.learn };
  } else if ('grow' in b) {
    const t = townAt(s, b.grow)!;
    if (!giftsFor(t.level + 1).includes(b.gift)) refuse('Choose a reward on offer');
    side.coins -= growCost(t);
    if (b.gift === 'statue') t.statues = (t.statues ?? 0) + 1;
    else t.level++;
    news = { by: seat, did: 'grow', at: t.at, n: t.level, gift: b.gift };
    if (b.gift === 'market') t.market = true;
    else if (b.gift === 'walls') t.walls = true;
    else if (b.gift === 'lookout') {
      reveal(s, seat, t.at, 4);
      const at = spotNear(s, seat, t.at);
      if (at >= 0) enlist(s, seat, 'guard', at);
    } else enlist(s, seat, 'bruiser', spotNear(s, seat, t.at));
    meet(s, seat, news);
  } else {
    side.coins -= UNITS[b.hire].cost;
    enlist(s, seat, b.hire, b.at);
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
  if (orders.length > MOST_UNITS + 4 || buys.length > 12) refuse('Too much at once');
  if (!orders.length && !buys.length) refuse('Choose something to do');
  const told: News[] = [];
  const paths: number[][] = [];
  for (const o of orders) {
    if (s.over) refuse('The game is over');
    order(s, seat, o);
    const e = s.news!;
    if (e.paths) paths.push(e.paths[0]);
    told.push(e);
  }
  for (const b of buys) {
    if (s.over) refuse('The game is over');
    told.push(buy(s, seat, b));
  }
  const loud = (e: News) =>
    e.did === 'hit' ? 4 : e.took || e.holds ? 3 : e.loot ? 2 : e.did === 'go' ? 1 : 0;
  let top = told[0];
  for (const e of told) if (loud(e) > loud(top)) top = e;
  if (loud(top) === 0 && buys.length > 1) {
    const shown = told.find((e) => e.at >= 0);
    top = { by: seat, did: 'spend', at: shown?.at ?? -1, count: buys.length };
  }
  const met = told.find((e) => e.met !== undefined)?.met;
  if (met !== undefined) top.met = met;
  if (paths.length) top.paths = paths;
  s.news = top;
  if (p.end === true && !s.over) pass(s);
}

function pass(s: State) {
  const seat = s.turn;
  for (const u of s.units) {
    if (u.seat !== seat) continue;
    if (!u.did) u.hp = Math.min(maxHp(u), u.hp + (townAt(s, u.at) ? 2 : 1));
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
  const won: { at: number; from: Seat }[] = [];
  for (const u of s.units.slice()) {
    if (u.seat !== next || s.over) continue;
    const t = townAt(s, u.at);
    if (!t || t.owner === next) continue;
    won.push({ at: t.at, from: t.owner });
    take(s, u, t, { by: next, did: 'go', at: t.at });
  }
  if (won.length && s.news) s.news.won = won;
  if (!s.over) {
    const dawn: News = { by: next, did: 'end', at: -1 };
    meet(s, next, dawn);
    if (dawn.met !== undefined && s.news) s.news.greet = dawn.met;
    s.sides[next].coins += income(s, next);
  }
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

/** What `seat` may know of the latest news. */
function heard(s: State, seat: Seat, fog: Fog): News | null {
  const e = s.news;
  if (!e) return null;
  const sees = (i: number) => i >= 0 && fog[i] === '1';
  const won = e.won?.filter((w) => sees(w.at));
  let out: News | null = null;
  if (e.by === seat) out = { ...e };
  else {
    const paths = (e.paths ?? []).map((p) => pathInFog(fog, p)).filter((p) => p.length > 1);
    if (e.did === 'end') out = { by: e.by, did: 'end', at: -1 };
    else if (sees(e.at)) {
      out = { by: e.by, did: e.did, at: e.at };
      if (e.kind) out.kind = e.kind;
      if (e.n !== undefined) out.n = e.n;
      if (e.foe !== undefined) out.foe = e.foe;
      if (e.felled) out.felled = true;
      if (e.took) out.took = true;
      if (e.holds) out.holds = true;
      if (e.loot) out.loot = e.loot;
      if (e.gift) out.gift = e.gift;
    } else if (paths.length) {
      const p = paths[paths.length - 1];
      out = { by: e.by, did: 'go', at: p[p.length - 1] };
      const u = unitAt(s, out.at);
      if (u) out.kind = u.kind;
    }
    if (out && paths.length) out.paths = paths;
  }
  if (won?.length) {
    if (!out) out = { by: e.by, did: 'end', at: -1 };
    out.won = won;
  } else if (out) delete out.won;
  if (e.greet !== undefined && s.turn === seat) {
    if (!out) out = { by: e.by, did: 'end', at: -1 };
    out.greet = e.greet;
  }
  return out;
}

/** The match as one seat knows it. Spectators see only what every player has explored. */
export function look(s: State, seat: Seat | null): State {
  if (s.over) return s;
  const { g } = mapOf(s.size);
  const me = seat ?? -1;
  let fog: Fog;
  if (seat !== null) fog = s.sides[seat].fog;
  else {
    const live = s.sides.filter((_, i) => alive(s, i));
    fog = g.cells.map((i) => (live.every((d) => d.fog[i] === '1') ? '1' : '0')).join('');
  }
  const sees = (x: { at: number }) => fog[x.at] === '1';
  return {
    ...s,
    viewer: me,
    land: hideInFog(fog, s.land.split(''), '?').join(''),
    towns: s.towns.filter(sees),
    units: s.units.filter(sees).map((u) => (u.seat === me ? u : { ...u, did: 0 })),
    caches: s.caches.filter(sees).map((c) => ({ at: c.at })),
    sides: s.sides.map((d, i) => {
      if (i === me) return d;
      const hidden = s.towns.filter((t) => t.owner === i && !sees(t));
      return {
        coins: 0,
        crafts: [],
        fog: '',
        met: [],
        home: -1,
        hired: 0,
        unseen: { score: hidden.reduce((n, t) => n + points(t), 0), held: hidden.length },
      };
    }),
    news: heard(s, me, fog),
  };
}

export function copy(s: State): State {
  return {
    ...s,
    towns: s.towns.map((t) => ({ ...t })),
    units: s.units.map((u) => ({ ...u })),
    caches: s.caches.slice(),
    sides: s.sides.map((d) => ({ ...d, crafts: d.crafts.slice(), met: d.met.slice() })),
  };
}
