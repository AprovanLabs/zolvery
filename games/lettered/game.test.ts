import { describe, expect, it } from 'vitest';
import { playsLocally, rankBy } from 'zolvery/runtime';
import { play } from 'zolvery/test';
import answers from './answers.txt';
import { game } from './game';
import { isWord, letters, mark } from './words';
import words from './words.txt';

const short = (g: string, s: string) =>
  mark(g, s)
    .map((m) => ({ placed: 'G', present: 'Y', absent: '.' })[m])
    .join('');

describe('lettered', () => {
  it('has sorted five-letter lists', () => {
    for (const list of [answers, words]) {
      expect(list).toMatch(/^([a-z]{5}\n)+$/);
      const all = list.trim().split('\n');
      expect(all).toEqual([...new Set(all)].sort());
    }
    expect(answers.trim().split('\n').every(isWord)).toBe(true);
    const all = words.trim().split('\n');
    expect(isWord(all[0]) && isWord(all.at(-1)!)).toBe(true);
  });

  it('marks placed letters before present ones', () => {
    expect(short('crane', 'plant')).toBe('..GG.');
    expect(short('speed', 'abide')).toBe('..Y.Y');
    expect(short('eerie', 'there')).toBe('Y.Y.G');
    expect(short('geese', 'those')).toBe('...GG');
    expect(short('lolly', 'hello')).toBe('.YGG.');
    expect(short('allee', 'eagle')).toBe('YY.YG');
  });

  it('keeps the best mark per letter', () => {
    const g = (word: string) => ({ word, marks: mark(word, 'plant') });
    expect(letters([g('taper'), g('plate')])).toMatchObject({
      r: 'absent',
      l: 'placed',
      a: 'placed',
      t: 'present',
    });
  });

  it('refuses bad guesses without using one', async () => {
    const m = await play(game, { content: 'plant' });
    expect(await m.refused(['guess', 'plan'])).toMatch(/five/);
    expect(await m.refused(['guess', 12345])).toMatch(/five/);
    expect(await m.refused(['guess', 'pl4nt'])).toMatch(/letters/);
    expect(await m.refused(['guess', 'qqqqq'])).toMatch(/word list/);
    expect(m.state.guesses).toHaveLength(0);
  });

  it('hides the secret until the end and ranks wins', async () => {
    const m = await play(game, { content: 'plant' });
    await m.move(['guess', 'crane']);
    expect(JSON.stringify(await m.view(0))).not.toContain('plant');
    expect((await m.view(null)).secret).toBeNull();
    await m.move(['guess', 'PLANT']);
    expect((await m.view(0)).secret).toBe('plant');
    expect(m.result).toEqual({ winners: [0], label: 'Solved in 2 guesses' });
    expect(m.manifest.boards[0]).toMatchObject({ order: 'asc', keep: 'first', tiebreak: 'time' });
    const [entry] = await m.entries();
    expect(entry).toMatchObject({ board: 'today', value: 2 });
    if (entry.kind === 'votes') throw new Error('Expected a score');
    expect(rankBy(m.manifest.boards[0], entry, 4200)).toEqual({ value: 2, tiebreak: 4200 });
    expect(playsLocally(m.manifest)).toBe(true);
    expect(await m.refused(['guess', 'crane'])).toMatch(/over/);
  });

  it('ends after six misses', async () => {
    const m = await play(game, { content: 'plant' });
    for (let i = 0; i < 6; i++) await m.move(['guess', 'crane']);
    expect(m.result).toEqual({ winners: [], label: 'Out of guesses' });
    expect((await m.view(0)).secret).toBe('plant');
    expect(await m.entries()).toEqual([]);
  });

  it('draws the same word from the same seed and rejects bad content', async () => {
    const a = await play(game, { seed: 'x' });
    expect((await play(game, { seed: 'x' })).state.secret).toBe(a.state.secret);
    await expect(play(game, { content: 'toolong' })).rejects.toThrow(/five-letter/);
  });

  it('solves most puzzles with the bot', async () => {
    let wins = 0;
    for (const w of ['crane', 'jazzy', 'abbey', 'fuzzy', 'mound', 'quill']) {
      const m = await play(game, { content: w });
      await m.autoplay();
      if (m.result!.winners.length) wins++;
    }
    expect(wins).toBeGreaterThanOrEqual(5);
  });
});
