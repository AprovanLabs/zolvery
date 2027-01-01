import { bestOf, type Random, type Seat, type Strength } from 'zolvery';
import {
  army,
  type Buy,
  buy,
  type Craft,
  cant,
  clash,
  copy,
  covered,
  held,
  holder,
  type Kind,
  mapOf,
  maxHp,
  type Order,
  order,
  type Plan,
  room,
  type State,
  type Town,
  targets,
  townAt,
  UNITS,
  type Unit,
  unitAt,
  walks,
} from './rules';

const NOISE: Record<Strength, number> = { easy: 10, medium: 5, hard: 1 };
const IDLE: Record<Strength, number> = { easy: 8, medium: 3, hard: 0 };

/** What taking this town is worth. */
function prize(s: State, t: Town) {
  const left = s.rounds - s.round;
  let v = 14 + t.level * (5 + left * 0.4);
  if (t.owner >= 0) {
    if (!left) return -5;
    v += t.level * 3;
    if (held(s, t.owner) === 1) v += 20;
  }
  return v;
}

function choose(s: State, u: Unit, strength: Strength, random: Random): Order | null {
  const { g } = mapOf(s.size);
  const kind = UNITS[u.kind];
  const noise = NOISE[strength];
  const careful = strength !== 'easy';
  const foes = s.units.filter((o) => o.seat !== u.seat);
  const goals = s.towns.filter(
    (t) => t.owner !== u.seat && !(t.owner >= 0 && holder(s, t)?.seat === u.seat),
  );
  const mine = s.towns.filter((t) => t.owner === u.seat);
  const friends = s.units.filter((o) => o.seat === u.seat && o.id !== u.id);
  const hurt = maxHp(s, u) - u.hp;
  const under = townAt(s, u.at);
  if (under && under.owner !== u.seat && s.round < s.rounds) return null;

  // Each unit leans toward a goal no friend is nearer to.
  const pull = goals.map((t) => {
    const d = g.distance(u.at, t.at);
    let crowd = 0;
    for (const f of friends) if (g.distance(f.at, t.at) < d) crowd++;
    return (t.owner < 0 ? 5 : 2) + t.level - crowd * 3;
  });
  const danger = careful
    ? mine.filter((t) => foes.some((o) => g.distance(o.at, t.at) <= UNITS[o.kind].move + 1))
    : [];

  const ground = (i: number) => {
    let v = 0;
    let best = -Infinity;
    for (let k = 0; k < goals.length; k++)
      best = Math.max(best, pull[k] - 2.2 * g.distance(i, goals[k].at));
    if (goals.length) v += best;
    let threat = 0;
    for (const o of foes) {
      const f = UNITS[o.kind];
      if (g.distance(i, o.at) <= f.move + f.range) threat += f.hit;
    }
    if (careful) {
      v -= threat * (u.hp <= 2 || u.kind === 'slinger' ? 1.2 : 0.4);
      if (threat && covered(s, i)) v += 1.5;
    }
    if (s.land[i] === 'w') v -= 1.5;
    const t = townAt(s, i);
    if (t && t.owner === u.seat) {
      if (danger.includes(t)) v += 10 + t.level * 3 + (mine.length === 1 ? 20 : 0);
      else v -= 1.5;
    } else for (const d of danger) if (g.distance(i, d.at) === 1 && !unitAt(s, d.at)) v += 4;
    return v;
  };

  const strike = (o: Unit, from: number) => {
    const c = clash(s, u, o, from);
    let v = c.dealt * 2.4 - c.back * 1.2;
    if (c.fells) {
      v += 6 + UNITS[o.kind].cost;
      const t = townAt(s, o.at);
      if (t && t.owner !== u.seat && kind.range === 1) v += Math.max(0, prize(s, t));
    }
    for (const d of danger) if (g.distance(o.at, d.at) <= 2) v += 4;
    const inside = townAt(s, o.at);
    if (inside && inside.owner === u.seat) v += c.fells ? 15 + inside.level * 6 : 6;
    return v;
  };

  const here = ground(u.at);
  let top = here + (hurt > 0 ? 2.5 : 0.8);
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
  const left = s.rounds - s.round;
  const mine = s.towns.filter((t) => t.owner === seat);
  const foes = s.units.filter((o) => o.seat !== seat);
  const have = army(s, seat);
  const free = s.towns.filter((t) => t.owner < 0).length;
  const options: { b: Buy; v: number }[] = [];
  const add = (b: Buy, v: number) => {
    if (!cant(s, seat, b)) options.push({ b, v: v + random.next() * NOISE[strength] });
  };
  const near = (at: number) => {
    let d = 9;
    for (const o of foes) d = Math.min(d, g.distance(o.at, at));
    return d;
  };

  for (const t of mine)
    add({ grow: t.at }, 7 + Math.min(left, 6) * 0.6 - t.level * 1.5 + (near(t.at) > 3 ? 1 : 0));

  const rivals = foes.length / (s.sides.length - 1);
  const want = Math.min(room(s, seat), Math.ceil(1.5 + free / 2 + rivals * 0.8));
  const siege = mine.some((t) => holder(s, t));
  if ((left > 0 || siege) && have < want + (siege ? 1 : 0)) {
    const at = bestOf(
      mine.filter((t) => !unitAt(s, t.at)),
      (t) => -near(t.at),
    )?.at;
    if (at !== undefined) {
      const count = (k: Kind) => s.units.filter((u) => u.seat === seat && u.kind === k).length;
      const v = 7 + (want - have) * 2 + (near(at) <= 3 ? 5 : 0) + (have === 0 ? 12 : 0);
      add({ hire: 'guard', at }, v - count('guard'));
      add({ hire: 'slinger', at }, v + 1 - count('slinger') * 3);
      add({ hire: 'rider', at }, v + 2 - count('rider') * 2);
    }
  }
  const craft = (c: Craft, v: number) => add({ learn: c }, v);
  craft('mills', left * 1.7);
  craft('padding', have * 2 + left * 0.4);
  craft('trails', have * 1.2 + left * 0.6);
  const best = bestOf(options, (o) => o.v);
  return best && best.v > 6 ? best.b : null;
}

export function botMove(
  s: State,
  seat: Seat,
  strength: Strength,
  random: Random,
): ['plan', Plan] | ['end'] {
  const c = copy(s);
  const orders: Order[] = [];
  // Several players at the table means fewer, fuller steps.
  const fold = s.sides.length > 2 ? 3 : 2;
  let full = false;
  for (const { id } of s.units) {
    const u = c.units.find((x) => x.id === id);
    if (!u || u.seat !== seat || u.did > 1) continue;
    // Weaker bots sometimes leave a unit idle for the turn.
    const whim = (Math.imul(u.at * 31 + s.round * 17 + u.hp, 2654435761) >>> 8) % 20;
    if (whim < IDLE[strength]) continue;
    const o = choose(c, u, strength, random);
    if (!o) continue;
    if (full) return ['plan', { orders }];
    const t = o.to === undefined ? undefined : townAt(c, o.to);
    const loud = o.hit !== undefined || (!!t && t.owner !== seat);
    if (loud && orders.length) return ['plan', { orders }];
    orders.push(o);
    order(c, seat, o);
    if (c.over) return ['plan', { orders }];
    full = loud || orders.length >= fold;
  }
  const buys: Buy[] = [];
  const most = strength === 'easy' ? 1 : 8;
  while (buys.length < most) {
    const b = purchase(c, seat, strength, random);
    if (!b) break;
    buys.push(b);
    buy(c, seat, b);
  }
  if (!orders.length && !buys.length) return ['end'];
  return ['plan', { orders, buys, end: true }];
}
