import { describe, expect, it } from 'vitest';
import { play } from 'zolvery/test';
import { game } from './game';
import { PRIZES, TOTAL, TRICKS, toPlay } from './rules';
import summary from './summary';

const sum = (list: number[]) => list.reduce((a, b) => a + b, 0);

/** A match with the given hands and the prizes still to come. */
async function at(a: number[], b: number[], prizes: number[], length = 'one') {
  const m = await play(game, { settings: { length } });
  const gone = TRICKS - prizes.length;
  m.state.hands = [a, b];
  m.state.prizes = [...Array<number>(gone).fill(0), ...prizes];
  m.state.done = Array.from({ length: gone }, () => ({
    leader: 0,
    cards: [2, 1] as [number, number],
    winner: 0,
    prize: 0,
  }));
  return m;
}

describe('dear victory', () => {
  it('deals two equal hands face up', async () => {
    const m = await play(game);
    const [a, b] = m.state.hands;
    expect(a).toHaveLength(10);
    expect(new Set([...a, ...b]).size).toBe(20);
    expect(sum(a)).toBe(sum(b));
    expect(m.state.prizes.slice().sort((x, y) => x - y)).toEqual(PRIZES);
    expect(TOTAL % 2).toBe(1);
    expect(m.turn).toEqual([0]);
    expect((await m.view(1)).hands).toEqual(m.state.hands);
  });

  it('pays the winner and gives the winning card to the loser', async () => {
    const m = await at([3, 10, 15], [5, 12, 18], [4, 2, 6]);
    await m.move(['play', 10]);
    expect(m.turn).toEqual([1]);
    await m.move(['play', 12]);
    expect(m.state.taken).toEqual([0, 4]);
    expect(m.state.hands).toEqual([
      [3, 12, 15],
      [5, 18],
    ]);
    expect(m.turn).toEqual([1]);
    expect(await m.summary(summary)).toMatchObject({ scores: [0, 4], note: 'Trick 9 of 10' });

    await m.move(['play', 18]);
    await m.move(['play', 3]);
    expect(m.state.taken).toEqual([0, 6]);
    expect(m.state.hands).toEqual([[12, 15, 18], [5]]);
    expect(m.turn).toEqual([0]);
  });

  it('refuses bad moves', async () => {
    const m = await at([3, 10], [5, 12], [4, 2]);
    expect(await m.refused(['play', 5])).toMatch(/hand/);
    expect(await m.refused(['play', '3'])).toMatch(/hand/);
    expect(await m.refused(['play', 5], 1)).toMatch(/turn/);
  });

  it('ends with the higher total', async () => {
    const m = await at([10], [5], [4]);
    await m.move(['play', 10]);
    await m.move(['play', 5]);
    expect(m.result).toEqual({ winners: [0] });
    expect(await m.entries()).toMatchObject([{ board: 'wins', seat: 0, value: 1 }]);
  });

  it('swaps the first lead in a second round and allows a draw', async () => {
    const m = await at([10], [5], [4], 'two');
    await m.move(['play', 10]);
    await m.move(['play', 5]);
    expect(m.result).toBeNull();
    expect(m.state.round).toBe(1);
    expect(m.state.scores).toEqual([4, 0]);
    expect(m.state.before?.done).toHaveLength(TRICKS);
    expect(m.state.hands[0]).toHaveLength(10);
    expect(m.turn).toEqual([1]);

    m.state.hands = [[5], [10]];
    m.state.prizes = [...Array<number>(9).fill(0), 4];
    m.state.done = m.state.before!.done.slice(0, 9);
    await m.move(['play', 10]);
    await m.move(['play', 5]);
    expect(m.result).toEqual({ winners: [] });
  });

  it('finishes at every strength', async () => {
    for (const level of ['easy', 'medium'] as const) {
      const m = await play(game, { seats: [level, 'easy'] });
      await m.autoplay(level);
      expect(sum(m.state.scores)).toBe(TOTAL);
      expect(m.result?.winners).toHaveLength(1);
    }
  });

  it('plays the opening at full strength', async () => {
    const m = await play(game);
    await m.move((await m.bot(0, 'hard'))!);
    await m.move((await m.bot(toPlay(m.state), 'hard'))!);
    expect(m.state.done).toHaveLength(1);
  });

  it('gives up a small prize to keep the top card for a big one', async () => {
    const m = await at([2, 8], [1, 20], [1, 7]);
    await m.move(['play', 8]);
    expect(await m.bot(1, 'hard')).toEqual(['play', 1]);
    const n = await at([2, 8], [1, 20], [7, 1]);
    await n.move(['play', 8]);
    expect(await n.bot(1, 'hard')).toEqual(['play', 20]);
  });
});
