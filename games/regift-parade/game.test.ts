import { describe, expect, it } from 'vitest';
import { play } from 'zolvery/test';
import { game, parties } from './game';
import { after, eagerAll, hand, read } from './party';

describe('regift parade', () => {
  it('passes presents down the row', () => {
    expect(hand([4, 5, -1], 6, 1)).toEqual({ held: [4, 6, 5], out: -1 });
    expect(hand([4, 5, 3], 6, 0)).toEqual({ held: [6, 4, 5], out: 3 });
  });

  it('scores what guests end up holding', () => {
    const p = read('0112 0120 0000');
    expect(after(p, [0, 0, 1])).toEqual({ held: [1, 2], gone: [0], score: 6 });
  });

  it('keeps parties that reward planning', () => {
    expect(parties.count('medium')).toBe(400);
    for (const level of ['easy', 'medium', 'hard'] as const)
      for (let i = 0; i < 200; i += 25) {
        const p = read(parties.get(level, i));
        expect(after(p, p.best).score).toBeGreaterThan(after(p, eagerAll(p)).score + 2);
      }
  });

  it('refuses bad moves and undoes', async () => {
    const m = await play(game);
    expect((await m.view(0)).best).toBeNull();
    expect(await m.refused(['give', 9])).toMatch(/guest/);
    expect(await m.refused(['undo'])).toMatch(/undo/);
    expect(await m.refused(['finish'])).toMatch(/every present/);
    await m.move(['give', 0]);
    await m.move(['undo']);
    expect(m.state.picks).toEqual([]);
  });

  it('ranks the daily party', async () => {
    const m = await play(game, { daily: true });
    for (const i of m.state.best) await m.move(['give', i]);
    expect(await m.refused(['give', 0])).toMatch(/given/);
    await m.move(['finish']);
    const top = after(m.state, m.state.best).score;
    expect(m.result?.label).toContain(`${top} cheer`);
    expect(m.result?.label).toContain('perfect');
    expect(await m.entries()).toMatchObject([{ board: 'today', value: top }]);
  });
});
