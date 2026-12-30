import { describe, expect, it } from 'vitest';
import { play } from 'zolvery/test';
import { game } from './game';
import { apart, help, parse, search } from './ladder';
import bank from './puzzles.txt';
import { load, puzzles, solve, words } from './words';

const WAY = 'cold cord card ward warm';

describe('word ladder', () => {
  it('keeps a bank of valid ladders', () => {
    const lines = bank.trim().split(/\n+/);
    expect(lines).toHaveLength(800);
    expect(new Set(lines).size).toBe(800);
    for (let i = 0; i < lines.length; i += 20) parse(words, lines[i]);
    expect(load(puzzles.get('easy', 0)).from).toHaveLength(3);
    expect(load(puzzles.get('medium', 0)).from).toHaveLength(4);
  });

  it('finds ladders between two words', () => {
    expect(search(words, 'cat', 'dog')).toHaveLength(3);
    const p = load('Head -> Tail');
    expect(p).toEqual({ from: 'head', to: 'tail', par: 5 });
    expect(solve({ from: 'cold', to: 'warm', par: 4 })).toHaveLength(4);
    const known = load(puzzles.get('hard', 7));
    expect(solve({ ...known })).toEqual(solve(known));
  });

  it('shares one daily ladder', async () => {
    const a = await play(game, { daily: true, day: '2026-12-30' });
    const b = await play(game, { daily: true, day: '2026-12-30', seed: 'x' });
    const c = await play(game, { daily: true, day: '2026-12-31' });
    expect(a.state.solution).toEqual(b.state.solution);
    expect(c.state.solution).not.toEqual(a.state.solution);
    expect(Object.keys(await a.view(0)).sort()).toEqual([
      'from',
      'hints',
      'level',
      'par',
      'steps',
      'to',
    ]);
  });

  it('refuses bad words and ladders', async () => {
    const m = await play(game, { content: WAY });
    expect(await m.refused(['step', [[0, ['cat']]]])).toMatch(/4 letters/);
    expect(await m.refused(['step', [[0, ['cold']]]])).toMatch(/Change one/);
    expect(await m.refused(['step', [[0, ['card']]]])).toMatch(/only one/);
    expect(await m.refused(['step', [[0, ['colx']]]])).toMatch(/word list/);
    expect(await m.refused(['step', [[0, ['cord', 'cold']]]])).toMatch(/already/);
    await expect(play(game, { content: 'cat door' })).rejects.toThrow(/same length/);
    await expect(play(game, { content: 'cold card warm' })).rejects.toThrow(/one letter/);
  });

  it('hints from where the player is', () => {
    const p = { from: 'cold', to: 'warm', par: 4, solution: WAY.split(' ').slice(1) };
    expect(help(words, { ...p, steps: [] })).toEqual(['cord']);
    expect(help(words, { ...p, steps: ['cord', 'card'] })).toEqual(['cord', 'card', 'ward']);
    const off = help(words, { ...p, steps: ['cord', 'word'] });
    expect(off.slice(0, 2)).toEqual(['cord', 'word']);
    expect(apart(off[2], 'warm')).toBeLessThan(3);
    expect(help(words, { ...p, steps: ['cord', 'word', 'worm'] })[3]).toBe('warm');
  });

  it('wins on any ladder that reaches the goal', async () => {
    const m = await play(game, { content: WAY });
    await m.move(['step', [[0, ['cord', 'word', 'worm', 'warm']]]]);
    expect(m.result).toEqual({ winners: [0], label: 'Solved' });
    expect(await m.entries()).toMatchObject([{ board: 'today' }]);
    const h = await play(game, { daily: true });
    await h.move(['hint']);
    await h.autoplay();
    expect(h.result?.winners).toEqual([0]);
    expect(await h.entries()).toHaveLength(0);
  });
});
