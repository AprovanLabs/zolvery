import { describe, expect, it } from 'vitest';
import { gameData, play } from 'zolvery/test';
import { game } from './game';
import { fill, type Grid, readGrid } from './grid';

const content: Grid = {
  kind: 'country',
  title: 'Test',
  rows: ['R1', 'R2', 'R3'],
  cols: ['C1', 'C2', 'C3'],
  answers: [
    'France',
    'Spain',
    'Italy',
    'Peru',
    'Chile',
    'Japan',
    'China',
    'Kenya',
    'Egypt',
    'Norway|Norge',
  ],
  cells: [[0, 1], [1], [2], [3], [4], [5], [6], [7], [8]],
  also: [[], [], [9], [], [], [], [], [], []],
};
const g = (cell: number, text: string) =>
  ['guess', { cell, text }] as ['guess', { cell: number; text: string }];

describe('fits both', () => {
  it('holds grids that can all be filled', () => {
    const all = Object.values(gameData<Grid>());
    expect(all.length).toBeGreaterThanOrEqual(150);
    for (let i = 0; i < all.length; i += 9) {
      const grid = readGrid(all[i]);
      expect(fill(grid.cells)).not.toBeNull();
      for (const c of grid.cells) expect(c.length).toBeGreaterThanOrEqual(2);
    }
  });

  it('moves answers around to fill a grid', () => {
    expect(fill(content.cells)?.slice(0, 2)).toEqual([0, 1]);
    expect(fill([[1, 0], [1]])).toEqual([0, 1]);
    expect(fill([[1], [1]])).toBeNull();
  });

  it('loads the chosen topic', async () => {
    const m = await play(game, { daily: false, settings: { topic: 'elements' } });
    expect(m.state.grid.kind).toBe('element');
  });

  it('checks guesses and hides answers', async () => {
    const m = await play(game, { content, daily: true });
    expect(JSON.stringify(await m.view(0))).not.toContain('France');
    expect(await m.refused(g(9, 'France'))).toMatch(/square/);
    expect(await m.refused(g(0, 'Atlantis'))).toMatch(/isn't a country/);
    expect(m.state.misses).toHaveLength(0);
    await m.move(g(0, 'frnace'));
    expect((await m.view(0)).filled[0]).toBe('France');
    expect(await m.refused(g(1, 'France'))).toMatch(/already on/);
    await m.move(g(2, 'norge'));
    await m.move(g(1, 'Peru'));
    expect(await m.refused(g(1, 'Peru'))).toMatch(/already tried/);
    for (const c of [4, 5, 6]) await m.move(g(c, 'Peru'));
    expect(m.result).toEqual({ winners: [], label: 'Filled 2 of 9' });
    expect((await m.view(0)).shown?.[1]).toBe('Spain');
    expect(await m.entries()).toMatchObject([{ board: 'today', value: 2 }]);
  });

  it('rejects bad content and lets the bot finish', async () => {
    await expect(play(game, { content: { kind: 'x' } })).rejects.toThrow();
    const m = await play(game, { daily: true });
    await m.autoplay();
    expect(m.result?.label).toBe('Filled 9 of 9');
  });
});
