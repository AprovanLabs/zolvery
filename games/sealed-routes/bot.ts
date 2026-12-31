// The computer player. It plans one shared network for its own routes, guesses
// where the others are headed from the roads they claimed, and on hard tries
// its best few moves against those guesses.
import { type EdgeNet, type Random, type Strength, sample } from 'zolvery';
import {
  type Claim,
  candidates,
  MAX_TOLLS,
  netOf,
  PER_TURN,
  type Route,
  seatAt,
  TOLL,
  totalTurns,
  turnsLeft,
  type View,
  worth,
} from './rules';

interface Board {
  net: EdgeNet;
  len: Int8Array;
  n: number;
  w: Float64Array;
  bias: Float64Array | null;
}

interface Plan {
  /** Free roads to claim, most wanted first. */
  roads: number[];
  /** Expected points from the routes. */
  value: number;
  /** Road length left unplanned. */
  slack: number;
  /** The way chosen for each route the plan completes. */
  ways: Map<Route, number[]>;
}

interface Way {
  roads: number[];
  need: number;
  tolls: number;
}

const PRICE = 2.2;

function weigh(b: Board, owner: Int8Array, seat: number, price: number) {
  const { w, len, bias } = b;
  for (let e = 0; e < w.length; e++) {
    const o = owner[e];
    w[e] = o === 0 ? (bias ? len[e] * bias[e] : len[e]) : o === seat + 1 ? 0 : price;
  }
  return w;
}

function wayFor(b: Board, owner: Int8Array, seat: number, r: Route, price: number): Way | null {
  const way = b.net.path(r[0], r[1], weigh(b, owner, seat, price));
  if (!way) return null;
  let need = 0;
  let tolls = 0;
  for (const e of way.edges) {
    const o = owner[e];
    if (!o) need += b.len[e];
    else if (o !== seat + 1) tolls++;
  }
  if (tolls > MAX_TOLLS) return price < 50 ? wayFor(b, owner, seat, r, 50) : null;
  return { roads: way.edges, need, tolls };
}

/** Plans routes one at a time, each reusing the roads of those before. */
function grow(
  b: Board,
  from: Int8Array,
  seat: number,
  hand: Route[],
  room: number,
  joint: boolean,
): Plan {
  const owner = from.slice();
  const roads: number[] = [];
  const chosen = new Map<Route, number[]>();
  const left = hand.slice();
  let ways: (Way | null)[] = left.map((r) => wayFor(b, owner, seat, r, PRICE));
  let slack = room;
  let value = 0;
  for (const r of hand) value -= r[2];
  // A toll costs a point and hands one to a rival.
  const hurt = TOLL * (b.n === 2 ? 2 : 1.4);
  while (left.length) {
    const tried = ways.slice();
    let pick = -1;
    let top = -Infinity;
    let gain = 0;
    for (let i = 0; i < left.length; i++) {
      let way = tried[i];
      if (way && way.need > slack) {
        way = tried[i] = joint ? wayFor(b, owner, seat, left[i], 0.8) : null;
      }
      if (!way || way.need > slack) continue;
      const g = 2 * left[i][2] - way.tolls * hurt;
      if (g <= 0) continue;
      let shared = 0;
      if (joint && way.need)
        for (let j = 0; j < left.length; j++) {
          const other = tried[j];
          if (j === i || !other) continue;
          for (const e of way.roads) if (!owner[e] && other.roads.includes(e)) shared += b.len[e];
        }
      const score = g / (Math.max(0.3, way.need - shared * 0.5) + 2);
      if (score > top) {
        top = score;
        pick = i;
        gain = g;
      }
    }
    if (pick < 0) break;
    const way = tried[pick]!;
    for (const e of way.roads)
      if (!owner[e]) {
        owner[e] = seat + 1;
        roads.push(e);
      }
    chosen.set(left[pick], way.roads);
    slack -= way.need;
    value += gain;
    left.splice(pick, 1);
    ways.splice(pick, 1);
    if (way.need && slack > 0) ways = left.map((r) => wayFor(b, owner, seat, r, PRICE));
    else if (way.need)
      ways = ways.map((w) => {
        if (!w?.need) return w;
        let need = 0;
        for (const e of w.roads) if (!owner[e]) need += b.len[e];
        return { roads: w.roads, need, tolls: w.tolls };
      });
  }
  return { roads, value, slack, ways: chosen };
}

