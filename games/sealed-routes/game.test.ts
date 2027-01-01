import { describe, expect, it } from 'vitest';
import { chance } from 'zolvery/runtime';
import { play } from 'zolvery/test';
import { game } from './game';
import { type Atlas, crosses, LONGEST, levelAt, plainMap, type Road } from './map';
import { ahead, candidates, netOf, seatAt, TURNS, tally, travel, turnsLeft } from './rules';
import summary from './summary';

/** A line of five towns, with a long way round from the first to the last. */
const LINE: Road[] = [
  [0, 1, 1],
  [1, 2, 1],
  [2, 3, 1],
  [3, 4, 1],
  [0, 4, 2],
];

async function line(seats = 2) {
  const m = await play(game, { seats, seed: 'line' });
  Object.assign(m.state, {
    towns: [0, 1, 2, 3, 4].map((i) => [i * 100, 0]),
    roads: LINE,
    owner: LINE.map(() => 0),
    routes: m.state.routes.map(() => [[0, 3, 6]]),
    spare: m.state.spare.map(() => [1, 4, 10]),
  });
  return m;
}

function sound(m: Atlas) {
  const over = m.roads.filter(([a, b]) => crosses(m.divide, a, b));
  expect(over.map((r) => r[2])).toEqual([2, 2]);
  expect(new Set(over.flatMap((r) => [r[0], r[1]])).size).toBe(4);
  m.towns.forEach(([x, y], i) => {
    expect(y > levelAt(m.divide.line, x)).toBe(m.divide.side[i] === 1);
    expect(netOf(m).around(i).length).toBeGreaterThanOrEqual(2);
  });
  expect(new Set(m.names).size).toBe(m.towns.length);
  for (const name of m.names) expect(name.length).toBeLessThanOrEqual(LONGEST);
}

