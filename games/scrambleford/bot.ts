import { bestOf, type Random, routes, type Seat, type Strength } from 'zolvery';
import {
  afloat,
  around,
  type Buy,
  buy,
  type Craft,
  cacheAt,
  cant,
  clash,
  copy,
  cover,
  type Gift,
  giftsFor,
  has,
  held,
  holder,
  type Kind,
  mapOf,
  maxHp,
  type Order,
  order,
  type Plan,
  pace,
  points,
  room,
  type State,
  sight,
  TOP,
  type Town,
  targets,
  townAt,
  UNITS,
  type Unit,
  unitAt,
  walks,
} from './rules';

const NOISE: Record<Strength, number> = { easy: 10, medium: 5, hard: 1 };
const IDLE: Record<Strength, number> = { easy: 6, medium: 3, hard: 0 };

const hidden = (s: State, i: number) => s.land[i] === '?';
const ahead = (s: State) => s.rounds - s.round;

function mist(s: State, i: number, reach: number) {
  let n = 0;
  for (const j of around(s.size, i, reach)) if (s.land[j] === '?') n++;
  return n;
}

/** What taking this town is worth. */
function prize(s: State, t: Town) {
  const left = ahead(s);
  let v = 14 + points(t) * (5 + left * 0.4);
  if (t.owner >= 0) {
    if (s.round >= s.rounds) return -5;
    v += points(t) * 3;
    if (held(s, t.owner) === 1) v += 20;
  }
  return v;
}

interface Field {
  /** Steps to the nearest town or cache worth having. */
  goal: readonly number[];
  /** Steps to the nearest unexplored ground. */
  edge: readonly number[];
  /** Steps to the nearest rival. */
  war: readonly number[];
}

function field(s: State, seat: Seat): Field {
  const { g, b } = mapOf(s.size);
  const sails = has(s, seat, 'sails');
  const open = (i: number) => sails || s.land[i] !== 'w';
  const far = (from: number[]) =>
    from.length ? routes(b, from, { open }).steps : g.fill(() => -1);
  const goals = s.caches.map((c) => c.at);
  const war: number[] = [];
  for (const t of s.towns) {
    if (t.owner === seat || holder(s, t)?.seat === seat) continue;
    if (t.owner < 0) goals.push(t.at);
    else war.push(t.at);
  }
  for (const o of s.units) if (o.seat !== seat) war.push(o.at);
  return {
    goal: far(goals),
    edge: far(g.cells.filter((i) => hidden(s, i))),
    war: far(war),
  };
}