/** Also tries leaning every route toward roads that several could share. */
function plan(b: Board, from: Int8Array, seat: number, hand: Route[], room: number): Plan {
  const base = grow(b, from, seat, hand, room, true);
  const use = new Float64Array(b.w.length);
  const w = weigh(b, from, seat, PRICE);
  for (const r of hand) {
    const there = b.net.distances(r[0], w);
    const back = b.net.distances(r[1], w);
    const far = there[r[1]];
    for (let e = 0; e < use.length; e++) {
      if (from[e]) continue;
      const [x, y] = b.net.beside(e);
      const extra = Math.min(there[x] + back[y], there[y] + back[x]) + w[e] - far;
      if (extra < 0.01) use[e] += 1;
      else if (extra < 1.01) use[e] += 0.4;
    }
  }
  b.bias = use.map((u) => 1 / (1 + 0.5 * Math.max(0, u - 0.6)));
  const alt = grow(b, from, seat, hand, room, true);
  b.bias = null;
  return alt.value + alt.slack * 0.3 > base.value + base.slack * 0.3 ? alt : base;
}

/** Points each seat would have if play stopped here. */
function settle(b: Board, owner: Int8Array, hands: Route[][], plans: Plan[]): number[] {
  const out = hands.map(() => 0);
  const w = b.w;
  for (let s = 0; s < hands.length; s++) {
    let weighed = false;
    for (const r of hands[s]) {
      let way = plans[s].ways.get(r);
      if (way?.some((e) => !owner[e])) way = undefined;
      if (!way) {
        if (!weighed) {
          for (let e = 0; e < w.length; e++)
            w[e] = !owner[e] ? Infinity : owner[e] === s + 1 ? 0 : 1;
          weighed = true;
        }
        const found = b.net.path(r[0], r[1], w);
        if (!found || found.cost > MAX_TOLLS) {
          out[s] -= r[2];
          continue;
        }
        way = found.edges;
      }
      out[s] += r[2];
      for (const e of way)
        if (owner[e] !== s + 1) {
          out[s] -= TOLL;
          out[owner[e] - 1] += TOLL;
        }
    }
  }
  return out;
}

/** Fills one turn from roads in order of want. */
function fill(b: Board, owner: Int8Array, order: readonly number[], room: number): number[] {
  const out: number[] = [];
  let left = room;
  for (const e of order) {
    if (left <= 0) break;
    if (owner[e] || b.len[e] > left || out.includes(e)) continue;
    out.push(e);
    left -= b.len[e];
  }
  return out;
}

interface Guess {
  route: Route;
  weight: number;
}

/** Routes another seat may hold, weighted by how well its roads fit them. */
function guesses(
  b: Board,
  owner: Int8Array,
  seat: number,
  pool: Route[],
  random: Random,
  count: number,
): Guess[] {
  const touched = new Uint8Array(b.net.size);
  let any = false;
  for (let e = 0; e < owner.length; e++)
    if (owner[e] === seat + 1) {
      const [x, y] = b.net.beside(e);
      touched[x] = touched[y] = 1;
      any = true;
    }
  const near = b.net.cells.filter((i) => touched[i]);
  const starts: number[] = [];
  for (let k = 0; starts.length < count && k < count * 3; k++) {
    const i = any && k % 3 !== 2 ? random.pick(near) : random.int(0, b.net.size - 1);
    if (!starts.includes(i)) starts.push(i);
  }
  const w = weigh(b, owner, seat, 3);
  const out: Guess[] = [];
  // Several guesses share a start, so one search serves them all.
  for (const a of starts) {
    const d = any ? b.net.distances(a, w) : null;
    const off = random.int(0, pool.length - 1);
    let kept = 0;
    for (let k = 0; k < pool.length && kept < 4; k++) {
      const r = pool[(off + k) % pool.length];
      if (r[0] !== a && r[1] !== a) continue;
      const z = r[0] === a ? r[1] : r[0];
      let weight = 1;
      if (d) {
        const saved = Math.max(0, r[2] - d[z]);
        weight = 0.15 + saved * saved * 0.6 + (touched[a] ? 0.5 : 0) + (touched[z] ? 0.8 : 0);
      }
      out.push({ route: [a, z, worth(r[2])], weight });
      kept++;
    }
  }
  return out;
}

function draw(list: Guess[], count: number, random: Random): Route[] {
  const hand: Route[] = [];
  let total = 0;
  for (const g of list) total += g.weight;
  for (let tries = 0; hand.length < count && tries < count * 4 && total > 0; tries++) {
    let x = random.next() * total;
    let g = list[list.length - 1];
    for (const c of list) {
      x -= c.weight;
      if (x <= 0) {
        g = c;
        break;
      }
    }
    const [p, q] = g.route;
    if (!hand.some((h) => h[0] === p || h[1] === p || h[0] === q || h[1] === q)) hand.push(g.route);
  }
  return hand;
}

