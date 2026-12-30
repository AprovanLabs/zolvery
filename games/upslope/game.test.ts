import { describe, expect, it } from 'vitest';
import { play } from 'zolvery/test';
import { game } from './game';

async function at(stacks: number[][], taken: number[][] = [[], []], scores = [0, 0]) {
  const m = await play(game);
  Object.assign(m.state, { stacks, taken, scores });
  return m;
}

/** Eighteen tiles already taken. */
const late = () => [Array(9).fill(5), Array(9).fill(5)];

describe('upslope', () => {
  it('deals two of each number into five stacks', async () => {
    const m = await play(game);
    expect(m.state.stacks.map((s) => s.length)).toEqual([4, 4, 4, 4, 4]);
    const all = m.state.stacks.flat().sort((a, b) => a - b);
    expect(all).toEqual(Array.from({ length: 20 }, (_, i) => Math.floor(i / 2) + 1));
    expect(m.manifest.shared).toBe(true);
  });

  it('scores the first tile and every step up', async () => {
    const m = await at([[9, 7, 4], [1, 2, 3], [], [], []]);
    await m.move(['take', 0]);
    expect(m.turn).toEqual([1]);
    expect(m.state.stacks[0]).toEqual([9, 7]);
    await m.move(['take', 1]);
    await m.move(['take', 0]);
    await m.move(['take', 1]);
    await m.move(['take', 0]);
    expect(m.state.scores).toEqual([20, 3]);
    expect(m.state.taken[0]).toEqual([4, 7, 9]);
  });

  it('scores nothing for an equal or lower tile and climbs from there', async () => {
    const m = await at([[5, 2, 6], [1, 1, 1], [], [], []], [[6], [1]]);
    await m.move(['take', 0]);
    expect(m.state.scores[0]).toBe(0);
    await m.move(['take', 1]);
    await m.move(['take', 0]);
    expect(m.state.scores[0]).toBe(0);
    await m.move(['take', 1]);
    await m.move(['take', 0]);
    expect(m.state.scores).toEqual([5, 0]);
  });

  it('refuses bad moves', async () => {
    const m = await at([[1], [], [2], [3], [4]]);
    expect(await m.refused(['take', 1])).toMatch(/empty/);
    expect(await m.refused(['take', 5])).toMatch(/Pick/);
    expect(await m.refused(['take', '0'])).toMatch(/Pick/);
    expect(await m.refused(['take', 0.5])).toMatch(/Pick/);
    expect(await m.refused(['take', 0], 1)).toMatch(/turn/);
  });

  it('ends when the tiles run out', async () => {
    const m = await at([[8, 9], [], [], [], []], late(), [30, 30]);
    await m.move(['take', 0]);
    expect(m.result).toBeNull();
    await m.move(['take', 0]);
    expect(m.result).toEqual({ winners: [0] });
    expect(await m.entries()).toMatchObject([{ board: 'wins', seat: 0, value: 1 }]);

    const d = await at([[8, 9], [], [], [], []], late(), [30, 31]);
    await d.move(['take', 0]);
    await d.move(['take', 0]);
    expect(d.result).toEqual({ winners: [] });
  });

  it('finishes at every strength', async () => {
    for (const level of ['easy', 'medium', 'hard'] as const) {
      const m = await play(game, { seats: [level, 'easy'] });
      await m.autoplay(level);
      expect(m.state.taken[0]).toHaveLength(10);
      expect(m.state.taken[1]).toHaveLength(10);
    }
  });

  it('sees past the biggest tile', async () => {
    // Taking 7 uncovers 10 for the other side. Taking 6 leaves only the 7.
    const m = await at([[10, 7], [6], [2, 1], [], []], [Array(8).fill(5), Array(8).fill(5)]);
    expect(await m.bot(0, 'hard')).toEqual(['take', 1]);
  });
});
