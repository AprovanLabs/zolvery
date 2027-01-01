import { describe, expect, it } from 'vitest';
import { puzzleBank, type Strength } from 'zolvery';
import { play } from 'zolvery/test';
import { COVERED, MINE, pack, read, spell, unpack } from './field';
import { game } from './game';
import bank from './puzzles.txt';

const FIELD = '6x6:0:3,15,26,30';

describe('clear the mines', () => {
  it.each<[Strength, number]>([
    ['easy', 9],
    ['medium', 15],
    ['hard', 24],
  ])('clears %s fields by logic', async (level, total) => {
    const puzzles = puzzleBank(bank);
    const f = unpack(puzzles.get(level, 7));
    expect(pack(f)).toBe(puzzles.get(level, 7));
    const m = await play(game, { content: spell(f) });
    expect(m.state.total).toBe(total);
    expect(await m.view(0)).not.toHaveProperty('counts');
    await m.autoplay();
    expect(m.result).toEqual({ winners: [0], label: 'Cleared' });
    expect(await m.entries()).toMatchObject([{ board: 'today' }]);
  });

  it('shares the daily field', async () => {
    const a = await play(game, { daily: true, day: '2026-12-31' });
    const b = await play(game, { daily: true, day: '2026-12-31', seed: 'x' });
    expect(a.state.counts).toEqual(b.state.counts);
    const easy = await play(game, { daily: false, settings: { level: 'easy' } });
    expect(easy.state.total).toBe(9);
  });

  it('guards flagged squares and opens around a number', async () => {
    const m = await play(game, { content: FIELD });
    expect(m.state.seen[2]).toBe(1);
    expect(await m.refused(['dig', [2]])).toMatch(/Flag 1 mine/);
    await m.move(['flag', [[3, 1]]]);
    expect(await m.refused(['dig', [3]])).toMatch(/flag off/);
    await m.move(['dig', [2]]);
    expect(m.state.seen[9]).toBe(m.state.counts[9]);
    await m.refused(['dig', [99]]);
    await m.refused(['flag', [[3, 5]]]);
  });

  it('counts hits and ends on the third', async () => {
    const m = await play(game, { content: FIELD });
    await m.move(['dig', [3]]);
    expect(m.state.hits).toBe(1);
    expect(m.state.seen[3]).toBe(MINE);
    await m.autoplay();
    expect(m.result?.label).toBe('Cleared after hitting 1 mine');
    expect(await m.entries()).toHaveLength(0);

    const lost = await play(game, { content: FIELD });
    await lost.move(['dig', [3, 15, 26]]);
    expect(lost.result).toEqual({ winners: [], label: 'Hit 3 mines' });
    expect((await lost.view(0)).seen[30]).toBe(MINE);
  });

  it('lets the bot take a wrong flag off', async () => {
    const m = await play(game, { content: FIELD });
    await m.move(['flag', [[9, 1]]]);
    await m.autoplay();
    expect(m.result?.winners).toEqual([0]);
  });

  it('hints a safe square', async () => {
    const m = await play(game, { content: FIELD });
    await m.move(['hint']);
    expect(m.state.seen[m.state.last]).not.toBe(COVERED);
    expect(m.state.hits).toBe(0);
    expect(m.state.hints).toBe(1);
  });

  it('rejects broken fields', async () => {
    expect(() => read('x')).toThrow(/written like/);
    expect(() => read('6x6:0:1')).toThrow(/opening/);
    expect(() => read('6x6:0:40')).toThrow(/on the field/);
    await expect(play(game, { content: '5x5:0:2,8,14,15,21' })).rejects.toThrow(/guessing/);
  });
});
