import { describe, expect, it } from 'vitest';
import { isJoined, landmasses } from 'zolvery';
import { chance } from 'zolvery/runtime';
import { play } from 'zolvery/test';
import { game } from './game';
import { CATCH, g, HOMES, left, makeReefs, open, ROCK, remaining, TURNS } from './rules';

async function at(boats: number[], fish: Record<number, number> = {}, more = {}) {
  const m = await play(game);
  const sea = g.fill(0);
  for (const [i, v] of Object.entries(fish)) sea[Number(i)] = v;
  Object.assign(m.state, { sea, boats, ...more });
  return m;
}

describe('tandem sails', () => {
  it('lays out rocks, fish, and two boats', async () => {
    for (const seed of ['a', 'b', 'c', 'd']) {
      const m = await play(game, { seed });
      const { sea, boats } = m.state;
      expect(boats).toEqual(HOMES);
      expect(sea.filter((v) => v === ROCK)).toHaveLength(6);
      expect(sea.filter((v) => v > 0).sort()).toEqual(CATCH);
      expect(open(m.state).length).toBeGreaterThan(3);
    }
    expect((await play(game)).manifest.shared).toBe(true);
  });

  it('mirrors reefs and keeps the harbors open', () => {
    const random = chance('ab'.repeat(32));
    const seen = new Set<string>();
    for (let k = 0; k < 200; k++) {
      const sea = makeReefs(random);
      const rock = (i: number) => sea[i] === ROCK;
      expect(sea.filter((v) => v === ROCK)).toHaveLength(6);
      expect(sea.every((v, i) => v === sea[g.size - 1 - i])).toBe(true);
      expect(isJoined(g, (i) => !rock(i))).toBe(true);
      expect(landmasses(g, rock)[0].length).toBeGreaterThan(1);
      for (const h of HOMES) expect([h, ...g.neighbors(h)].some(rock)).toBe(false);
      seen.add(sea.join());
    }
    expect(seen.size).toBeGreaterThan(50);
  });

  it('moves both boats and gives each what it crosses', async () => {
    const m = await at([30, 6], { 31: 1, 32: 2, 7: 3, 35: 1 });
    await m.move(['sail', 32]);
    expect(m.state.boats).toEqual([32, 8]);
    expect(m.state.scores).toEqual([3, 3]);
    expect(remaining(m.state.sea)).toBe(1);
    expect(m.state.last?.paths).toEqual([
      [30, 31, 32],
      [6, 7, 8],
    ]);
    expect(m.turn).toEqual([1]);
    expect([left(m.state, 0), left(m.state, 1)]).toEqual([5, 6]);
  });

  it('stops the other boat at rocks and edges', async () => {
    const m = await at([30, 6], { 8: ROCK, 7: 2, 9: 1 });
    await m.move(['sail', 34]);
    expect(m.state.boats).toEqual([34, 7]);
    expect(m.state.scores).toEqual([0, 2]);

    const e = await at([24, 7], { 35: 1 });
    await e.move(['sail', 6]);
    expect(e.state.boats).toEqual([6, 1]);
  });

  it('follows the other boat until it stops', async () => {
    const m = await at([30, 32], { 31: 2, 33: 1, 0: 1 });
    expect(open(m.state).map((c) => c.to)).toContain(34);
    expect(await m.refused(['sail', 35])).toMatch(/straight line/);
    await m.move(['sail', 34]);
    expect(m.state.boats).toEqual([34, 35]);
    expect(m.state.scores).toEqual([2, 1]);
  });

  it('refuses bad moves', async () => {
    const m = await at([30, 6], { 32: ROCK, 0: 1 });
    expect(await m.refused(['sail', 30])).toMatch(/straight line/);
    expect(await m.refused(['sail', 25])).toMatch(/straight line/);
    expect(await m.refused(['sail', 33])).toMatch(/straight line/);
    expect(await m.refused(['sail', 36])).toMatch(/Pick/);
    expect(await m.refused(['sail', '31'])).toMatch(/Pick/);
    expect(await m.refused(['sail', 31], 1)).toMatch(/turn/);
  });

  it('ends after twelve moves or when the sea is empty', async () => {
    const m = await at([30, 6], { 31: 2, 0: 1 }, { made: TURNS - 2 });
    await m.move(['sail', 31]);
    expect(m.result).toBeNull();
    await m.move(['sail', 8]);
    expect(m.result).toEqual({ winners: [0] });
    expect(await m.entries()).toMatchObject([{ board: 'wins', seat: 0, value: 1 }]);

    const t = await at([30, 6], { 31: 2, 7: 2 });
    await t.move(['sail', 31]);
    expect(t.result).toEqual({ winners: [] });
  });

  it('finishes at every strength', async () => {
    for (const level of ['easy', 'medium', 'hard'] as const) {
      const m = await play(game, { seats: [level, 'easy'] });
      await m.autoplay(level);
      expect(m.result).not.toBeNull();
    }
  });

  it('avoids feeding the other boat', async () => {
    // On the last move, sailing right catches 2 but hands over 3.
    const n = await at([30, 0], { 5: 1 });
    await n.move(['sail', 31]);
    const sea = g.fill(0);
    sea[15] = 2;
    sea[29] = 3;
    sea[8] = 1;
    Object.assign(n.state, { sea, boats: [28, 14], scores: [0, 0], made: TURNS - 1 });
    expect(await n.bot(1, 'hard')).toEqual(['sail', 8]);
    expect(await n.bot(1, 'medium')).toEqual(['sail', 8]);
  });
});
