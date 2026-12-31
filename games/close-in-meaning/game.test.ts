import { describe, expect, it } from 'vitest';
import { gameData, play } from 'zolvery/test';
import { unpair } from './codec';
import { game } from './game';
import {
  away,
  band,
  baseOf,
  DAYS,
  indexOf,
  type Puzzle,
  readPuzzle,
  total,
  wordAt,
} from './meaning';

const first = () => gameData<Puzzle>()['words/000'];
const nth = (p: Puzzle, r: number) => wordAt(unpair(p.near, r));

describe('close in meaning', () => {
  it('has months of different, well-formed puzzles', () => {
    const all = Object.values(gameData<Puzzle>());
    expect(all).toHaveLength(DAYS);
    expect(new Set(all.map((p) => p.word)).size).toBe(DAYS);
    expect(all.every((p) => readPuzzle(p) && p.hints.length > 200)).toBe(true);
    expect(total()).toBe(7500);
  });

  it('reads word forms and distances', () => {
    expect(wordAt(indexOf('ocean'))).toBe('ocean');
    expect(baseOf('oceans')).toBe('ocean');
    expect(baseOf('ran')).toBe('run');
    expect(baseOf('running')).toBe('run');
    expect(baseOf('children')).toBe('child');
    expect(baseOf('qzxv')).toBe(null);
    const p = first();
    expect(away(p, p.word)).toBe(0);
    expect(away(p, nth(p, 9))).toBe(10);
    let k = 0;
    while (p.far[k] === '0') k++;
    const far = away(p, wordAt(k));
    expect(far).toBeGreaterThan(1200);
    expect(band(10)).toBe('near');
    expect(band(5000)).toBe('far');
  });

  it('hides the word and counts guesses and hints', async () => {
    const p = first();
    const m = await play(game, { content: p });
    const v = await m.view(0);
    expect(v.word).toBe(null);
    expect(v.guesses).toHaveLength(1);
    expect(await m.refused(['guess', 'qzxv'])).toMatch(/word list/);
    expect(await m.refused(['guess', 'two words'])).toMatch(/one word/);
    await m.move(['guess', nth(p, 100).toUpperCase()]);
    expect(await m.refused(['guess', nth(p, 100)])).toMatch(/already/);
    await m.move(['hint']);
    expect(m.state.guesses[2].away).toBeLessThan(101);
    await m.move(['guess', p.word]);
    expect(m.result).toEqual({ winners: [0], label: 'Found in 2 guesses and 1 hint' });
    expect((await m.view(0)).closest).toHaveLength(8);
    expect(await m.entries()).toMatchObject([{ board: 'today', value: 12 }]);
  });

  it('lets players give up', async () => {
    const m = await play(game);
    await m.move(['reveal']);
    expect(m.result).toEqual({ winners: [], label: 'Gave up' });
    expect((await m.view(0)).word).toBe(m.state.word);
    expect(await m.entries()).toEqual([]);
  });
});
