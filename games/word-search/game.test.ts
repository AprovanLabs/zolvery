import { describe, expect, it } from 'vitest';
import { chance, deriveSeed, playsLocally } from 'zolvery/runtime';
import { play } from 'zolvery/test';
import { game } from './game';
import { LEVELS, type Level, make, themes } from './make';
import { locate, snap, spell } from './search';

const content = {
  theme: 'Pets',
  grid: ['doatq', 'oevex', 'gqgzq', 'qjzjq', 'xwjxz'],
  words: ['dog', 'oat', 'eve'],
};
const start = () => play(game, { content });

describe('word search', () => {
  it('has enough short words in every theme', () => {
    const all = themes();
    expect(all.length).toBeGreaterThan(50);
    expect(new Set(all.map((t) => t.theme)).size).toBe(all.length);
    for (const t of all) {
      expect(t.words.length).toBeGreaterThanOrEqual(12);
      expect(t.words.every((w) => /^[a-z]{3,10}$/.test(w))).toBe(true);
      expect(new Set(t.words).size).toBe(t.words.length);
    }
  });

  it('snaps a drag to a straight line', () => {
    expect(snap(5, 0, 12)).toBe(12);
    expect(snap(5, 0, 9)).toBe(4);
    expect(snap(5, 0, 22)).toBe(18);
    expect(snap(5, 12, 7)).toBe(7);
    expect(snap(5, 3, 3)).toBe(3);
    expect(snap(8, 5, 5 + 8 * 4 + 2)).toBe(5 + 9 * 2);
    expect(snap(8, 4, 4 + 8 * 3 + 2)).toBe(4 + 9 * 3);
  });

  it('counts a palindrome once', () => {
    expect(locate('level', 5, 'level')).toHaveLength(1);
  });

  it.each(Object.keys(LEVELS) as Level[])('hides each %s word exactly once', async (level) => {
    for (const seed of ['a', 'b', 'c']) {
      const p = make(level, chance(await deriveSeed(seed)));
      expect(p.size).toBe(LEVELS[level].size);
      expect(p.words).toHaveLength(LEVELS[level].words);
      expect(p.grid).toHaveLength(p.size * p.size);
      p.words.forEach((w, i) => {
        expect(locate(p.grid, p.size, w)).toHaveLength(1);
        const [a, b] = p.spans[i];
        expect(spell(p.grid, p.size, [a, b])).toBe(w);
        if (level === 'easy') {
          const dc = (b % p.size) - (a % p.size);
          expect(dc > 0 || (dc === 0 && b > a)).toBe(true);
        }
      });
    }
  });

  it('shares the daily grid', async () => {
    const a = await play(game, { seed: 'day' });
    expect((await play(game, { seed: 'day' })).state.grid).toBe(a.state.grid);
    expect((await play(game, { seed: 'other' })).state.grid).not.toBe(a.state.grid);
    expect(playsLocally(a.manifest)).toBe(true);
  });

  it('rejects broken puzzles', async () => {
    await expect(play(game, { content: 5 })).rejects.toThrow(/theme/);
    await expect(play(game, { content: { ...content, grid: ['abc'] } })).rejects.toThrow(/rows/);
    await expect(play(game, { content: { ...content, words: ['cow'] } })).rejects.toThrow(
      /exactly once/,
    );
    await expect(play(game, { content: { ...content, words: ['dog', 'dog'] } })).rejects.toThrow(
      /only once/,
    );
  });

  it('accepts words read from either end', async () => {
    const m = await start();
    expect((await m.view(0)).spans).toEqual([null, null, null]);
    expect(await m.refused(['find', []])).toMatch(/first and last/);
    expect(await m.refused(['find', [[0]]])).toMatch(/first and last/);
    expect(await m.refused(['find', [[0, 99]]])).toMatch(/first and last/);
    expect(await m.refused(['find', [[0, 7]]])).toMatch(/straight/);
    expect(await m.refused(['find', [[0, 3]]])).toMatch(/one of the words/);
    await m.move(['find', [[3, 1]]]);
    expect((await m.view(0)).spans[2]).toEqual([1, 3]);
    expect(await m.refused(['find', [[1, 3]]])).toMatch(/already found OAT/);
    await m.move([
      'find',
      [
        [0, 10],
        [8, 6],
      ],
    ]);
    expect(m.result).toEqual({ winners: [0], label: 'Found all 3 words' });
    expect(await m.entries()).toMatchObject([{ board: 'today', kind: 'time' }]);
  });

  it('marks a first letter as a hint and leaves that solve unranked', async () => {
    const m = await start();
    await m.move(['hint']);
    const i = m.state.hint;
    expect((await m.view(0)).hint).toBe(m.state.spans[i][0]);
    expect(await m.refused(['hint'])).toMatch(/marked letter/);
    await m.move(['find', [m.state.spans[i]]]);
    expect((await m.view(0)).hint).toBe(-1);
    await m.autoplay();
    expect(m.result!.label).toBe('Found all 3 words with 1 hint');
    expect(await m.entries()).toEqual([]);
  });

  it('finishes a practice grid with the bot', async () => {
    const m = await play(game, { daily: false, settings: { level: 'easy' } });
    await m.autoplay();
    expect(m.result!.winners).toEqual([0]);
    expect(await m.entries()).toEqual([]);
  });
});
