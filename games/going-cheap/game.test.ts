import { describe, expect, it } from 'vitest';
import { play } from 'zolvery/test';
import { game } from './game';
import mini from './mini';
import { allows, chance, GOODS, HIGH, LOTS, possible, profit, wisest } from './sale';

describe('going cheap', () => {
  it('deals fair sales', async () => {
    for (let i = 0; i < 20; i++) {
      const { lots } = (await play(game, { seed: `g${i}` })).state;
      const pool = lots.map((l) => l.limit);
      expect(new Set(pool).size).toBe(LOTS);
      expect(new Set(lots.map((l) => l.good)).size).toBe(LOTS);
      lots.forEach((l, k) => {
        expect(GOODS[l.good]).toBeDefined();
        expect(allows(l.tell, l.limit)).toBe(true);
        expect(l.limit).toBeLessThan(HIGH);
        expect(l.worth).toBeGreaterThan(HIGH);
        const o = possible(l.tell, pool, pool.slice(0, k));
        expect(o).toContain(l.limit);
        if (k < 3) expect(o.length).toBeGreaterThan(1);
      });
    }
  });

  it('weighs risk', () => {
    expect(chance([8, 4], 5)).toBe(0.5);
    expect(wisest([5], 12)).toBe(6);
    expect(wisest([8, 2], 11)).toBe(3);
    expect(profit({ worth: 12, limit: 5 }, 6)).toBe(6);
    expect(profit({ worth: 12, limit: 5 }, 5)).toBe(0);
  });

  it('hides limits until a lot is sold', async () => {
    const m = await play(game);
    expect((await m.view(0)).lot).not.toHaveProperty('limit');
    expect(await m.refused(['buy', 11])).toMatch(/price/);
    expect(await m.refused(['buy', 4.5])).toMatch(/price/);
    expect(await m.refused(['next'])).toMatch(/first/);
    await m.move(['buy', 10]);
    expect((await m.view(0)).done[0].limit).toBe(m.state.lots[0].limit);
    expect(await m.refused(['buy', 10])).toMatch(/sold/);
  });

  it('ranks daily profit', async () => {
    const m = await play(game, { daily: true });
    let want = 0;
    for (let i = 0; i < LOTS; i++) {
      const l = m.state.lots[i];
      want += l.worth - l.limit - 1;
      await m.move(['buy', l.limit + 1]);
      if (i < LOTS - 1) await m.move(['next']);
    }
    expect(m.result?.label).toBe(`Made ${want} profit ●●●●●●`);
    expect(await m.entries()).toMatchObject([{ board: 'today', value: want }]);
  });

  it('puts each price on its own key on a watch', async () => {
    for (let i = 0; i < 5; i++) {
      const m = await play(game, { seed: `w${i}` });
      const shown = await m.mini(mini, { room: 'watch' });
      const pad = shown.parts.find((p) => p.kind === 'keys');
      if (pad?.kind !== 'keys') throw new Error('No keys');
      expect(shown.taps.length).toBeGreaterThan(0);
      for (const t of shown.taps) expect(pad.keys[t.path[0] % 1000].key).toBe(String(t.move?.[1]));
    }
  });
});
