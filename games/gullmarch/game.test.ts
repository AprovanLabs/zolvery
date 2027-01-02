import { describe, expect, it } from 'vitest';
import { play } from 'zolvery/test';
import { game } from './game';
import {
  army,
  chase,
  cost,
  held,
  income,
  type Leg,
  MARCHES,
  ROUNDS,
  type State,
  verdict,
  wins,
} from './rules';
import summary from './summary';

/** A line of six territories in two regions, with a harbor at each end. */
async function line(seats = 2, both = false) {
  const m = await play(game, { seats, seed: 'line', settings: { both } });
  const s = m.state;
  s.map = {
    shape: 'mainland',
    width: 600,
    height: 100,
    corners: [],
    territories: [0, 1, 2, 3, 4, 5].map((i) => ({
      name: `T${i}`,
      at: [i * 100 + 50, 50],
      region: i < 3 ? 0 : 1,
      terrain: i === 2 ? 'mountain' : 'plain',
      coast: true,
      pass: i === 3,
      harbor: i === 0 || i === 5,
      outline: [],
    })),
    borders: [0, 1, 2, 3, 4].map((i) => ({ a: i, b: i + 1, kind: i === 3 ? 'river' : 'open' })),
    regions: [
      { name: 'West', territories: [0, 1, 2] },
      { name: 'East', territories: [3, 4, 5] },
    ],
  };
  s.owner = [0, -1, -1, -1, seats > 2 ? 2 : -1, 1];
  s.troops = [2, 1, 1, 1, 1, 2];
  s.fresh = 4;
  s.goal = 5;
  if (s.pair) s.pair.open = { owner: s.owner.slice(), troops: s.troops.slice() };
  return m;
}

const leg = (winner: number, round: number, lands: number[], troops = [10, 10]): Leg => ({
  winner,
  round: Math.min(round, ROUNDS),
  early: round <= ROUNDS,
  lands,
  troops,
});

