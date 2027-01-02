import { describe, expect, it } from 'vitest';
import { play } from 'zolvery/test';
import { game } from './game';
import { courseOf, LAYOUT, race, SPACES } from './race';
import summary from './summary';

/** Five coins a side. Coins not given wait outside. */
async function arranged(mine: number[], theirs: number[], dice: number[], seats = 2) {
  const m = await play(game, { seats, settings: { coins: '5' } });
  const fill = (l: number[]) => Array.from({ length: 5 }, (_, i) => l[i] ?? -1);
  Object.assign(m.state, { at: [...fill(mine), ...fill(theirs)], turn: 0, dice, passed: [] });
  m.match.turn = [0];
  return m;
}

describe('tibetan sho', () => {
  it('keeps the spaces of the spiral apart', () => {
    const at = LAYOUT.at;
    expect(at).toHaveLength(SPACES + 3);
    for (let i = 0; i < at.length; i++)
      for (let j = i + 1; j < at.length; j++)
        expect(Math.hypot(at[i][0] - at[j][0], at[i][1] - at[j][1])).toBeGreaterThan(0.95);
  });

  it('counts the first space as one', async () => {
    const m = await arranged([], [], [2, 3]);
    await m.move(['move', [0, 5, 0]]);
    expect(m.state.at[0]).toBe(4);
    expect(m.state.turn).toBe(1);
  });

  it('stacks coins for another roll and moves them together', async () => {
    const m = await arranged([8, 4], [], [1, 3]);
    await m.move(['move', [1, 4, 0]]);
    expect(m.state.turn).toBe(0);
    m.state.dice = [3, 3];
    expect(await m.refused(['move', [1, 6, 0]])).toMatch(/can't move/);
    await m.move(['move', [0, 6, 1]]);
    expect(m.state.at.slice(0, 2)).toEqual([14, 14]);
  });

  it('flattens a stack its size or smaller', async () => {
    const m = await arranged([4, 4], [10, 10], [3, 3]);
    await m.move(['move', [0, 6, 1]]);
    expect(m.state.at.slice(5, 7)).toEqual([-1, -1]);
    expect(m.state.turn).toBe(0);
  });

  it("can't land on a larger stack", async () => {
    const m = await arranged([4], [10, 10], [3, 3]);
    expect(await m.refused(['move', [0, 6, 0]])).toMatch(/can't move/);
  });

  it('never stacks every coin', () => {
    const c = courseOf(5);
    const at = [9, 9, 9, 9, 5, -1, -1, -1, -1, -1];
    expect(c.try(at, 4, 4)).toBeNull();
  });

  it('takes a capture', async () => {
    const m = await arranged([10, 10, 2], [16, 16], [3, 3]);
    expect(await m.bot(0, 'hard')).toEqual(['move', [0, 6, 1]]);
  });

  it('brings coins home with any roll that reaches the end', async () => {
    const m = await arranged([SPACES, SPACES, SPACES, 34, 34], [], [6, 6]);
    await m.move(['move', [3, 12, 1]]);
    expect(m.result).toEqual({ winners: [0] });
    expect(await m.entries()).toMatchObject([{ board: 'wins', seat: 0 }]);
    expect((await m.summary(summary))?.scores).toEqual([5, 0]);
  });

  it('lets partners share coins and win together', async () => {
    const m = await arranged([SPACES, SPACES, SPACES, SPACES, 30], [3], [4, 4], 4);
    expect(m.state.at).toHaveLength(10);
    Object.assign(m.state, { turn: 2 });
    m.match.turn = [2];
    expect(race.seat(m.state, 0)).toBe(0);
    await m.move(['move', [4, 8, 0]]);
    expect(m.result).toEqual({ winners: [0, 2] });
    expect((await m.summary(summary))?.scores).toEqual([5, 0, 5, 0]);
  });

  it('finds a move with nine coins each', async () => {
    const m = await play(game, { seats: 2, settings: { coins: '9' } });
    m.state.at = [3, 6, 6, 9, 12, 15, 20, -1, -1, 5, 8, 11, 11, 14, 18, 22, 25, -1];
    Object.assign(m.state, { turn: 0, dice: [2, 4] });
    m.match.turn = [0];
    await m.move((await m.bot(0, 'hard'))!);
    expect(m.state.plies).toBe(1);
  });
});
