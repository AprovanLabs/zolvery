import { describe, expect, it } from 'vitest';
import { gameData, play } from 'zolvery/test';
import { game, PUZZLES } from './game';
import { CENTER, parse, points, sameLetters } from './hunt';

const content = 'landscape c 20 dance canal scale clean clap cane pace|laced';

describe('all nine letters', () => {
  it('scores by length with a bonus for all nine', () => {
    expect([4, 5, 8, 9].map((n) => points('a'.repeat(n)))).toEqual([1, 2, 5, 16]);
  });

  it('holds sound puzzles', () => {
    const all = Object.values(gameData<string>());
    const n = all.length;
    expect(n).toBe(PUZZLES);
    expect(n).toBeGreaterThanOrEqual(200);
    for (let i = 0; i < n; i += 10) {
      const h = parse(all[i]);
      expect(h.common.length).toBeGreaterThanOrEqual(30);
      expect(h.common.length).toBeLessThanOrEqual(80);
    }
  });

  it('refuses words that break the rules', async () => {
    const m = await play(game, { content, daily: true });
    expect(m.state.rack[CENTER]).toBe('c');
    expect(sameLetters(m.state.rack, 'landscape')).toBe(true);
    expect(await m.refused(['play', 'can'])).toMatch(/four/);
    expect(await m.refused(['play', 7])).toMatch(/Spell/);
    expect(await m.refused(['play', 'lane'])).toMatch(/needs C/);
    expect(await m.refused(['play', 'cocoa'])).toMatch(/each once/);
    await m.move(['play', 'clen']);
    expect((await m.view(0)).nope).toBe('clen');
    expect(m.state.found).toHaveLength(0);
    expect(await m.refused(['play', 'clen'])).toMatch(/word list/);
    expect(await m.refused(['finish'])).toMatch(/first/);
    await m.move(['play', 'laced']);
    expect(await m.refused(['play', 'laced'])).toMatch(/already/);
  });

  it('hides the words until the end and ranks the score', async () => {
    const m = await play(game, { content, daily: true });
    await m.move(['play', 'landscape']);
    await m.move(['play', 'canal']);
    const v = await m.view(0);
    expect(v.missed).toBeNull();
    expect(JSON.stringify(v)).not.toContain('dance');
    await m.move(['play', 'scale']);
    await m.move(['finish']);
    expect(m.result).toEqual({ winners: [0], label: 'Scored 20 points' });
    expect((await m.view(0)).missed).toContain('dance');
    expect(await m.entries()).toMatchObject([{ board: 'today', value: 20 }]);
  });

  it('ends by itself when every word is found', async () => {
    const m = await play(game, { content: 'landscape c 5 dance', daily: true });
    await m.move(['play', 'dance']);
    await m.move(['play', 'landscape']);
    expect(m.result?.label).toBe('Scored 18 points');
  });

  it('rejects bad content and lets the bot finish', async () => {
    await expect(play(game, { content: 'landscape c 5 zebra', daily: true })).rejects.toThrow();
    const m = await play(game, { daily: false });
    await m.autoplay();
    expect(m.result?.winners).toEqual([0]);
  });
});
