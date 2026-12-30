import { describe, expect, it } from 'vitest';
import { play } from 'zolvery/test';
import { game } from './game';
import { advance, after, deal, forDay, isWord, RACKS, TURNS, tilesFor, total } from './words';

async function at(rack: string) {
  const m = await play(game);
  m.state.rack = rack;
  return m;
}

describe('afterletter', () => {
  it('knows words of three to seven letters', () => {
    for (const w of ['cat', 'tree', 'plant', 'garden', 'letters']) expect(isWord(w)).toBe(true);
    for (const w of ['', 'at', 'tca', 'zzzz', 'telephone']) expect(isWord(w)).toBe(false);
  });

  it('moves vowels and consonants along their own alphabets', () => {
    expect(['a', 'u', 'h', 'n', 't'].map(after).join('')).toBe('ealpb');
    expect(advance('cat', [0, 2])).toBe('dab');
  });

  it('scores a word and changes only the letters used', async () => {
    const m = await at('aeioctrsnp');
    await m.move(['play', [4, 0, 5]]);
    expect(m.state.turns[0].word).toBe('cat');
    expect(m.state.rack).toBe('eeiodbrsnp');
    expect(total(m.state.turns)).toBe(2);
    await m.move(['play', tilesFor(m.state.rack, 'bend')!]);
    expect(total(m.state.turns)).toBe(6);
  });

  it('refuses bad words', async () => {
    const m = await at('aeioctrsnp');
    expect(await m.refused(['play', [4, 0]])).toMatch(/three/);
    expect(await m.refused(['play', [0, 1, 2, 3, 4, 5, 6, 7]])).toMatch(/seven/);
    expect(await m.refused(['play', [4, 4, 0]])).toMatch(/once/);
    expect(await m.refused(['play', [4, 0, 10]])).toMatch(/once/);
    expect(await m.refused(['play', 'cat'])).toMatch(/three/);
    expect(await m.refused(['play', [4, 5, 6]])).toMatch(/CTR isn't/);
  });

  it('skips a turn for nothing and moves every letter on', async () => {
    const m = await at('aeioctrsnp');
    await m.move(['skip']);
    expect(m.state.rack).toBe('eioudbstpr');
    expect(total(m.state.turns)).toBe(0);
  });

  it('ends after six turns and ranks the daily score', async () => {
    const m = await play(game, { daily: true, day: '2026-03-01' });
    expect(m.state.start).toBe(forDay('2026-03-01').start);
    expect(forDay('2026-03-02').start === m.state.start).toBe(false);
    await m.autoplay('hard');
    expect(m.state.turns.map((t) => t.word)).toEqual(m.state.sample);
    const score = total(m.state.turns);
    expect(m.result).toEqual({ winners: [0], label: `Scored ${score} points` });
    expect(await m.entries()).toMatchObject([{ board: 'today', value: score }]);
  });

  it('holds playable sample words for every set of letters', () => {
    expect(RACKS).toBe(500);
    for (let i = 0; i < RACKS; i += 7) {
      const d = deal(i);
      let rack = d.start;
      expect(/^[aeiou]{4}[bcdfghlmnprst]{6}$/.test(rack)).toBe(true);
      expect(d.sample).toHaveLength(TURNS);
      for (const w of d.sample) {
        const tiles = tilesFor(rack, w);
        expect(!!tiles && isWord(w)).toBe(true);
        rack = advance(rack, tiles!);
      }
      expect(total(d.sample.map((word) => ({ word, tiles: [] }))) > d.goal).toBe(true);
    }
  });
});
