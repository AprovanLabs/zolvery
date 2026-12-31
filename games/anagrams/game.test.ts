import { describe, expect, it } from 'vitest';
import { tilesFor } from 'zolvery';
import { play } from 'zolvery/test';
import { game } from './game';
import { COUNT, EACH, known, missed, points, problem } from './words';

const wordsOf = (s: { sets: number[]; round: number }) => known(s.sets[s.round]);

describe('anagrams', () => {
  it('deals seven scrambled letters and distinct rounds', async () => {
    const m = await play(game, { settings: { length: 'long' } });
    expect(m.manifest.shared).toBe(true);
    expect(m.state.rack).toHaveLength(7);
    expect(m.state.rack).not.toBe(wordsOf(m.state)[0]);
    expect(new Set(m.state.sets).size).toBe(4);
    expect(m.turn).toEqual([0]);
  });

  it('accepts every familiar word of every set', () => {
    expect(COUNT).toBeGreaterThan(300);
    for (let i = 0; i < COUNT; i += 7) {
      const words = known(i);
      expect(words[0]).toHaveLength(7);
      expect(words.length).toBeGreaterThanOrEqual(20);
      for (const word of words) expect(problem({ rack: words[0], claims: [] }, word)).toBeNull();
    }
  });

  it('scores a word once and refuses bad ones', async () => {
    const m = await play(game);
    const best = wordsOf(m.state)[0];
    expect(await m.refused(['play', 42])).toMatch(/Spell/);
    expect(await m.refused(['play', best.slice(0, 2)])).toMatch(/three letters/);
    expect(await m.refused(['play', 'quiz'])).toMatch(/these letters/);
    const junk = [best, best.split('').reverse().join(''), 'aeiou']
      .concat([best.slice(1) + best[0], best[2] + best.slice(3) + best.slice(0, 2)])
      .find((w) => tilesFor(best, w) && problem(m.state, w));
    expect(await m.refused(['play', junk!])).toMatch(/word list/);
    expect(await m.refused(['next'])).toMatch(/still going/);
    await m.move(['play', best]);
    expect(m.state.scores).toEqual([12, 0]);
    expect(m.turn).toEqual([1]);
    expect(await m.refused(['play', best])).toMatch(/already taken/);
  });

  it('ends a round after four words each and swaps who starts', async () => {
    const m = await play(game);
    const words = wordsOf(m.state);
    for (let i = 0; i < EACH * 2; i++) await m.move(['play', words[i + 1]]);
    expect(m.state.done).toBe(true);
    expect(missed(m.state)[0]).toBe(words[0]);
    expect(m.state.scores[0]).toBe([1, 3, 5, 7].reduce((n, i) => n + points(words[i]), 0));
    expect(await m.refused(['pass'])).toMatch(/over/);
    await m.move(['next'], 0);
    expect(m.turn).toEqual([1]);
    await m.move(['next'], 1);
    expect(m.state.round).toBe(1);
    expect(m.turn).toEqual([1]);
    await m.move(['play', wordsOf(m.state)[0]]);
    await m.move(['pass']);
    await m.move(['pass']);
    expect(m.result?.winners).toHaveLength(1);
  });

  it('draws when both players pass throughout', async () => {
    const m = await play(game);
    await m.move(['pass']);
    await m.move(['pass']);
    await m.move(['next', true]);
    await m.move(['pass']);
    await m.move(['pass']);
    expect(m.result).toEqual({ winners: [], label: 'Tied at 0' });
  });

  it('plays whole matches at every strength', async () => {
    for (const strength of ['easy', 'medium', 'hard'] as const) {
      const m = await play(game, { seed: strength });
      await m.autoplay(strength);
      expect(m.state.scores[0] + m.state.scores[1]).toBeGreaterThan(8);
    }
  });
});
