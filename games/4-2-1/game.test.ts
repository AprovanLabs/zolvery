import { describe, expect, it } from 'vitest';
import { play } from 'zolvery/test';
import { game } from './game';
import { HANDS } from './odds';
import { rankOf, read, standing } from './rules';
import summary from './summary';

const set = (m: any, dice: number[], rolls = 1) => {
  m.state.turn.dice = dice;
  m.state.turn.kept = [false, false, false];
  m.state.turn.rolls = rolls;
};

describe('4-2-1', () => {
  it('ranks and values rolls', () => {
    const order = [
      [4, 2, 1],
      [1, 1, 1],
      [1, 1, 6],
      [6, 6, 6],
      [1, 1, 5],
      [2, 2, 2],
      [6, 5, 4],
      [3, 2, 1],
      [6, 6, 5],
      [2, 2, 1],
    ];
    for (let i = 1; i < order.length; i++)
      expect(rankOf(order[i - 1])).toBeGreaterThan(rankOf(order[i]));
    expect(order.map((d) => read(d).worth)).toEqual([8, 7, 6, 6, 5, 2, 2, 2, 1, 1]);
    expect(HANDS).toHaveLength(56);
  });

  it('breaks ties by fewer rolls, then by order', () => {
    const a = { seat: 0, dice: [6, 6, 5], rolls: 2 };
    const b = { seat: 1, dice: [6, 6, 5], rolls: 1 };
    const c = { seat: 2, dice: [6, 6, 5], rolls: 2 };
    expect(standing([a, b, c])).toEqual({ top: b, low: c });
  });

  it('limits rolls and hands over tokens', async () => {
    const m = await play(game, { seats: 3 });
    expect((await m.summary(summary))?.scores).toEqual([10, 10, 10]);
    await m.refused(['stop']);
    set(m, [5, 5, 5], 2);
    await m.refused(['roll', [0, 1, 2]]);
    await m.move(['stop']);
    expect(m.state.turn.limit).toBe(2);
    set(m, [2, 2, 1]);
    await m.move(['stop']);
    set(m, [3, 2, 1]);
    await m.move(['stop']);
    expect(m.state.tally.scores).toEqual([5, 15, 10]);
    expect(m.turn).toEqual([1]);
    expect(m.state.turn.limit).toBe(3);
  });

  it('ends the turn on the last roll', async () => {
    const m = await play(game, { seats: 2 });
    set(m, [6, 6, 5]);
    await m.move(['stop']);
    await m.move(['roll', []]);
    expect(m.state.last?.hands).toHaveLength(2);
    expect(m.turn).toEqual([m.state.last!.loser]);
  });

  it('ends when someone has no tokens', async () => {
    const m = await play(game, { seats: 2, settings: { tokens: '6' } });
    set(m, [1, 1, 1]);
    await m.move(['stop']);
    set(m, [2, 2, 1]);
    await m.move(['stop']);
    expect(m.state.last!.moved).toBe(6);
    expect(m.result?.winners).toEqual([0]);
  });

  it('plays sensibly on hard', async () => {
    const m = await play(game, { seats: 2 });
    set(m, [6, 6, 6], 2);
    await m.move(['stop']);
    set(m, [5, 3, 1]);
    expect((await m.bot(1, 'hard'))![0]).toBe('roll');
    set(m, [1, 1, 1]);
    expect(await m.bot(1, 'hard')).toEqual(['stop']);
  });
});
