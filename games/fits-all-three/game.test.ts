import { describe, expect, it } from 'vitest';
import { play } from 'zolvery/test';
import { GAMES, game, puzzles } from './game';
import { parse, parseRound, ROUNDS } from './rounds';

const content = [
  'moon: moonlight, moonwalk, full moon',
  'fire: firefly, campfire, fireplace',
  'snow: snowflake, snowplow, snowman',
  'door: doorknob, trapdoor, doormat',
  'cake: cupcake, pancake, birthday cake',
].join('; ');

describe('fits all three', () => {
  it('reads which side each clue goes on', () => {
    expect(parseRound('moon: moonlight, full moon, honeymoon').clues).toEqual([
      { word: 'light', before: false, spaced: false },
      { word: 'full', before: true, spaced: true },
      { word: 'honey', before: true, spaced: false },
    ]);
  });

  it('holds games of five different answers', () => {
    expect(GAMES).toBeGreaterThanOrEqual(60);
    for (let g = 0; g < GAMES; g++) {
      const rounds = Array.from({ length: ROUNDS }, (_, k) =>
        parseRound(puzzles.get('medium', g * ROUNDS + k)),
      );
      expect(new Set(rounds.map((r) => r.answer)).size).toBe(ROUNDS);
    }
  });

  it('gives a letter for each miss or hint', async () => {
    const m = await play(game, { content, daily: true });
    expect(JSON.stringify(await m.view(0))).not.toContain('moon');
    expect(await m.refused(['guess', 'sun'])).toMatch(/4 letters/);
    expect(await m.refused(['next'])).toMatch(/Finish/);
    await m.move(['guess', 'star']);
    expect((await m.view(0)).start).toBe('m');
    expect(await m.refused(['guess', 'star'])).toMatch(/already/);
    await m.move(['hint']);
    expect((await m.view(0)).start).toBe('mo');
    expect(await m.refused(['hint'])).toMatch(/No hints/);
    await m.move(['guess', 'moon']);
    expect((await m.view(0)).done[0]).toMatchObject({ answer: 'moon', points: 1 });
    expect(await m.refused(['guess', 'moon'])).toMatch(/over/);
  });

  it('ends after five rounds and ranks the score', async () => {
    const m = await play(game, { content, daily: true });
    for (const w of ['star', 'lamp', 'bulb']) await m.move(['guess', w]);
    await m.move(['next']);
    await m.move(['skip']);
    for (const r of parse(content).slice(2)) {
      await m.move(['next']);
      await m.move(['guess', r.answer]);
    }
    expect(m.result).toEqual({ winners: [0], label: 'Scored 9 of 15' });
    expect(await m.entries()).toMatchObject([{ board: 'today', value: 9 }]);
  });

  it('rejects bad content and lets the bot finish', async () => {
    await expect(play(game, { content: 'moon: moonlight', daily: true })).rejects.toThrow();
    const m = await play(game, { daily: false });
    await m.autoplay();
    expect(m.result?.label).toBe('Scored 15 of 15');
  });
});