export function choose(v: View, strength: Strength, random: Random): Claim {
  const me = v.me;
  const n = v.took.length;
  const net = netOf(v);
  const b: Board = {
    net,
    len: Int8Array.from(v.roads, (r) => r[2]),
    n,
    w: new Float64Array(net.edgeCount),
    bias: null,
  };
  const owner = Int8Array.from(v.owner);
  const hand = v.routes[me]!;
  const rooms = v.took.map((_, s) => turnsLeft(v, s) * PER_TURN);
  const free = random.shuffle(net.edges.filter((e) => !owner[e]));

  const easy = strength === 'easy';
  const hard = strength === 'hard';
  const think = (h: Route[], room: number) =>
    hard ? plan(b, owner, me, h, room) : grow(b, owner, me, h, room, !easy);

  const mine = think(hand, rooms[me]);
  if (v.spare) {
    const more = [...hand, v.spare];
    const wider = think(more, rooms[me] - PER_TURN);
    // The more road still to claim, the more can go wrong.
    const bar = easy ? 0 : (n > 2 ? 2.5 : 1.5) + wider.roads.length * 0.35;
    if (wider.value - mine.value > bar) return { roads: [], spare: true };
  }
  const done = (roads: number[]): Claim => ({ roads });

  if (easy) {
    const slip = random.next() < 0.1;
    return done(fill(b, owner, slip ? free : [...mine.roads, ...free], PER_TURN));
  }

  const key = (r: Route) => r[0] * 100 + r[1];
  const taken = new Set(hand.map(key));
  if (v.spare) taken.add(key(v.spare));
  const pool = candidates(v).filter((r) => !taken.has(key(r)));
  const rivals = v.took.map((_, s) => s).filter((s) => s !== me);
  // The turns that follow this one, in order.
  const queue: number[] = [];
  for (let k = v.played + 1; k < totalTurns(v); k++) queue.push(seatAt(k, n));
  const per = Math.max(3, Math.round((hard ? 8 : 6) / rivals.length));
  const known = v.took.map((_, s) =>
    s === me || !pool.length ? [] : guesses(b, owner, s, pool, random, per),
  );
  const worlds = hard ? (n === 2 ? 6 : n === 3 ? 4 : 3) : 2;
  const heat = new Float64Array(net.edgeCount);
  const dealt: { hands: Route[][]; plans: Plan[] }[] = [];
  for (let k = 0; k < worlds; k++) {
    const hands = v.took.map((t, s) => (s === me ? hand : draw(known[s], t ? 4 : 3, random)));
    const plans = hands.map((h, s) => (s === me ? mine : grow(b, owner, s, h, rooms[s], false)));
    for (const s of rivals) for (const e of plans[s].roads) heat[e] += 1 / worlds;
    dealt.push({ hands, plans });
  }

  // Roads of my own plan come first, contested ones before the rest.
  const want = new Float64Array(net.edgeCount);
  mine.roads.forEach((e, i) => {
    want[e] = 1.2 - i * 0.03;
  });
  const block = n === 2 ? 0.8 : 0.6;
  const score = (e: number) => want[e] + heat[e] * block * (b.len[e] === 2 ? 0.8 : 1);
  const ranked = free.slice().sort((x, y) => score(y) - score(x));
  const first = fill(b, owner, ranked, PER_TURN);
  if (!hard || ranked.length < 2) return done(first);

  const moves: number[][] = [first];
  const seen = new Set([first.slice().sort().join()]);
  const add = (m: number[]) => {
    const id = m.slice().sort().join();
    if (m.length && !seen.has(id) && moves.length < (n === 2 ? 5 : 4)) {
      seen.add(id);
      moves.push(m);
    }
  };
  add(fill(b, owner, [...mine.roads, ...ranked], PER_TURN));
  for (const e of ranked.slice(0, 8)) add(fill(b, owner, [e, ...ranked], PER_TURN));

  let next = 0;
  const result = sample({
    moves,
    random,
    nodes: moves.length * worlds,
    world: () => dealt[next++ % dealt.length],
    playout: (world, m) => {
      const o = owner.slice();
      const left = rooms.slice();
      const plans = world.plans.slice();
      const build = (s: number, most: number) => {
        if (left[s] <= 0) return;
        if (plans[s].roads.some((e) => o[e] && o[e] !== s + 1))
          plans[s] = grow(b, o, s, world.hands[s], left[s], false);
        const spend = Math.min(most, left[s]);
        for (const e of fill(b, o, plans[s].roads, spend)) o[e] = s + 1;
        left[s] -= spend;
      };
      left[me] -= PER_TURN;
      for (const e of m) o[e] = me + 1;
      const near = Math.min(queue.length, n * (n === 2 ? 2 : 1));
      for (let k = 0; k < near; k++) build(queue[k], PER_TURN);
      for (const s of queue.slice(near)) build(s, left[s]);
      const pts = settle(b, o, world.hands, plans);
      let top = -Infinity;
      let sum = 0;
      for (const s of rivals) {
        top = Math.max(top, pts[s]);
        sum += pts[s];
      }
      return pts[me] - (top + sum / rivals.length) / 2 + (m === first ? 1 : 0);
    },
  });
  return done(result.move ?? first);
}
