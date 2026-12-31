import { describe, expect, it } from 'vitest';
import { play } from 'zolvery/test';
import { best, left, PICKS, parse, shared } from './crowd';
import { game, puzzles } from './game';

const CROWD = 'crane ghost plant brick mouse tiger lemon dusty';

describe('thin crowd', () => {
  it('counts shared letters in any place', () => {
    expect(shared('crane', 'react')).toBe(4);
    expect(shared('ghost', 'crane')).toBe(0);
  });

  it('keeps a bank of fair crowds', () => {
    expect(puzzles.count('medium')).toBe(400);
    expect(parse(puzzles.get('easy', 0)).words).toHaveLength(12);
    expect(parse(puzzles.get('hard', 0)).words).toHaveLength(20);
    for (let i = 0; i < 400; i += 80) {
      const p = parse(puzzles.get('medium', i));
      const clues = [{ word: p.clue, shared: shared(p.clue, p.secret) }];
      expect(left(p.words, clues).length).toBeGreaterThan(5);
      while (best(p.words, clues) !== p.secret) {
        const w = best(p.words, clues);
        clues.push({ word: w, shared: shared(w, p.secret) });
      }
      expect(clues.length).toBeLessThanOrEqual(PICKS);
    }
  });

  it('shares one daily crowd and hides the secret', async () => {
    const a = await play(game, { daily: true, day: '2026-12-30' });
    const b = await play(game, { daily: true, day: '2026-12-30', seed: 'x' });
    const c = await play(game, { daily: true, day: '2026-12-31' });
    expect(a.state.words).toEqual(b.state.words);
    expect(c.state.words).not.toEqual(a.state.words);
    expect(await a.view(0)).toMatchObject({ secret: null, level: null });
    const easy = await play(game, { daily: false, settings: { level: 'easy' } });
    expect(easy.state.words).toHaveLength(12);
  });

  it('refuses bad picks and crowds', async () => {
    const m = await play(game, { content: CROWD });
    expect(await m.refused(['pick', 'crane'])).toMatch(/in the crowd/);
    await m.move(['pick', 'plant']);
    expect(await m.refused(['pick', 'plant'])).toMatch(/already/);
    expect(() => parse('crane ghost')).toThrow(/holds/);
    expect(() => parse(`${CROWD} apple`)).toThrow(/repeats/);
    expect(() => parse(`${CROWD} nacre`)).toThrow(/same letters/);
    expect(() => parse(`${CROWD} cat`)).toThrow(/five letters/);
  });

  it('ranks a find and reveals a miss', async () => {
    const m = await play(game, { content: CROWD, daily: true });
    await m.move(['pick', 'tiger']);
    expect((await m.view(0)).clues[1]).toEqual({ word: 'tiger', shared: 2 });
    await m.move(['pick', 'ghost']);
    expect(m.result).toEqual({ winners: [0], label: 'Found in 2 picks' });
    expect(await m.entries()).toMatchObject([{ board: 'today' }]);

    const lost = await play(game, { content: CROWD, daily: true });
    for (const w of ['plant', 'brick', 'mouse', 'tiger']) await lost.move(['pick', w]);
    expect(lost.result).toEqual({ winners: [], label: 'Out of picks' });
    expect((await lost.view(0)).secret).toBe('ghost');
    expect(await lost.entries()).toHaveLength(0);
  });

  it('lets a bot finish', async () => {
    const m = await play(game, { daily: false });
    await m.autoplay();
    expect(m.result?.winners).toEqual([0]);
  });
});
