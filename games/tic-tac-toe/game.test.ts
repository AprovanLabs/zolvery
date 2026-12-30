import { describe, expect, it } from 'vitest';
import { play } from 'zolvery/test';
import { game } from './game';

const DRAW = [0, 1, 2, 4, 3, 5, 7, 6, 8];

async function after(cells: number[], tie = 'end') {
  const m = await play(game, { settings: { tie } });
  for (const c of cells) await m.move(['mark', c]);
  return m;
}

describe('tic-tac-toe', () => {
  it('alternates and refuses taken or invalid cells', async () => {
    const m = await after([4]);
    expect(m.turn).toEqual([1]);
    expect(await m.refused(['mark', 4])).toMatch(/taken/);
    expect(await m.refused(['mark', 9])).toMatch(/cell/);
    expect(await m.refused(['mark', 0], 0)).toMatch(/turn/);
  });

  it('records the earliest of two lines', async () => {
    // X holds 1, 2, 3, 6 and completes the top row and left column with 0.
    const m = await after([1, 4, 2, 5, 3, 7, 6, 8, 0]);
    expect(m.state.line).toEqual([0, 1, 2]);
    expect(m.result).toEqual({ winners: [0] });
    expect(await m.entries()).toMatchObject([{ value: 1 }, { value: 0 }]);
  });

  it('ends or clears on a tie', async () => {
    expect((await after(DRAW)).result).toEqual({ winners: [] });
    const m = await after(DRAW, 'restart');
    expect(m.result).toBeNull();
    expect(m.state.cells.every((c) => c === null)).toBe(true);
    expect(m.turn).toEqual([1]);
  });

  it('plays at each strength', async () => {
    const m = await after([0, 4, 1]);
    expect(await m.bot(1, 'medium')).toEqual(['mark', 2]);
    const w = await after([0, 3, 1, 4]);
    expect(await w.bot(0, 'easy')).toEqual(['mark', 2]);
    for (const seed of ['a', 'b', 'c']) {
      const g = await play(game, { seed, seats: [null, 'hard'] });
      await g.autoplay('hard');
      expect(g.result).toEqual({ winners: [] });
    }
  });
});
