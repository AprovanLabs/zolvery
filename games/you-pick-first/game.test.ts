import { describe, expect, it } from 'vitest';
import { play } from 'zolvery/test';
import { game } from './game';
import { ROUNDS, type State, SUPPLY, score, splits } from './rules';
import summary from './summary';

async function at(s: Partial<State> = {}) {
  const m = await play(game);
  Object.assign(m.state, { draw: [0, 1, 2, 3], ...s });
  return m;
}
const cut = (at: unknown) => ['split', at] as ['split', any];
const take = (p: unknown) => ['take', p] as ['take', any];
const sum = (l: number[]) => l.reduce((a, b) => a + b, 0);

describe('you pick first', () => {
  it('shows this split and the next', async () => {
    const m = await play(game);
    expect(m.state.draw).toHaveLength(4);
    expect(m.state.next).toHaveLength(4);
    expect(sum(m.state.bag)).toBe(sum(SUPPLY) - 8);
    expect(m.manifest.shared).toBe(true);
    expect((await m.summary(summary))?.note).toBe('Split 1 of 8');
  });

  it('gives the picked pile away and keeps the other', async () => {
    const m = await at();
    const next = m.state.next;
    await m.move(cut([3]));
    expect(m.state.piles).toEqual([[3], [0, 1, 2]]);
    expect(m.turn).toEqual([1]);
    await m.move(take(1));
    expect(m.state.held).toEqual([
      [0, 0, 0, 1],
      [1, 1, 1, 0],
    ]);
    expect(m.state.draw).toEqual(next);
    expect(m.turn).toEqual([1]);
  });

  it('refuses bad moves', async () => {
    const m = await at();
    expect(await m.refused(take(0))).toMatch(/Wait/);
    expect(await m.refused(cut([]))).toMatch(/at least one/);
    expect(await m.refused(cut([0, 1, 2, 3]))).toMatch(/at least one/);
    for (const bad of [null, 2, [1, 1], [4], ['1']])
      expect(await m.refused(cut(bad))).toMatch(/Choose/);
    await m.move(cut([0, 1]));
    expect(await m.refused(cut([0]))).toMatch(/already/);
    expect(await m.refused(take(2))).toMatch(/one of/);
  });

  it('scores every full set', () => {
    expect(score([1, 2, 3, 4])).toBe(0);
    expect(score([2, 3, 4, 5])).toBe(28);
    expect(score([5, 6, 0, 0])).toBe(16);
  });

  it('lists each different split once', () => {
    expect(splits([1, 1, 1, 1])).toHaveLength(2);
    expect(splits([0, 1, 2, 3])).toHaveLength(7);
  });

  it('ends after eight splits', async () => {
    const end = { round: ROUNDS - 2, next: [1, 1, 2, 2] };
    const finish = async (m: Awaited<ReturnType<typeof at>>) => {
      for (let i = 0; i < 2; i++) {
        await m.move(cut([3]));
        await m.move(take(1));
      }
    };
    const m = await at({
      ...end,
      held: [
        [0, 0, 0, 4],
        [0, 0, 0, 0],
      ],
    });
    await finish(m);
    expect(m.result).toEqual({ winners: [0] });
    expect(await m.entries()).toMatchObject([{ board: 'wins', seat: 0, value: 1 }]);
    const n = await at(end);
    await finish(n);
    expect(n.result).toEqual({ winners: [] });
  });

  it('takes the pile that scores', async () => {
    const m = await at({
      held: [
        [0, 0, 0, 0],
        [0, 0, 0, 4],
      ],
      draw: [2, 2, 3, 3],
    });
    await m.move(cut([2, 3]));
    for (const level of ['easy', 'medium', 'hard'] as const)
      expect(await m.bot(1, level)).toEqual(take(0));
  });

  it('finishes at every strength', async () => {
    for (const level of ['easy', 'medium', 'hard'] as const) {
      const m = await play(game, { seats: [level, 'medium'] });
      await m.autoplay(level);
      expect(m.state.round).toBe(ROUNDS);
      expect(sum(m.state.held[0]) + sum(m.state.held[1])).toBe(32);
      expect(m.result).not.toBeNull();
    }
  });
});