describe('sealed routes', () => {
  it('splits every map with a river or ridge that two long roads cross', async () => {
    const kinds = new Set<string>();
    for (const seats of [2, 3, 4]) {
      for (let k = 0; k < 8; k++) {
        const m = await play(game, { seats, seed: `map${k}` });
        sound(m.state);
        kinds.add(m.state.divide.kind);
        for (const hand of m.state.routes)
          expect(hand.filter(([a, b]) => crosses(m.state.divide, a, b)).length).toBeGreaterThan(1);
        const v = await m.view(null);
        expect(v.names).toEqual(m.state.names);
        expect(v.divide).toEqual(m.state.divide);
      }
      const plain = plainMap(seats, chance('ab'.repeat(32)));
      sound(plain);
      expect(candidates(plain).length).toBeGreaterThanOrEqual(seats * 4);
    }
    expect(kinds.size).toBe(2);
  });

  it('deals every table a joined map and distinct routes', async () => {
    for (const seats of [2, 3, 4])
      for (const seed of ['a', 'b', 'c']) {
        const { state } = await play(game, { seats, seed });
        expect(state.towns).toHaveLength(seats === 2 ? 18 : 24);
        expect(netOf(state).groups(() => true)).toHaveLength(1);
        const all = [...state.routes.flat(), ...state.spare];
        expect(new Set(all.map((r) => `${r[0]}-${r[1]}`)).size).toBe(seats * 4);
        for (const hand of state.routes) {
          expect(hand).toHaveLength(3);
          expect(new Set(hand.flatMap((r) => [r[0], r[1]])).size).toBe(6);
        }
        for (const r of state.spare) expect(r[2]).toBe(10);
      }
  });

  it('keeps routes sealed until the end', async () => {
    const m = await play(game, { seats: 3 });
    const v = await m.view(1);
    expect(v.routes).toEqual([null, m.state.routes[1], null]);
    expect(v.spare).toEqual(m.state.spare[1]);
    const outside = await m.view(null);
    expect(outside.routes).toEqual([null, null, null]);
    expect(outside.spare).toBeNull();
    expect((await m.summary(summary))?.note).toBe('Turn 1 of 6');
    await m.autoplay('easy');
    expect(m.result).toBeTruthy();
    expect((await m.view(null)).routes).toEqual(m.state.routes);
    expect((await m.summary(summary))?.unit).toBe('points');
  });

  it('claims one long road or two short ones', async () => {
    const m = await line();
    expect(await m.refused(['claim', null])).toMatch(/Pick a road/);
    expect(await m.refused(['claim', { roads: [] }])).toMatch(/Pick a road/);
    expect(await m.refused(['claim', { roads: [9] }])).toMatch(/on the map/);
    expect(await m.refused(['claim', { roads: [0, 0] }])).toMatch(/taken/);
    expect(await m.refused(['claim', { roads: [0, 4] }])).toMatch(/one long road/);
    await m.move(['claim', { roads: [0, 1] }]);
    expect(m.state.owner).toEqual([1, 1, 0, 0, 0]);
    expect(m.turn).toEqual([1]);
    expect(await m.refused(['claim', { roads: [1] }])).toMatch(/taken/);
    await m.move(['claim', { roads: [4] }]);
    expect(m.state.last).toEqual({ seat: 1, roads: [4], spare: false });
  });

  it('spends a whole turn on the spare route, once', async () => {
    const m = await line();
    expect(await m.refused(['claim', { roads: [0], spare: true }])).toMatch(/whole turn/);
    await m.move(['claim', { roads: [], spare: true }]);
    expect(m.state.routes[0]).toHaveLength(2);
    expect((await m.view(0)).spare).toBeNull();
    expect((await m.view(1)).took).toEqual([true, false]);
    await m.move(['claim', { roads: [0] }]);
    expect(await m.refused(['claim', { roads: [], spare: true }])).toMatch(/already/);
  });

  it('charges a toll for up to two rival roads', async () => {
    const { state } = await line();
    state.owner = [1, 1, 1, 0, 0];
    expect(travel(state, 0, [0, 3, 6]).points).toBe(6);
    state.owner = [1, 2, 2, 0, 0];
    expect(travel(state, 0, [0, 3, 6])).toMatchObject({ done: true, points: 4, tolls: [1, 1] });
    expect(tally(state, state.routes)).toEqual({ scores: [5, 7], earned: [1, 2], done: [1, 1] });
    state.owner = [2, 2, 2, 0, 0];
    expect(travel(state, 0, [0, 3, 6])).toMatchObject({ done: false, points: -6 });
    expect(ahead(state, 0, [0, 3, 6])).toMatchObject({ need: 3, tolls: 0 });
    state.owner = [1, 2, 0, 2, 2];
    expect(ahead(state, 0, [0, 3, 6])).toMatchObject({ need: 1, tolls: 1, roads: [0, 1, 2] });
  });

  it('turns the order back each round with three or more players', async () => {
    expect([0, 1, 2, 3].map((k) => seatAt(k, 2))).toEqual([0, 1, 0, 1]);
    expect([0, 1, 2, 3, 4, 5, 6].map((k) => seatAt(k, 3))).toEqual([0, 1, 2, 2, 1, 0, 0]);
    const { state } = await play(game, { seats: 4 });
    state.played = 5;
    expect([0, 1, 2, 3].map((s) => turnsLeft(state, s))).toEqual([5, 5, 5, 4]);
  });

  it('ends after six turns each and breaks ties by routes joined', async () => {
    const m = await line();
    m.state.played = TURNS * 2 - 1;
    m.state.turn = 1;
    m.state.owner = [1, 1, 0, 0, 0];
    m.state.routes = [[[0, 3, 6]], [[0, 4, 6]]];
    await m.move(['claim', { roads: [2] }]);
    // Seat 0 earns 5 and seat 1 loses 6 but collects 1.
    expect(m.result).toEqual({ winners: [0], label: 'Won with 5 points' });

    const t = await line();
    t.state.played = TURNS * 2 - 1;
    t.state.turn = 1;
    t.state.owner = [1, 2, 0, 0, 0];
    t.state.routes = [
      [
        [0, 1, 5],
        [0, 1, 5],
        [0, 4, 4],
      ],
      [[1, 2, 6]],
    ];
    await t.move(['claim', { roads: [3] }]);
    expect(t.result).toEqual({ winners: [0], label: 'Won the tie at 6 points with more routes' });
  });

  it('has bots that build their routes', async () => {
    for (const level of ['medium', 'hard'] as const) {
      const m = await play(game, { seats: 2, seed: 'bot' });
      while (!m.result) {
        if (m.turn[0] === 1) await m.move((await m.bot(1, level))!);
        else await m.move(['claim', { roads: [m.state.owner.lastIndexOf(0)] }]);
      }
      expect(m.result?.winners).toEqual([1]);
      expect(tally(m.state, m.state.routes).done[1]).toBeGreaterThanOrEqual(2);
    }
  });
});
