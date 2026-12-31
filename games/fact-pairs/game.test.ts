import { describe, expect, it } from 'vitest';
import { gameData, play } from 'zolvery/test';
import { game } from './game';
import { type Round, readRounds } from './pairs';

const round = (t: string): Round => ({
  title: t,
  sides: ['A', 'B'],
  pairs: [1, 2, 3, 4, 5].map((n) => [`${t}${n}`, `${t}-${n}`]),
});
const content = [round('a'), round('b'), round('c')];

describe('fact pairs', () => {
  it('holds games of three different topics', () => {
    const all = Object.values(gameData<Round[]>());
    expect(all.length).toBeGreaterThanOrEqual(150);
    for (const r of all.filter((_, i) => i % 5 === 0))
      expect(new Set(readRounds(r).map((x) => x.title)).size).toBe(3);
  });

  it('scores pairs and ends a round after three misses', async () => {
    const m = await play(game, { content, daily: true });
    const right = (l: number) => m.state.order[m.state.at].indexOf(l);
    expect((await m.view(0)).match).toEqual([-1, -1, -1, -1, -1]);
    expect(await m.refused(['next'])).toMatch(/Finish/);
    expect(await m.refused(['pair', { left: 7, right: 0 }])).toMatch(/Choose/);
    await m.move(['pair', { left: 0, right: right(1) }]);
    expect(await m.refused(['pair', { left: 0, right: right(1) }])).toMatch(/already tried/);
    await m.move(['pair', { left: 0, right: right(0) }]);
    expect(await m.refused(['pair', { left: 0, right: right(2) }])).toMatch(/matched/);
    for (const l of [1, 2, 3]) await m.move(['pair', { left: l, right: right(l) }]);
    expect(m.state.scores).toEqual([9]);
    for (let k = 0; k < 2; k++) {
      await m.move(['next']);
      await m.move(['pair', { left: 4, right: right(4) }]);
      for (const l of [1, 2, 3]) await m.move(['pair', { left: 0, right: right(l) }]);
    }
    expect(m.result).toEqual({ winners: [0], label: 'Scored 13 of 30' });
    expect((await m.view(0)).match.every((r) => r >= 0)).toBe(true);
    expect(await m.entries()).toMatchObject([{ board: 'today', value: 13 }]);
  });

  it('rejects bad content and lets the bot finish', async () => {
    await expect(play(game, { content: [round('a')] })).rejects.toThrow();
    const m = await play(game, { daily: false });
    await m.autoplay();
    expect(m.result?.label).toBe('Scored 30 of 30');
  });
});
