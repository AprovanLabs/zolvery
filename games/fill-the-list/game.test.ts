import { describe, expect, it } from 'vitest';
import { gameData, play } from 'zolvery/test';
import { game } from './game';
import { judge, type List, readList } from './list';

const content: List = {
  title: 'Planets',
  topic: 'Space',
  ranked: true,
  items: ['Mercury', 'Venus', 'Earth|Terra', 'Mars', 'Jupiter'],
  facts: ['1st', '2nd', '3rd', '4th', '5th'],
  close: ['Saturn'],
  others: 'Pluto',
};

describe('fill the list', () => {
  it('holds sound lists', () => {
    const all = Object.values(gameData<List>());
    expect(all.length).toBeGreaterThanOrEqual(120);
    for (const l of all.filter((_, i) => i % 6 === 0)) {
      readList(l);
      expect(judge(l, l.items[0].split('|')[0], [])).toEqual({ kind: 'hit', i: 0 });
    }
  });

  it('reads shared and decorated names', () => {
    const l: List = {
      title: 't',
      topic: 't',
      items: ['John Adams|Adams', 'John Quincy Adams|Adams', 'Nile', 'Ob', 'Volga'],
    };
    expect(judge(l, 'adams', [0])).toEqual({ kind: 'hit', i: 1 });
    expect(judge(l, 'Nile River', [])).toEqual({ kind: 'hit', i: 2 });
  });

  it('fills rows, forgives near misses, and ends on three misses', async () => {
    const m = await play(game, { content, daily: true });
    expect(JSON.stringify(await m.view(0))).not.toContain('Jupiter');
    expect(await m.refused(['guess', 5])).toMatch(/Type/);
    await m.move(['guess', 'terra']);
    expect((await m.view(0)).rows[2]).toEqual({ name: 'Earth', fact: '3rd', found: true });
    expect(await m.refused(['guess', 'earth'])).toMatch(/already/);
    await m.move(['guess', 'Saturn']);
    expect(m.state.misses).toHaveLength(0);
    await m.move(['guess', 'Pluto']);
    expect(await m.refused(['guess', 'pluto'])).toMatch(/already tried/);
    await m.move(['guess', 'Vulcan']);
    await m.move(['guess', 'Nibiru']);
    expect(m.result).toEqual({ winners: [], label: 'Named 1 of 5' });
    expect((await m.view(0)).rows[4].name).toBe('Jupiter');
    expect(await m.entries()).toMatchObject([{ board: 'today', value: 1 }]);
  });

  it('rejects bad content and lets the bot finish', async () => {
    await expect(play(game, { content: { title: 'x' } })).rejects.toThrow();
    const m = await play(game, { daily: false });
    await m.autoplay();
    expect(m.result?.winners).toEqual([0]);
  });
});
