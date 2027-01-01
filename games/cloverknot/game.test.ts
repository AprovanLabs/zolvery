import { describe, expect, it } from 'vitest';
import { countLetters, type LaidTile } from 'zolvery';
import { play } from 'zolvery/test';
import { game } from './game';
import { CLOVER, CLOVERS, EACH, LETTERS, MIX, patch, RACK } from './patch';
import { STARTERS, words } from './rules';
import summary from './summary';

const at = (r: number, c: number) => patch.grid.at(r, c);

async function ready(rack = 'reainost', clovers: number[] = []) {
  const m = await play(game);
  Object.assign(m.state, {
    board: patch.lay(patch.blank, patch.span(at(5, 3), 'stone', 'across')!),
    clovers,
    racks: [rack, 'abcdefgh'],
  });
  return m;
}

const down = (col: number, rest: string): LaidTile[] =>
  [...rest].map((l, k) => [at(6 + k, col), l]);

describe('cloverknot', () => {
  it('starts with a word, clovers, and balanced letters', async () => {
    expect(Object.values(MIX).reduce((a, b) => a + b)).toBe(130);
    expect(STARTERS.length).toBeGreaterThan(50);
    for (const w of STARTERS) expect(words.has(w) && w.length === 5).toBe(true);
    for (const seed of ['a', 'b', 'c']) {
      const s = (await play(game, { seed, seats: 4 })).state;
      expect(patch.check(s.board, words).problem).toBeNull();
      expect(new Set(s.clovers).size).toBe(CLOVERS);
      for (const i of s.clovers) expect(patch.open(i) && !patch.letter(s.board, i)).toBe(true);
      for (const r of s.racks) {
        expect(r).toHaveLength(RACK);
        expect(countLetters(r, LETTERS)).toBe(RACK);
        expect(countLetters(r)).toBeGreaterThanOrEqual(3);
        expect(countLetters(r)).toBeLessThanOrEqual(4);
      }
      expect(s.each).toBe(EACH[4]);
    }
  });

  it('keeps letters private', async () => {
    const m = await play(game);
    const v = await m.view(0);
    expect(v.rack).toBe(m.state.racks[0]);
    expect(v).not.toHaveProperty('racks');
    expect(v).not.toHaveProperty('bag');
    expect((await m.view(null)).rack).toBe('');
  });

  it('scores by length and clovers', async () => {
    const m = await ready('reainost', [at(7, 4), at(0, 5)]);
    await m.move(['play', down(4, 'rain')]);
    expect(m.state.scores).toEqual([8 + CLOVER, 0]);
    expect(m.state.picked).toEqual([1, 0]);
    expect(m.state.last).toMatchObject({ seat: 0, word: 'train', made: 1, points: 13 });
    expect(m.state.racks[0]).toHaveLength(RACK);
    expect(m.state.racks[0].startsWith('eost')).toBe(true);
    expect(m.turn).toEqual([1]);
    const told = await m.summary(summary);
    expect(told).toMatchObject({ scores: [13, 0], note: 'Turn 1 of 8' });
  });

  it('scores every word a play makes', async () => {
    const m = await ready('tesoilar');
    m.state.board = patch.lay(patch.blank, [
      [at(6, 3), 'c'],
      [at(6, 4), 'a'],
      [at(4, 5), 'b'],
      [at(5, 5), 'e'],
    ]);
    await m.move(['play', [[at(6, 5), 't']]]);
    expect(m.state.last).toMatchObject({ made: 2, points: 6 });
  });

  it('refuses bad plays', async () => {
    const m = await ready();
    expect(await m.refused(['play', down(4, 'rr')])).toMatch(/don't have/);
    expect(await m.refused(['play', down(4, 'r')])).toMatch(/too short/);
    expect(await m.refused(['play', down(4, 'nr')])).toMatch(/word list/);
    expect(await m.refused(['play', []])).toMatch(/Place/);
    expect(await m.refused(['play', 'train'])).toMatch(/Place/);
    expect(await m.refused(['swap', 'zz'])).toMatch(/don't have/);
    expect(await m.refused(['swap', ''])).toMatch(/Choose/);
  });

  it('swaps letters in place of a turn', async () => {
    const m = await ready('vvvvvvvv');
    await m.move(['swap', 'vvvv']);
    expect(countLetters(m.state.racks[0], 'v')).toBe(4);
    expect(m.state.racks[0]).toHaveLength(RACK);
    expect(m.state.last).toMatchObject({ word: '', points: 0 });
    expect(m.turn).toEqual([1]);
  });

  it('ends after the last turn and breaks ties on clovers', async () => {
    const end = async (scores: number[], picked: number[]) => {
      const m = await ready();
      Object.assign(m.state, { turns: 15, scores, picked });
      expect(m.result).toBeNull();
      await m.move(['swap', 'a']);
      return m.result;
    };
    expect(await end([20, 10], [0, 3])).toMatchObject({ winners: [0] });
    expect(await end([20, 20], [1, 3])).toMatchObject({ winners: [1] });
    expect(await end([20, 20], [2, 2])).toMatchObject({ winners: [] });
  });

  it('finishes at every strength and size', async () => {
    for (const seats of [
      ['easy', 'medium'],
      ['medium', 'easy', 'hard'],
      ['easy', 'easy', 'medium', 'easy'],
    ] as const) {
      const m = await play(game, { seats: [...seats] });
      await m.autoplay();
      expect(m.result).not.toBeNull();
      expect(m.state.turns).toBe(EACH[seats.length] * seats.length);
      expect(patch.check(m.state.board, words).problem).toBeNull();
      for (const n of m.state.scores) expect(n).toBeGreaterThan(0);
    }
  });
});
