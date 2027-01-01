import { describe, expect, it } from 'vitest';
import { flood } from 'zolvery';
import { play } from 'zolvery/test';
import { game } from './game';

import { choices, FORECAST, g, growth, landing, left, OFFER, ROCK, ROCKS, TURNS } from './rules';
import summary from './summary';

const UP = 0;
const RIGHT = 2;
const DOWN = 4;
const LEFT = 6;
const FAR = 1;

async function at(cells: Record<number, number>, offer: number[], more = {}) {
  const m = await play(game);
  const board = g.fill(0);
  for (const [i, v] of Object.entries(cells)) board[Number(i)] = v;
  const scores = [1, 2].map((t) => board.filter((v) => v === t).length);
  Object.assign(m.state, { board, scores, offer, ...more });
  return m;
}

describe('gustgrove', () => {
  it('lays out the same meadow for both players', async () => {
    for (const seed of ['a', 'b', 'c', 'd']) {
      const { board, offer, forecast } = (await play(game, { seed })).state;
      expect(board.filter((v) => v === ROCK)).toHaveLength(ROCKS * 2);
      for (const i of g.cells) {
        const other = board[g.size - 1 - i];
        expect(other).toBe(board[i] === 1 ? 2 : board[i] === 2 ? 1 : board[i]);
      }
      const home = board.indexOf(1);
      expect(flood(g, home, (i) => board[i] !== ROCK)).toHaveLength(g.size - ROCKS * 2 - 1);
      expect(offer).toHaveLength(OFFER);
      expect(forecast).toHaveLength(FORECAST);
      for (const w of offer) expect(growth(board, 0, w)).toBe(1);
    }
  });

  it('carries seeds as far as the gust reaches', () => {
    const board = g.fill(0);
    board[28] = 1;
    expect(landing(board, 28, RIGHT)).toBe(29);
    expect(landing(board, 28, RIGHT + FAR)).toBe(30);
    expect(landing(board, 28, UP + FAR)).toBe(14);
    expect(landing(board, 28, LEFT)).toBe(-1);
    board[30] = ROCK;
    expect(landing(board, 28, RIGHT + FAR)).toBe(29);
    board[30] = 2;
    expect(landing(board, 28, RIGHT + FAR)).toBe(29);
    expect(landing(board, 21, UP + FAR)).toBe(7);
    expect(landing(board, 7, UP + FAR)).toBe(0);
  });

  it('grows a tree from each tree and refills the offer', async () => {
    const m = await at({ 28: 1, 35: 1, 10: 2 }, [UP, RIGHT + FAR, DOWN], {
      forecast: [LEFT, UP + FAR, DOWN + FAR],
    });
    await m.move(['blow', 1]);
    expect(m.state.scores).toEqual([4, 1]);
    expect(m.state.board[30]).toBe(1);
    expect(m.state.board[37]).toBe(1);
    expect(m.state.last?.flights).toEqual([
      [28, 30],
      [35, 37],
    ]);
    expect(m.state.offer).toEqual([UP, LEFT, DOWN]);
    expect(m.state.forecast.slice(0, 2)).toEqual([UP + FAR, DOWN + FAR]);
    expect(m.state.forecast).toHaveLength(FORECAST);
    expect(m.turn).toEqual([1]);
    expect([left(m.state, 0), left(m.state, 1)]).toEqual([6, 7]);
    expect(await m.summary(summary)).toMatchObject({ scores: [4, 1], note: 'Round 1 of 7' });
  });

  it('refuses bad moves and gusts that grow nothing', async () => {
    const m = await at({ 0: 1, 55: 2 }, [UP, LEFT, RIGHT]);
    expect(await m.refused(['blow', 0])).toMatch(/grows nothing/);
    expect(await m.refused(['blow', 3])).toMatch(/Pick/);
    expect(await m.refused(['blow', '2'])).toMatch(/Pick/);
    expect(await m.refused(['blow', 2], 1)).toMatch(/turn/);
  });

  it('lets any gust go when none grows a tree', async () => {
    const m = await at({ 0: 1, 55: 2 }, [UP, LEFT, UP + FAR]);
    expect(choices(m.state.board, 0, m.state.offer)).toEqual([0, 1, 2]);
    expect(await m.bot(0, 'hard')).toEqual(['blow', 0]);
    await m.move(['blow', 1]);
    expect(m.state.scores).toEqual([1, 1]);
    expect(m.turn).toEqual([1]);
  });

  it('ends after seven gusts each', async () => {
    const m = await at({ 28: 1, 10: 2 }, [RIGHT, UP, DOWN], {
      made: TURNS - 2,
      forecast: [LEFT],
      scores: [5, 5],
    });
    await m.move(['blow', 0]);
    expect(m.result).toBeNull();
    expect(m.state.forecast).toEqual([]);
    await m.move(['blow', 1]);
    expect(m.result).toEqual({ winners: [] });

    const w = await at({ 28: 1, 10: 2 }, [RIGHT, UP, DOWN], {
      made: TURNS - 2,
      forecast: [LEFT],
      scores: [6, 4],
    });
    await w.move(['blow', 0]);
    await w.move(['blow', 0]);
    expect(w.result).toEqual({ winners: [0] });
    expect(await w.entries()).toMatchObject([{ board: 'wins', seat: 0, value: 1 }]);
  });

  it('finishes at every strength', async () => {
    for (const level of ['easy', 'medium', 'hard'] as const) {
      const m = await play(game, { seats: [level, 'easy'] });
      await m.autoplay(level);
      expect(m.result).not.toBeNull();
      expect(m.state.made).toBe(TURNS);
    }
  });

  it('takes the winning gust at the end', async () => {
    const m = await at({ 10: 2, 17: 2, 50: 1 }, [UP, RIGHT, LEFT], {
      made: TURNS - 2,
      forecast: [DOWN],
      scores: [4, 2],
    });
    await m.move(['blow', 0]);
    for (const level of ['medium', 'hard'] as const) {
      const move = await m.bot(1, level);
      expect(move?.[1]).not.toBe(0);
    }
  });
});
