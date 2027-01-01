import { countOf, forTable, type Random, type Result, refuse, type Seat, seatOrder } from 'zolvery';

export const ROUNDS = 6;
export const RUNNERS = 2;
export const OPEN = 4;
/** The most a waiting order's tip grows. */
export const TIP = 3;
export const GOODS = ['fruit', 'fish', 'mushroom'] as const;

/** How many of each good. */
export type Goods = number[];

export interface Stall {
  gives: Goods;
  /** Runners standing here this round. */
  at: Seat[];
  /** Room for this many runners each round. */
  room: number;
  /** One extra good left over from a quiet round. */
  extra: boolean;
}

export interface Order {
  /** Index into ORDERS. */
  id: number;
  tip: number;
}

export interface Runner {
  bag: Goods;
  points: number;
  filled: number;
}

export interface Errand {
  stall: number;
  /** The open order to fill, or -1 to keep the goods. */
  order: number;
}

export interface News {
  by: Seat;
  stall: number;
  got: Goods;
  /** The order filled, if any. */
  order: Order | null;
  slot: number;
}

export interface State {
  /** Rounds finished. */
  round: number;
  /** Seats in this round's order. */
  line: Seat[];
  /** Errands run this round. */
  step: number;
  stalls: Stall[];
  orders: Order[];
  /** The order that replaces the next one filled. */
  next: number;
  players: Runner[];
  last: News | null;
}

const SHAPES: [Goods, number][] = [
  [[2, 0, 0], 3],
  [[1, 1, 0], 3],
  [[2, 1, 0], 5],
  [[1, 2, 0], 5],
  [[3, 0, 0], 5],
  [[1, 1, 1], 5],
  [[2, 2, 0], 8],
  [[3, 1, 0], 8],
  [[2, 1, 1], 8],
  [[3, 2, 0], 11],
  [[2, 2, 1], 11],
];

export const ORDERS: { cost: Goods; points: number; size: number }[] = SHAPES.flatMap(
  ([c, points]) =>
    (c[0] === c[1] && c[1] === c[2] ? [0] : [0, 1, 2]).map((k) => ({
      cost: [0, 1, 2].map((i) => c[(i + k) % 3]),
      points,
      size: c[0] + c[1] + c[2],
    })),
);

const MARKET: Goods[] = [
  [2, 0, 0],
  [0, 2, 0],
  [0, 0, 2],
  [1, 1, 0],
  [0, 1, 1],
  [1, 0, 1],
];
/** Room at each stall, so that a third of the places stay empty every round. */
const ROOM: Record<number, number[]> = {
  2: [1, 1, 1, 1, 1, 1],
  3: [1, 1, 1, 2, 2, 2],
  4: [2, 2, 2, 2, 2, 2],
};

export const total = (g: Goods) => g[0] + g[1] + g[2];
export const affords = (bag: Goods, cost: Goods) =>
  bag[0] >= cost[0] && bag[1] >= cost[1] && bag[2] >= cost[2];
export const worth = (o: Order) => ORDERS[o.id].points + o.tip;

/** The good a quiet stall adds. Each good is the extra at two stalls. */
export const extraOf = ({ gives: g }: Stall) =>
  g[2] === 2 || (g[0] && g[2]) ? 2 : g[1] === 2 || (g[1] && g[2]) ? 1 : 0;

/** What a visit to this stall brings. */
export function yieldOf(st: Stall): Goods {
  const g = st.gives.slice();
  if (st.extra) g[extraOf(st)]++;
  return g;
}

export const over = (s: State) => s.round >= ROUNDS;
export const turnOf = (s: State) => s.line[s.step % s.line.length];
export const isFree = (st: Stall) => st.at.length < st.room;

/** Errands a seat still has in the whole match. */
export function errandsLeft(s: State, seat: Seat) {
  if (over(s)) return 0;
  const n = s.line.length;
  const i = s.line.indexOf(seat);
  let left = (ROUNDS - s.round - 1) * RUNNERS;
  for (let r = 0; r < RUNNERS; r++) if (r * n + i >= s.step) left++;
  return left;
}

function draw(random: Random, taken: number[]) {
  for (let i = 0; i < 20; i++) {
    const id = random.int(0, ORDERS.length - 1);
    if (!taken.includes(id)) return id;
  }
  return ORDERS.findIndex((_, id) => !taken.includes(id));
}