function choose(s: State, u: Unit, f: Field, strength: Strength, random: Random): Order | null {
  const { g } = mapOf(s.size);
  const kind = UNITS[u.kind];
  const noise = NOISE[strength];
  const careful = strength !== 'easy';
  const foes = s.units.filter((o) => o.seat !== u.seat);
  const mine = s.towns.filter((t) => t.owner === u.seat);
  const friends = s.units.filter((o) => o.seat === u.seat && o.id !== u.id);
  const hurt = maxHp(u) - u.hp;
  const under = townAt(s, u.at);
  if (under && under.owner !== u.seat && s.round < s.rounds) return null;

  const danger = careful
    ? mine.filter((t) => foes.some((o) => g.distance(o.at, t.at) <= pace(s, o) + 1))
    : [];
  const scout = f.goal[u.at] < 0 || f.goal[u.at] > 3;

  const ground = (i: number) => {
    let v = 0;
    if (f.goal[i] >= 0) v -= 2.4 * Math.min(8, f.goal[i]);
    if (f.war[i] >= 0) v -= 1.8 * Math.min(8, f.war[i]);
    if (f.edge[i] >= 0) {
      v -= (scout ? 2 : 0.6) * Math.min(8, f.edge[i]);
      v += Math.min(8, mist(s, i, sight(s, i))) * (scout ? 0.7 : 0.3);
    }
    for (const o of friends) if (g.distance(i, o.at) <= 1) v -= 0.8;
    let threat = 0;
    for (const o of foes) {
      const k = UNITS[o.kind];
      if (g.distance(i, o.at) <= pace(s, o) + k.range) threat += k.hit;
    }
    if (careful) {
      v -= threat * (u.hp <= 2 || u.kind === 'slinger' ? 1.2 : 0.4);
      if (threat) v += 1.5 * cover(s, i);
    }
    if (afloat(s, i)) v -= 0.8;
    const t = townAt(s, i);
    if (t && t.owner === u.seat) {
      if (danger.includes(t)) v += 10 + points(t) * 3 + (mine.length === 1 ? 20 : 0);
      else v -= 1.5;
    } else for (const d of danger) if (g.distance(i, d.at) === 1 && !unitAt(s, d.at)) v += 4;
    return v;
  };

  const strike = (o: Unit, from: number) => {
    const c = clash(s, u, o, from);
    let v = c.dealt * 2.4 - c.back * 1.2;
    const t = townAt(s, o.at);
    if (c.fells) {
      v += 6 + UNITS[o.kind].cost;
      if (t && t.owner !== u.seat && kind.range === 1) v += Math.max(0, prize(s, t));
    }
    for (const d of danger) if (g.distance(o.at, d.at) <= 2) v += 4;
    if (t && t.owner === u.seat) v += c.fells ? 15 + points(t) * 6 : 6;
    return v;
  };

  const here = ground(u.at);
  let top = here + (hurt > 0 ? 2.5 : 0.5);
  let pick: Order | null = null;
  const offer = (v: number, o: Order) => {
    const n = v + random.next() * noise;
    if (n > top) {
      top = n;
      pick = o;
    }
  };
  for (const o of targets(s, u)) offer(here + strike(o, u.at), { from: u.at, hit: o.at });
  if (u.did) return pick;
  for (const i of walks(s, u).reached) {
    if (hidden(s, i)) continue;
    if (cacheAt(s, i)) {
      offer(here + 16, { from: u.at, to: i });
      continue;
    }
    const t = townAt(s, i);
    if (t && t.owner !== u.seat) {
      if (t.owner < 0 || s.round < s.rounds) offer(here + prize(s, t), { from: u.at, to: i });
      continue;
    }
    const v = ground(i);
    offer(v, { from: u.at, to: i });
    for (const o of foes)
      if (g.distance(i, o.at) <= kind.range)
        offer(v + strike(o, i), { from: u.at, to: i, hit: o.at });
  }
  return pick;
}

