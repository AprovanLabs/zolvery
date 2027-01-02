import { describe, expect, it } from 'vitest';
import { play } from 'zolvery/test';
import { game } from './game';
import { army, cost, held, income, MARCHES, ROUNDS, type State } from './rules';
import summary from './summary';

/** A line of six territories in two regions, with a harbor at each end. */
async function line(seats = 2) {
  const m = await play(game, { seats, seed: 'line' });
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
  return m;
}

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
