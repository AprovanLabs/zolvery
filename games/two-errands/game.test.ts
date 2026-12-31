import { describe, expect, it } from 'vitest';
import type { Random, Strength } from 'zolvery';
import { chance } from 'zolvery/runtime';
import { play } from 'zolvery/test';
import { choose } from './bot';
import { game } from './game';
import {
  act,
  type Errand,
  errandsLeft,
  fillable,
  isFree,
  legal,
  ORDERS,
  outcome,
  over,
  ROUNDS,
  type State,
  scores,
  start,
  TIP,
  total,
  turnOf,
  worth,
  yieldOf,
} from './rules';
import summary from './summary';

const rng = () => chance('ab'.repeat(32));
const order = (a: number, b: number, c: number) =>
  ORDERS.findIndex((o) => o.cost.join() === [a, b, c].join());

/** A table with known orders. */
function table(seats = 2): State {
  const s = start(seats, rng());
  s.orders = [order(2, 0, 0), order(0, 2, 0), order(2, 2, 0), order(0, 0, 3)].map((id) => ({
    id,
    tip: 0,
  }));
  s.next = order(1, 1, 1);
  return s;
}
const keep = (s: State, stall: number) => act(s, { stall, order: -1 }, rng());

describe('two errands', () => {
  it('opens six stalls and four different orders', async () => {
    const m = await play(game, { seats: 3 });
    expect(m.state.stalls).toHaveLength(6);
    expect(new Set([...m.state.orders.map((o) => o.id), m.state.next]).size).toBe(5);
    expect(m.turn).toEqual([0]);
    expect(await m.summary(summary)).toEqual({
      scores: [0, 0, 0],
      unit: 'points',
      note: `Round 1 of ${ROUNDS}`,
    });
  });

  it('leaves a third of the places empty at every table size', () => {
    for (const seats of [2, 3, 4]) {
      const room = start(seats, rng()).stalls.reduce((n, st) => n + st.room, 0);
      expect(room).toBe(seats * 3);
    }
  });

  it('collects goods and fills an order in one errand', () => {
    const s = table();
    expect(fillable(s, 0)).toEqual([0]);
    act(s, { stall: 0, order: 0 }, rng());
    expect(s.players[0]).toEqual({ bag: [0, 0, 0], points: 3, filled: 1 });
    expect(s.orders[0]).toEqual({ id: order(1, 1, 1), tip: 0 });
    expect(s.orders.map((o) => o.id)).not.toContain(s.next);
    expect(turnOf(s)).toBe(1);
    expect(isFree(s.stalls[0])).toBe(false);
  });

  it('refuses bad errands', async () => {
    const m = await play(game);
    for (const bad of [null, 3, {}, { stall: 6, order: -1 }])
      expect(await m.refused(['run', bad])).toMatch(/Choose a stall/);
    expect(await m.refused(['run', { stall: 0, order: 4 }])).toMatch(/Choose an order/);
    await m.move(['run', { stall: 0, order: -1 }]);
    expect(await m.refused(['run', { stall: 0, order: -1 }])).toMatch(/full/);
    expect(() => act(table(), { stall: 0, order: 2 }, rng())).toThrow(/goods/);
  });

  it('rewards quiet stalls and waiting orders, and sends the trailer first', () => {
    const s = table();
    act(s, { stall: 0, order: 0 }, rng());
    keep(s, 1);
    keep(s, 2);
    keep(s, 3);
    expect(s.round).toBe(1);
    expect(s.line).toEqual([1, 0]);
    expect(s.stalls.map((st) => st.extra)).toEqual([false, false, false, false, true, true]);
    expect(yieldOf(s.stalls[4])).toEqual([0, 2, 1]);
    expect(s.orders[1].tip).toBe(1);
    expect(worth(s.orders[1])).toBe(4);
    expect(errandsLeft(s, 0)).toBe(10);
    s.orders[1].tip = TIP;
    for (const i of [4, 0, 1, 2]) keep(s, i);
    expect(s.players[1].bag).toEqual([1, 7, 1]);
    expect(s.orders[1].tip).toBe(TIP);
  });

  it('gives the extra good only to the first runner at a shared stall', () => {
    const s = table(4);
    s.stalls[0].extra = true;
    keep(s, 0);
    keep(s, 0);
    expect(s.players[0].bag[0]).toBe(3);
    expect(s.players[1].bag[0]).toBe(2);
    expect(isFree(s.stalls[0])).toBe(false);
  });

  it('breaks ties by goods left, then orders filled', () => {
    const end = (a: number[], b: number[]) => {
      const s = table();
      s.round = ROUNDS;
      s.players = [a, b].map(([points, left, filled]) => ({ points, bag: [left, 0, 0], filled }));
      return outcome(s)!.winners;
    };
    expect(end([20, 0, 4], [18, 5, 5])).toEqual([0]);
    expect(end([20, 1, 4], [20, 2, 3])).toEqual([1]);
    expect(end([20, 1, 4], [20, 1, 3])).toEqual([0]);
    expect(end([20, 1, 4], [20, 1, 4])).toEqual([0, 1]);
  });
});

type Player = (s: State, r: Random) => Errand;
const bot =
  (level: Strength): Player =>
  (s, r) =>
    choose(s, level, r);

function share(a: Player, b: Player, games: number) {
  const r = chance('cd'.repeat(32));
  let won = 0;
  for (let g = 0; g < games; g++) {
    const s = start(2, r);
    const me = g % 2;
    while (!over(s)) act(s, (turnOf(s) === me ? a : b)(s, r), r);
    const w = outcome(s)!.winners;
    if (w.includes(me)) won += 1 / w.length;
  }
  return won / games;
}

describe('two errands bot', () => {
  it('finishes at every table size', async () => {
    const levels: Strength[] = ['hard', 'medium', 'easy'];
    for (const seats of [2, 3, 4]) {
      const m = await play(game, { seats });
      await m.autoplay(levels[seats - 2]);
      expect(over(m.state)).toBe(true);
      expect(await m.summary(summary)).toEqual({ scores: scores(m.state), unit: 'points' });
    }
  });

  it('cashes in on the last errand', () => {
    const s = table();
    s.round = ROUNDS - 1;
    s.step = 3;
    s.players[1].bag = [0, 2, 0];
    for (const level of ['medium', 'hard'] as const)
      expect(choose(s, level, rng())).toEqual({ stall: 0, order: 2 });
  });

  it('beats careless and greedy play', () => {
    const careless: Player = (s, r) => r.pick(legal(s));
    const greedy: Player = (s, r) => {
      const v = (e: Errand) =>
        (e.order >= 0 ? 10 + worth(s.orders[e.order]) : 0) +
        total(yieldOf(s.stalls[e.stall])) +
        r.next();
      return legal(s)
        .map((e) => ({ e, v: v(e) }))
        .sort((x, y) => y.v - x.v)[0].e;
    };
    expect(share(bot('easy'), careless, 30)).toBeGreaterThan(0.7);
    expect(share(bot('medium'), greedy, 20)).toBeGreaterThan(0.7);
  });
});
