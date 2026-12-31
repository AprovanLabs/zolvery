import { describe, expect, it } from 'vitest';
import { play } from 'zolvery/test';
import { game } from './game';
import { g, movesOf, OPENINGS, TOP } from './rules';
import summary from './summary';

async function at(pieces: number[], heights: Record<number, number> = {}) {
  const m = await play(game);
  const levels = g.fill((i) => heights[i] ?? 0);
  Object.assign(m.state, { levels, pieces, made: 4 });
  return m;
}
const step = (from: number, to: number) => ['step', { from, to }] as ['step', any];

describe('leave a step', () => {
  it('starts on flat ground with mirrored pieces', async () => {
    for (const [a, b] of OPENINGS) expect(new Set([a, b, 24 - a, 24 - b]).size).toBe(4);
    for (const seed of ['a', 'b', 'c']) {
      const m = await play(game, { seed });
      const { levels, pieces } = m.state;
      expect(levels.every((v) => v === 0)).toBe(true);
      expect(pieces[0] + pieces[2]).toBe(24);
      expect(pieces[1] + pieces[3]).toBe(24);
      expect(m.manifest.shared).toBe(true);
    }
  });

  it('raises the square left behind', async () => {
    const m = await at([20, 24, 0, 4]);
    await m.move(step(20, 16));
    expect(m.state.pieces[0]).toBe(16);
    expect(m.state.levels[20]).toBe(1);
    expect(m.state.levels[16]).toBe(0);
    expect(m.turn).toEqual([1]);
    expect((await m.summary(summary))?.board?.cells[20]?.piece?.label).toBe('1');
  });

  it('climbs one level at a time and drops any number', async () => {
    const m = await at([12, 24, 0, 4], { 12: 2, 7: 3, 13: 3, 17: 0 });
    await m.move(step(12, 17));
    expect(m.state.levels[12]).toBe(3);
    const n = await at([12, 24, 0, 4], { 7: 2, 13: 1 });
    expect(await n.refused(step(12, 7))).toMatch(/one level/);
    await n.move(step(12, 13));
  });

  it('refuses bad moves', async () => {
    const m = await at([12, 13, 0, 4]);
    expect(await m.refused(step(12, 13))).toMatch(/taken/);
    expect(await m.refused(step(12, 2))).toMatch(/one square/);
    expect(await m.refused(step(0, 1))).toMatch(/your own/);
    expect(await m.refused(step(12, 25))).toMatch(/Pick/);
    expect(await m.refused(['step', null])).toMatch(/Pick/);
    expect(await m.refused(step(0, 1), 1)).toMatch(/turn/);
  });

  it('wins on level 4', async () => {
    const m = await at([12, 24, 0, 4], { 12: 3, 7: TOP });
    await m.move(step(12, 7));
    expect(m.result).toEqual({ winners: [0] });
    expect(await m.entries()).toMatchObject([{ board: 'wins', seat: 0, value: 1 }]);
  });

  it('wins when the opponent is stuck', async () => {
    const m = await at([2, 24, 0, 4], { 5: 2, 6: 2, 3: 2, 8: 2, 9: 2 });
    await m.move(step(2, 1));
    expect(movesOf(m.state, 1)).toEqual([]);
    expect(m.result).toEqual({ winners: [0] });
  });

  it('takes a win and avoids giving one away', async () => {
    const m = await at([12, 24, 0, 4], { 12: 3, 7: TOP });
    for (const level of ['easy', 'medium', 'hard'] as const)
      expect(await m.bot(0, level)).toEqual(step(12, 7));
    // Leaving square 12 would hand square 12 to the piece beside it.
    const n = await at([12, 24, 6, 4], { 12: 3, 6: 3 });
    for (const level of ['medium', 'hard'] as const) {
      const [, chosen] = (await n.bot(0, level)) as ['step', { from: number }];
      expect(chosen.from).toBe(24);
    }
  });

  it('finishes at every strength', async () => {
    for (const level of ['easy', 'medium', 'hard'] as const) {
      const m = await play(game, { seats: [level, 'medium'] });
      await m.autoplay(level);
      expect(m.result?.winners).toHaveLength(1);
    }
  });
});
