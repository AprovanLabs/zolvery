import { describe, expect, it } from 'vitest';
import { play } from 'zolvery/test';
import { game } from './game';
import { best, front, greedy, snatch, TOTAL, tally } from './stall';

const only = (m: Record<number, number>) => Array.from({ length: 16 }, (_, i) => m[i] ?? 0);

describe('mango mischief', () => {
  it('reaches the front of each column', () => {
    expect(front(only({ 0: 3, 8: 4, 13: 5 }))).toEqual([8, 13, -1, -1]);
  });

  it('lets the monkey take the best neighbor', () => {
    const s = only({ 13: 5, 12: 7, 9: 9, 14: 2, 8: 16 });
    expect(snatch(s, 13)).toBe(9);
    const t = tally(s, [13, 12]);
    expect(t.theirs).toEqual([9, 8]);
    expect([t.score, t.lost]).toEqual([12, 25]);
    expect(tally(only({ 0: 4, 15: 6 }), [0, 15])).toMatchObject({ score: 10, lost: 0 });
  });

  it('finds the best order', () => {
    // Taking 8 first is worth 10. Taking 7 first is worth only 7.
    const s = only({ 12: 8, 13: 7, 14: 2 });
    expect(best(s)).toEqual({ score: 10, picks: [12, 14] });
  });

  it('stocks stalls that reward planning', async () => {
    for (let i = 0; i < 8; i++) {
      const { stall, best: picks } = (await play(game, { seed: `m${i}` })).state;
      expect(stall.reduce((a, b) => a + b, 0)).toBe(TOTAL);
      const top = tally(stall, picks);
      expect(top.score + top.lost).toBe(TOTAL);
      expect(top.score).toBeGreaterThan(Math.max(greedy(stall, false), greedy(stall, true)));
    }
  });

  it('refuses bad moves and undoes', async () => {
    const m = await play(game);
    expect((await m.view(0)).best).toBeNull();
    expect(await m.refused(['take', 0])).toMatch(/front/);
    expect(await m.refused(['take', 99])).toMatch(/Pick/);
    expect(await m.refused(['undo'])).toMatch(/undo/);
    expect(await m.refused(['clear'])).toMatch(/undo/);
    expect(await m.refused(['keep'])).toMatch(/Clear/);
    await m.move(['take', 12]);
    expect(await m.refused(['take', 12])).toMatch(/gone/);
    await m.move(['undo']);
    expect(m.state.picks).toEqual([]);
  });

  it('ranks the daily haul', async () => {
    const m = await play(game, { daily: true });
    for (const i of m.state.best) await m.move(['take', i]);
    await m.move(['keep']);
    const t = tally(m.state.stall, m.state.picks);
    expect(m.result?.label).toContain(`${t.score}–${t.lost}, a perfect haul`);
    expect((await m.view(0)).best).toEqual(m.state.best);
    expect(await m.entries()).toMatchObject([{ board: 'today', value: t.score }]);
  });
});
