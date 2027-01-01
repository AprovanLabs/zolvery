import { describe, expect, it } from 'vitest';
import { play } from 'zolvery/test';
import { game } from './game';
import { expected } from './odds';
import { diceFor, ways } from './rules';
import summary from './summary';

describe('shut the box', () => {
  it('finds the tiles that make a roll', () => {
    expect(ways([1, 2, 3, 4, 5, 6, 7, 8, 9], 9)).toContainEqual([4, 5]);
    expect(ways([1, 2, 3], 7)).toEqual([]);
    expect(diceFor([1, 5])).toBe(1);
    expect(diceFor([7])).toBe(2);
    expect(expected(0)).toBe(0);
    expect(expected(511)).toBeCloseTo(11, 0);
  });

  it('refuses bad moves', async () => {
    const m = await play(game);
    await m.refused(['shut', [3]]);
    await m.move(['roll']);
    await m.refused(['roll']);
    m.state.dice = [3, 4];
    await m.refused(['shut', []]);
    await m.refused(['shut', [8]]);
    await m.refused(['shut', [3, 3, 1]]);
    await m.refused(['shut', 'x']);
    await m.move(['shut', [3, 4]]);
    expect(m.state.open).not.toContain(3);
    m.state.dice = [3, 4];
    await m.refused(['shut', [3, 4]]);
  });

  it('scores the tiles left and passes the turn', async () => {
    const m = await play(game, { seats: 2, settings: { rounds: '1' } });
    expect((await m.summary(summary))?.note).toBe('Round 1 of 1');
    m.state.open = [8, 9];
    while (!m.state.turns) {
      await m.move(['roll']);
      if (m.state.dice.length) await m.move(['shut', [m.state.dice[0] + m.state.dice[1]]]);
    }
    expect(m.state.last!.points).toBeGreaterThanOrEqual(8);
    expect(m.state.tally.scores[0]).toBe(m.state.last!.points);
    expect(m.turn).toEqual([1]);
    m.state.open = [5];
    m.state.dice = [5];
    await m.move(['shut', [5]]);
    expect(m.state.last!.points).toBe(0);
    expect(m.result?.winners).toEqual([1]);
  });

  it('gives the same daily rolls whatever is shut', async () => {
    const next = async (k: number) => {
      const m = await play(game, { seed: 'day', daily: true });
      while (!m.state.turns) {
        if (!m.state.dice.length) await m.move(['roll']);
        else {
          const all = ways(m.state.open, m.state.dice[0] + (m.state.dice[1] ?? 0));
          await m.move(['shut', all[k % all.length]]);
        }
      }
      await m.move(['roll']);
      return m.state.dice;
    };
    expect(await next(0)).toEqual(await next(3));
    const m = await play(game, { seed: 'day', daily: true });
    await m.autoplay('hard');
    expect(await m.entries()).toHaveLength(1);
  });

  it('plays sensibly on hard', async () => {
    const m = await play(game, { seats: 2 });
    m.state.dice = [4, 5];
    expect(await m.bot(0, 'hard')).toEqual(['shut', [9]]);
  });
});
