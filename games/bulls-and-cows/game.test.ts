import { describe, expect, it } from 'vitest';
import { play } from 'zolvery/test';
import { isCode, ruledOut, score } from './code';
import { game } from './game';

describe('bulls and cows', () => {
  it('counts bulls and cows', () => {
    expect(score('1234', '1234')).toEqual({ code: '1234', bulls: 4, cows: 0 });
    expect(score('1243', '1234')).toEqual({ code: '1243', bulls: 2, cows: 2 });
    expect(score('5678', '1234')).toEqual({ code: '5678', bulls: 0, cows: 0 });
    expect([...ruledOut([score('5678', '1234'), score('1290', '1234')])]).toEqual([
      '5',
      '6',
      '7',
      '8',
    ]);
  });

  it('hides the code and refuses bad guesses', async () => {
    const m = await play(game, { content: '4071' });
    expect((await m.view(0)).secret).toBeNull();
    expect(await m.refused(['guess', '12'])).toMatch(/four digits/);
    expect(await m.refused(['guess', '1123'])).toMatch(/different/);
    await m.refused(['guess', 1234]);
    await m.move(['guess', '1234']);
    expect(await m.refused(['guess', '1234'])).toMatch(/already/);
    await expect(play(game, { content: '1111' })).rejects.toThrow(/four different/);
  });

  it('ranks a cracked daily code', async () => {
    const m = await play(game, { content: '4071', daily: true });
    await m.move(['guess', '4017']);
    await m.move(['guess', '4071']);
    expect(m.result).toEqual({ winners: [0], label: 'Cracked in 2 guesses' });
    expect((await m.view(0)).secret).toBe('4071');
    expect(await m.entries()).toMatchObject([{ board: 'today' }]);
  });

  it('ends after eight misses', async () => {
    const m = await play(game, { content: '0123' });
    for (const g of ['4567', '4568', '4569', '4578', '4579', '4589', '4678', '4679'])
      await m.move(['guess', g]);
    expect(m.result).toEqual({ winners: [], label: 'Out of guesses' });
    expect((await m.view(0)).secret).toBe('0123');
  });

  it('lets the bot crack a practice code', async () => {
    const m = await play(game, { daily: false });
    expect(isCode(m.state.secret)).toBe(true);
    await m.autoplay();
    expect(m.result?.winners).toEqual([0]);
    expect(await m.entries()).toEqual([]);
  });
});
