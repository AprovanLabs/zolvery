import { describe, expect, it } from 'vitest';
import { gameData, play } from 'zolvery/test';
import { game, PUZZLES } from './game';
import { accepts, parse } from './grow';

// embark landmark market marketing parking sparkle
const content = 'ark 30 landmark marketing|AembarkAlandmarkAmarketGingAparkingAsparkle';

describe('long-winded', () => {
  it('reads packed words', () => {
    const { packed } = parse(content);
    for (const w of ['embark', 'market', 'marketing', 'sparkle'])
      expect(accepts(packed, w)).toBe(true);
    for (const w of ['aardvark', 'marke', 'markets', 'zebra'])
      expect(accepts(packed, w)).toBe(false);
  });

  it('holds sound puzzles', () => {
    const all = Object.values(gameData<string>());
    const n = all.length;
    expect(n).toBe(PUZZLES);
    expect(n).toBeGreaterThanOrEqual(100);
    const seeds = new Set<string>();
    for (let i = 0; i < n; i++) {
      const line = all[i];
      seeds.add(line.split(' ')[0]);
      if (i % 15 === 0) expect(parse(line).samples).toHaveLength(4);
    }
    expect(seeds.size).toBe(n);
  });

  it('refuses words that break the rules', async () => {
    const m = await play(game, { content, daily: true });
    expect(await m.refused(['grow', 'garden'])).toMatch(/ARK/);
    expect(await m.refused(['grow', 'park'])).toMatch(/6 letters/);
    expect(await m.refused(['grow', 'arkarkarkarkark'])).toMatch(/14/);
    await m.move(['grow', 'arkzzz']);
    expect((await m.view(0)).nope).toBe('arkzzz');
    expect(m.state.words).toHaveLength(0);
    expect(await m.refused(['grow', 'arkzzz'])).toMatch(/word list/);
    expect(await m.refused(['grow', null])).toMatch(/Type/);
    await m.move(['grow', 'market']);
    expect(await m.refused(['grow', 'market'])).toMatch(/already/);
    expect((await m.view(0)).samples).toBeNull();
  });

  it('ends after four words and ranks the score', async () => {
    const m = await play(game, { content, daily: true });
    for (const w of ['landmark', 'parking', 'sparkle', 'market']) await m.move(['grow', w]);
    expect(m.result).toEqual({ winners: [], label: 'Scored 28 points' });
    expect((await m.view(0)).samples).toEqual(['marketing']);
    expect(await m.entries()).toMatchObject([{ board: 'today', value: 28 }]);
  });

  it('lets the bot finish', async () => {
    const m = await play(game, { daily: false });
    await m.autoplay();
    expect(m.result?.winners).toEqual([0]);
  });
});