function purchase(s: State, seat: Seat, strength: Strength, random: Random): Buy | null {
  const { g } = mapOf(s.size);
  if (s.sides[seat].coins < 2) return null;
  const left = ahead(s);
  const last = s.round >= s.rounds;
  const mine = s.towns.filter((t) => t.owner === seat);
  const foes = s.units.filter((o) => o.seat !== seat);
  const band = s.units.filter((u) => u.seat === seat);
  const have = band.length;
  const free = s.towns.filter((t) => t.owner < 0).length + s.caches.length * 0.5;
  let fog = 0;
  let water = 0;
  for (const i of g.cells) {
    if (s.land[i] === '?') fog++;
    else if (s.land[i] === 'w') water++;
  }
  const dark = fog / g.size;
  const options: { b: Buy; v: number }[] = [];
  const add = (b: Buy, v: number) => {
    if (!cant(s, seat, b)) options.push({ b, v: v + random.next() * NOISE[strength] });
  };
  const near = (at: number) => {
    let d = 9;
    for (const o of foes) d = Math.min(d, g.distance(o.at, at));
    return d;
  };

  for (const t of mine) {
    if (t.level >= TOP) continue;
    const base = 7 + Math.min(left, 6) * 0.6 - t.level + (near(t.at) > 3 ? 1 : 0);
    const worth: Record<Gift, number> = {
      market: Math.min(left, 8) * 0.6,
      lookout: 2 + Math.min(20, mist(s, t.at, 4)) * 0.15,
      walls: 8 - Math.min(left, 8) * 0.6 + (near(t.at) <= 3 ? 1 : 0),
      bruiser: last ? 0 : 2 + Math.min(left, 6) * 0.6,
      statue: 0,
    };
    for (const gift of giftsFor(t.level + 1)) add({ grow: t.at, gift }, base + worth[gift]);
  }

  const rivals = foes.length / (s.sides.length - 1);
  const met = s.sides[seat].met.length > 0;
  const want = Math.min(
    room(s, seat),
    Math.ceil(1.5 + free / 2 + dark * 2 + rivals * 0.8 + (met ? 1 : 0)),
  );
  const siege = mine.some((t) => holder(s, t));
  if ((!last || siege) && have < want + (siege ? 1 : 0)) {
    const at = bestOf(
      mine.filter((t) => !unitAt(s, t.at)),
      (t) => -near(t.at) + mist(s, t.at, 4) * 0.05,
    )?.at;
    if (at !== undefined) {
      const count = (k: Kind) => band.filter((u) => u.kind === k).length;
      const theirs = (k: Kind) => foes.filter((u) => u.kind === k).length;
      const v = 8 + (want - have) * 2 + (near(at) <= 3 ? 5 : 0) + (have === 0 ? 12 : 0);
      add({ hire: 'guard', at }, v - count('guard') + theirs('rider'));
      add({ hire: 'slinger', at }, v + 2 - count('slinger') * 3);
      add({ hire: 'rider', at }, v + 3 - count('rider') * 2 + theirs('slinger'));
    }
  }
  if (!last) {
    const craft = (c: Craft, v: number) => add({ learn: c }, v);
    const stuck = water > 4 && !free && !foes.length ? 4 : 0;
    craft('riding', 6 + left * 0.6 + dark * 3);
    craft('slings', 5 + left * 0.5 + (met ? 3 : 0));
    craft('sails', 2 + Math.min(6, water * 0.3) + stuck + left * 0.7);
    craft('trade', left * 1.8);
    craft('padding', have * 2 + left * 0.4);
    craft('trails', have * 1.2 + left * 0.6);
  }
  const best = bestOf(options, (o) => o.v);
  if (best && best.v > 6) return best.b;
  // Spare coins go to statues in the safest town, unless a town is still worth growing.
  if (!last && mine.some((t) => t.level < TOP && !holder(s, t))) return null;
  const safe = bestOf(
    mine.filter((t) => t.level >= TOP && !cant(s, seat, { grow: t.at, gift: 'statue' })),
    (t) => near(t.at),
  );
  return safe ? { grow: safe.at, gift: 'statue' } : null;
}

/** Plays from what `seat` can see. */
export function botMove(
  s: State,
  seat: Seat,
  strength: Strength,
  random: Random,
): ['plan', Plan] | ['end'] {
  const c = copy(s);
  const orders: Order[] = [];
  const watched =
    s.units.some((u) => u.seat !== seat) || s.towns.some((t) => t.owner >= 0 && t.owner !== seat);
  // Several players at the table means fewer, fuller steps, and one step while nobody watches.
  const fold = !watched ? 12 : s.sides.length > 2 ? 4 : 3;
  let full = false;
  let f = field(c, seat);
  for (const { id } of s.units) {
    const u = c.units.find((x) => x.id === id);
    if (!u || u.seat !== seat || u.did > 1) continue;
    // Weaker bots sometimes leave a unit idle for the turn.
    const whim = (Math.imul(u.at * 31 + s.round * 17 + u.hp, 2654435761) >>> 8) % 20;
    if (whim < IDLE[strength]) continue;
    const o = choose(c, u, f, strength, random);
    if (!o) continue;
    if (full) return ['plan', { orders }];
    const t = o.to === undefined ? undefined : townAt(c, o.to);
    const finds = o.to !== undefined && !!cacheAt(c, o.to);
    const loud = o.hit !== undefined || (!!t && t.owner !== seat);
    if (o.hit !== undefined && orders.length) return ['plan', { orders }];
    orders.push(o);
    order(c, seat, o);
    // Ground uncovered mid-plan is still unknown here, so later orders keep off it.
    c.sides[seat].fog = s.sides[seat].fog;
    // What a cache holds is unknown until it opens.
    if (finds) return ['plan', { orders }];
    if (loud) f = field(c, seat);
    full = o.hit !== undefined || orders.length >= fold;
  }
  const buys: Buy[] = [];
  const most = strength === 'easy' ? 2 : 8;
  while (buys.length < most) {
    const b = purchase(c, seat, strength, random);
    if (!b) break;
    buys.push(b);
    buy(c, seat, b);
  }
  if (!orders.length && !buys.length) return ['end'];
  return ['plan', { orders, buys, end: true }];
}