describe('gullmarch', () => {
  it('gives every player three territories on a new map', async () => {
    for (const seats of [2, 4, 6]) {
      const m = await play(game, { seats, seed: 'deal' });
      for (let i = 0; i < seats; i++) expect(held(m.state, i)).toBe(3);
      expect(m.state.fresh).toBe(income(m.state, 0));
      expect((await m.summary(summary))?.note).toBe(`Round 1 of ${ROUNDS}`);
    }
    const isles = await play(game, { settings: { land: 'islands' } });
    expect(isles.state.map.shape).toBe('islands');
  });

  it('gives two players matching halves of the map', async () => {
    const { state: s } = await play(game, { seats: 2, seed: 'twins' });
    const twins = s.map.twins!;
    s.owner.forEach((o, i) => {
      expect(s.owner[twins[i]]).toBe(o < 0 ? -1 : 1 - o);
      if (o === 0) expect(s.troops[twins[i]] - s.troops[i]).toBeGreaterThanOrEqual(0);
    });
    expect(income(s, 0)).toBe(income(s, 1));
    expect(army(s, 1) - army(s, 0)).toBe(2);
    expect((await play(game, { seats: 3, seed: 'twins' })).state.map.twins).toBeUndefined();
  });

  it('makes an uneven map when symmetry is off', async () => {
    const { state: s } = await play(game, {
      seats: 2,
      seed: 'twins',
      settings: { symmetric: false },
    });
    expect(s.map.twins).toBeUndefined();
    expect([held(s, 0), held(s, 1)]).toEqual([3, 3]);
    expect(army(s, 1) - army(s, 0)).toBe(2);
    expect(s.pair).toBeUndefined();
  });

  it('plays the same map again with sides and turn order swapped', async () => {
    const m = await play(game, {
      seats: 2,
      seed: 'pair',
      settings: { both: true, symmetric: false },
    });
    const { map, owner, troops } = JSON.parse(JSON.stringify(m.state)) as State;
    expect((await m.summary(summary))?.note).toBe(`Game 1 of 2, round 1 of ${ROUNDS}`);
    for (let k = 0; k < ROUNDS * 2; k++)
      await m.move(['order', { place: m.state.owner.indexOf(m.state.turn), end: true }]);
    expect(m.result).toBeFalsy();
    expect(m.state.map).toEqual(map);
    expect(m.state.owner).toEqual(owner.map((o) => (o < 0 ? -1 : 1 - o)));
    expect(m.state.troops).toEqual(troops);
    expect(m.turn).toEqual([1]);
    expect(m.state).toMatchObject({ round: 0, last: null, over: false, fresh: income(m.state, 1) });
    expect(wins(m.state)).toEqual([0, 1]);
    expect((await m.summary(summary))?.note).toBe(`Game 2 of 2, round 1 of ${ROUNDS}`);
    await m.move(['order', { place: m.state.owner.indexOf(1), end: true }]);
    expect(m.turn).toEqual([0]);
    expect(m.state.round).toBe(0);
    await m.move(['order', { place: m.state.owner.indexOf(0), end: true }]);
    expect(m.state.round).toBe(1);
    for (let k = 2; k < ROUNDS * 2; k++)
      await m.move(['order', { place: m.state.owner.indexOf(m.state.turn), end: true }]);
    // The same side won both games by the same margin.
    expect(m.result).toEqual({ winners: [] });
    expect(wins(m.state)).toEqual([1, 1]);

    const three = await play(game, { seats: 3, settings: { both: true } });
    expect(three.state.pair).toBeUndefined();
  });

  it('gives the match to whoever wins from both sides', async () => {
    const m = await line(2, true);
    m.state.goal = 2;
    await m.move(['order', { place: 0, from: 0, to: 1 }]);
    expect(m.result).toBeFalsy();
    expect(m.state.pair?.first).toMatchObject({ winner: 0, round: 1, early: true });
    expect(m.state.pair?.ended?.owner).toEqual([0, 0, -1, -1, -1, 1]);
    await m.move(['order', { place: 0, end: true }]);
    await m.move(['order', { place: 5, from: 5, to: 4 }]);
    expect(m.result).toEqual({ winners: [0] });
  });

  it('breaks a split by speed, then land, then troops', () => {
    const a = leg(0, 5, [11, 4], [12, 10]);
    expect(verdict(a, leg(1, 4, [5, 11]))).toEqual({
      winners: [1],
      why: 'Split 1–1, decided by the faster win: round 4 against 5',
    });
    expect(verdict(leg(0, 8, [11, 5]), leg(1, 9, [3, 10]))).toEqual({
      winners: [0],
      why: 'Split 1–1, decided by the faster win: round 8 against the full 8',
    });
    expect(verdict(a, leg(1, 5, [3, 11], [10, 30]))).toEqual({
      winners: [1],
      why: 'Split 1–1, decided by a margin of 1 territory',
    });
    expect(verdict(a, leg(1, 5, [4, 11], [10, 15]))).toEqual({
      winners: [1],
      why: 'Split 1–1, decided by a margin of 3 troops',
    });
    expect(verdict(leg(-1, 9, [8, 8]), a)).toEqual({
      winners: [0],
      why: 'Won 1–0 after a tied game',
    });
    expect(verdict(leg(-1, 9, [8, 8]), leg(-1, 9, [8, 8])).winners).toEqual([]);
    expect(verdict(a, leg(0, 6, [11, 5])).why).toBe('Won from both sides, 2–0');
    expect(chase(a)).toEqual({ seat: 1, before: 5, by: 7 });
    expect(chase(leg(-1, 9, [8, 8]))).toBeNull();
  });

  it('has bots that finish both games', async () => {
    const m = await play(game, { seats: 2, seed: 'pair', settings: { both: true } });
    await m.autoplay('medium');
    expect(m.state.pair?.first).toBeTruthy();
    expect(m.result).toBeTruthy();
  });

  it('refuses bad orders', async () => {
    const m = await line();
    expect(await m.refused(['order', null])).toMatch(/Choose/);
    expect(await m.refused(['order', { end: true }])).toMatch(/new troops/);
    expect(await m.refused(['order', { place: 5 }])).toMatch(/new troops/);
    expect(await m.refused(['order', { place: 0, from: 0, to: 2 }])).toMatch(/not next/);
    expect(await m.refused(['order', { place: 0, from: 0, to: 99 }])).toMatch(/March from/);
    await m.move(['order', { place: 0, from: 0, to: 1 }]);
    expect(await m.refused(['order', { place: 0, end: true }])).toMatch(/already placed/);
    expect(await m.refused(['order', { from: 0, to: 1 }])).toMatch(/stay behind/);
  });

  it('charges for defenders, mountains, rivers, and the sea', async () => {
    const m = await line();
    const s: State = m.state;
    expect(cost(s, 0, 1)).toBe(1);
    expect(cost(s, 0, 2)).toBe(2);
    s.owner[3] = 0;
    expect(cost(s, 3, 4)).toBe(2);
    s.owner[3] = -1;
    // Harbor to harbor.
    expect(cost(s, 0, 5)).toBe(3);
    await m.move(['order', { place: 0, from: 0, to: 1 }]);
    expect(m.state.troops.slice(0, 2)).toEqual([1, 4]);
    expect(m.state.left).toBe(MARCHES - 1);
    await m.move(['order', { from: 1, to: 2 }]);
    expect(m.state.troops[2]).toBe(1);
    // No march is left to make, so the turn passes.
    expect(m.turn).toEqual([1]);
  });

  it('raises more troops for regions and passes', async () => {
    const { state: s } = await line();
    expect(income(s, 0)).toBe(3);
    s.owner = [0, 0, 0, -1, -1, 1];
    expect(income(s, 0)).toBe(6);
    s.owner[3] = 0;
    expect(income(s, 0)).toBe(7);
  });

  it('regroups through held land and ends the turn', async () => {
    const m = await line();
    m.state.owner = [0, 0, 0, -1, -1, 1];
    await m.move(['order', { place: 0, from: 0, to: 2, end: true }]);
    expect(m.state.troops[2]).toBe(6);
    expect(m.state.last?.path).toEqual([0, 1, 2]);
    expect(m.turn).toEqual([1]);
  });

  it('ends on reaching the goal and skips players who are out', async () => {
    const m = await line();
    m.state.goal = 2;
    await m.move(['order', { place: 0, from: 0, to: 1 }]);
    expect(m.result).toEqual({ winners: [0], label: 'Took 2 territories' });

    const t = await line(3);
    await t.move(['order', { place: 0, from: 0, to: 5, end: true }]);
    expect(t.turn).toEqual([2]);
  });

  it('breaks a tie after the last round by troops', async () => {
    const m = await line();
    m.state.round = ROUNDS - 1;
    m.state.turn = 1;
    await m.move(['order', { place: 5, end: true }]);
    expect(army(m.state, 1)).toBe(6);
    expect(m.result).toEqual({
      winners: [1],
      label: 'Won the tie at 1 territory with more troops',
    });
  });

  it('has bots that expand and finish', async () => {
    const m = await play(game, { seats: 2, seed: 'bot' });
    while (!m.result) {
      if (m.turn[0] === 1) await m.move((await m.bot(1, 'hard'))!);
      else await m.move(['order', { place: m.state.owner.indexOf(0), end: true }]);
    }
    expect(m.result.winners).toEqual([1]);
    const t = await play(game, { seats: 3, seed: 'easy' });
    await t.autoplay('easy');
    expect(t.result).toBeTruthy();
  });
});
