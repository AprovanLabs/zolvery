import { describe, expect, it } from 'vitest';
import { play } from 'zolvery/test';
import { game } from './game';
import { bank, kin, PAIRS, SIZE, total } from './links';

const shape = (board: number[]) => {
  const count = new Map<number, number>();
  for (const w of board) count.set(bank().group[w], (count.get(bank().group[w]) ?? 0) + 1);
  return [...count.values()].sort().reverse();
};

describe('link a few', () => {
  it('has many short, distinct words in many groups', () => {
    const { words, groups } = bank();
    expect(words.length).toBeGreaterThanOrEqual(800);
    expect(groups.length).toBeGreaterThanOrEqual(SIZE);
    expect(new Set(words).size).toBe(words.length);
    expect(words.filter((w) => !/^[a-z]{3,10}$/.test(w))).toEqual([]);
  });

  it('deals a mix of groups with a few pairs', async () => {
    for (const seed of ['a', 'b', 'c', 'd']) {
      const m = await play(game, { seed, settings: { players: 8 } });
      const seen: number[] = [];
      for (let t = 0; t < 8; t++) {
        const board = m.state.board;
        expect(board).toHaveLength(SIZE);
        expect(shape(board)).toEqual([...Array(PAIRS).fill(2), ...Array(SIZE - 2 * PAIRS).fill(1)]);
        const words = board.map((w) => bank().words[w]);
        expect(words.filter((a, i) => words.some((b, j) => j > i && kin(a, b)))).toEqual([]);
        expect(board.filter((w) => seen.includes(w))).toEqual([]);
        const picks = [t, t + 1, t + 2, t + 3];
        await m.move(['link', picks]);
        await m.move(['guess', picks]);
        seen.push(...picks.map((c) => board[c]));
        if (t < 7) {
          await m.move(['next']);
          expect(m.state.board.filter((w, i) => w === board[i])).toHaveLength(SIZE - 4);
        }
      }
    }
  });

  it('scores found words and a bonus for all of them', async () => {
    const m = await play(game);
    const round = async (picks: number[], guesses: number[]) => {
      await m.move(['link', picks]);
      await m.move(['guess', guesses]);
      await m.move(['next']);
      return total(m.state);
    };
    expect(await round([0, 1], [1, 0])).toBe(3);
    expect(await round([0, 1, 2], [0, 1, 2])).toBe(9);
    expect(await round([0, 1, 2, 3], [0, 1, 2, 3])).toBe(19);
    expect(await round([0, 1, 2, 3], [0, 1, 2, 5])).toBe(22);
    expect(await round([0, 1], [4, 5])).toBe(22);
    await m.move(['link', [6, 7]]);
    await m.move(['guess', [6, 7]]);
    expect(m.result).toEqual({ winners: [0], label: 'Target reached with 25 points' });
  });

  it('plays once around for larger groups', async () => {
    const m = await play(game, { settings: { players: 7 } });
    expect(m.state.turns).toBe(7);
    expect(m.state.target).toBe(28);
    for (let t = 0; t < 7; t++) {
      if (t) await m.move(['next']);
      await m.move(['link', [0, 1]]);
      await m.move(['guess', [0, 2]]);
    }
    expect(m.result).toEqual({ winners: [], label: '7 points, 21 short of the target' });
  });

  it('refuses bad choices', async () => {
    const m = await play(game);
    expect(await m.refused(['guess', [0, 1]])).toMatch(/clue/);
    expect(await m.refused(['next'])).toMatch(/Finish/);
    expect(await m.refused(['link', [0]])).toMatch(/2 to 4/);
    expect(await m.refused(['link', [0, 1, 2, 3, 4]])).toMatch(/2 to 4/);
    expect(await m.refused(['link', null])).toMatch(/2 to 4/);
    expect(await m.refused(['link', [1, 1]])).toMatch(/different/);
    expect(await m.refused(['link', [1, 12]])).toMatch(/board/);
    await m.move(['link', [0, 1, 2]]);
    expect(await m.refused(['link', [0, 1]])).toMatch(/already/);
    expect(await m.refused(['guess', [0, 1]])).toMatch(/3 words/);
  });

  it('plays itself to the end', async () => {
    const m = await play(game);
    await m.autoplay();
    expect(m.state.played).toHaveLength(6);
  });
});
