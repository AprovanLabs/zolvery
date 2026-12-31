import { describe, expect, it } from 'vitest';
import { play } from 'zolvery/test';
import { game } from './game';
import { choices, MAX_ROLLS, score, scores, toggle } from './rules';
import summary from './summary';

describe('ones and fives', () => {
  it('scores dice', () => {
    expect(score([1])).toBe(100);
    expect(score([5, 5, 1])).toBe(200);
    expect(score([1, 1, 1])).toBe(1000);
    expect(score([4, 4, 4])).toBe(400);
    expect(score([4, 4, 4, 4])).toBe(800);
    expect(score([1, 2, 3, 4, 5, 6])).toBe(1500);
    expect(score([2, 2, 3, 3, 6, 6])).toBe(750);
    expect(score([2, 2, 2, 3, 3, 3])).toBe(2500);
    expect(score([1, 2])).toBe(0);
    expect(scores([2, 3, 4, 6])).toBe(false);
    expect(scores([2, 2, 3, 3, 6, 6])).toBe(true);
  });

  it('keeps dice that score together', () => {
    expect(toggle([2, 2, 2, 5], [], 1)).toEqual([0, 1, 2]);
    expect(toggle([1, 2, 3, 4, 5, 6], [], 2)).toHaveLength(6);
    expect(toggle([1, 2, 3, 4, 5, 6], [0, 1, 2, 3, 4, 5], 0)).toEqual([]);
    expect(choices([1, 3, 3, 3, 5, 6])).toHaveLength(7);
  });

  it('refuses bad moves', async () => {
    const m = await play(game);
    await m.refused(['bank', [0]]);
    await m.refused(['roll', [0]]);
    await m.refused(['roll', 'x']);
    m.state.dice = [1, 2, 3];
    m.state.rolls = 1;
    await m.refused(['roll', []]);
    await m.refused(['roll', [1]]);
    await m.refused(['bank', [0, 0]]);
    await m.refused(['bank', [7]]);
  });

  it('banks and frees all six dice', async () => {
    const m = await play(game, { seats: 2 });
    m.state.dice = [1, 2, 3, 4, 5, 6];
    m.state.rolls = 1;
    await m.move(['roll', [0, 1, 2, 3, 4, 5]]);
    expect(m.state.kept).toEqual([]);
    expect(m.state.dice.length || m.state.last!.dice.length).toBe(6);
    if (m.state.dice.length) {
      m.state.rolls = MAX_ROLLS;
      await m.refused(['roll', choices(m.state.dice)[0]]);
      await m.move(['bank', choices(m.state.dice)[0]]);
      expect(m.state.turns[0][0]).toBeGreaterThan(1500);
    }
    expect(m.turn).toEqual([1]);
  });

  it('gives the same rolls on the same seed', async () => {
    const a = await play(game, { seed: 'day', daily: true });
    const b = await play(game, { seed: 'day', daily: true });
    await a.move(['roll', []]);
    await b.move(['roll', []]);
    if (a.state.dice.length) {
      await a.move(['bank', choices(a.state.dice)[0]]);
      await b.move(['roll', choices(b.state.dice)[0]]);
      if (b.state.dice.length) await b.move(['bank', choices(b.state.dice)[0]]);
    }
    await a.move(['roll', []]);
    await b.move(['roll', []]);
    expect(a.state.dice).toEqual(b.state.dice);
    await a.autoplay('hard');
    expect(await a.entries()).toHaveLength(1);
  });

  it('finishes with several players', async () => {
    const m = await play(game, { seats: 3, settings: { rounds: '5' } });
    await m.autoplay('medium');
    expect(m.state.turns.every((t) => t.length === 5)).toBe(true);
    expect((await m.summary(summary))?.scores).toHaveLength(3);
  });
});