export function start(seats: number, random: Random): State {
  const ids: number[] = [];
  for (let i = 0; i <= OPEN; i++) ids.push(draw(random, ids));
  return {
    round: 0,
    line: seatOrder(seats),
    step: 0,
    stalls: MARKET.map((g, i) => ({
      gives: g.slice(),
      at: [],
      room: forTable(ROOM, seats)[i],
      extra: false,
    })),
    orders: ids.slice(0, OPEN).map((id) => ({ id, tip: 0 })),
    next: ids[OPEN],
    players: seatOrder(seats).map(() => ({ bag: [0, 0, 0], points: 0, filled: 0 })),
    last: null,
  };
}

/** Orders the seat to move could fill after visiting `stall`. */
export function fillable(s: State, stall: number) {
  const bag = s.players[turnOf(s)].bag;
  const g = yieldOf(s.stalls[stall]);
  const have = [bag[0] + g[0], bag[1] + g[1], bag[2] + g[2]];
  const out: number[] = [];
  for (let i = 0; i < s.orders.length; i++)
    if (s.orders[i].id >= 0 && affords(have, ORDERS[s.orders[i].id].cost)) out.push(i);
  return out;
}

export function legal(s: State): Errand[] {
  const out: Errand[] = [];
  if (over(s)) return out;
  for (let i = 0; i < s.stalls.length; i++) {
    if (!isFree(s.stalls[i])) continue;
    for (const order of fillable(s, i)) out.push({ stall: i, order });
    out.push({ stall: i, order: -1 });
  }
  return out;
}

/** Runs an errand in place. `refill` supplies the order after next. */
export function apply(s: State, e: Errand, refill: () => number): News {
  const by = turnOf(s);
  const st = s.stalls[e.stall];
  const p = s.players[by];
  const got = yieldOf(st);
  st.at.push(by);
  st.extra = false;
  for (let k = 0; k < 3; k++) p.bag[k] += got[k];
  let order: Order | null = null;
  if (e.order >= 0) {
    order = s.orders[e.order];
    const cost = ORDERS[order.id].cost;
    for (let k = 0; k < 3; k++) p.bag[k] -= cost[k];
    p.points += worth(order);
    p.filled++;
    s.orders[e.order] = { id: s.next, tip: 0 };
    s.next = refill();
  }
  s.step++;
  if (s.step === s.line.length * RUNNERS) {
    s.round++;
    if (!over(s)) {
      s.step = 0;
      for (const x of s.stalls) {
        x.extra = x.at.length === 0;
        x.at = [];
      }
      for (const o of s.orders) if (o.tip < TIP) o.tip++;
      // Whoever is furthest behind goes first. Ties keep their order.
      s.line = s.line.slice().sort((a, b) => s.players[a].points - s.players[b].points);
    }
  }
  return { by, stall: e.stall, got, order, slot: e.order };
}

const index = (v: unknown, lo: number, n: number): v is number =>
  Number.isInteger(v) && (v as number) >= lo && (v as number) < n;

export function act(s: State, e: Errand, random: Random) {
  if (over(s)) refuse('The market is closed');
  if (!e || typeof e !== 'object' || !index(e.stall, 0, s.stalls.length)) refuse('Choose a stall');
  if (!index(e.order, -1, s.orders.length)) refuse('Choose an order');
  if (!isFree(s.stalls[e.stall])) refuse('That stall is full this round');
  if (e.order >= 0 && !fillable(s, e.stall).includes(e.order))
    refuse("You don't have the goods for that order");
  s.last = apply(s, e, () =>
    draw(
      random,
      s.orders.map((o) => o.id),
    ),
  );
}

export const scores = (s: State) => s.players.map((p) => p.points);

export function outcome(s: State): Result | null {
  if (!over(s)) return null;
  const most = (among: Seat[], by: (p: Runner) => number) => {
    const m = Math.max(...among.map((i) => by(s.players[i])));
    return among.filter((i) => by(s.players[i]) === m);
  };
  const top = most(seatOrder(s.players.length), (p) => p.points);
  const pts = s.players[top[0]].points;
  if (top.length === 1) return { winners: top, label: countOf(pts) };
  const full = most(top, (p) => total(p.bag));
  if (full.length === 1)
    return { winners: full, label: `Tied on ${pts}, won with more goods left` };
  const busy = most(full, (p) => p.filled);
  return {
    winners: busy,
    label:
      busy.length === 1 ? `Tied on ${pts}, won with more orders filled` : `Tied on ${countOf(pts)}`,
  };
}
