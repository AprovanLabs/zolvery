import { describe, expect, it } from 'vitest';
import { play } from 'zolvery/test';
import { game } from './game';
import { chance, ORDER, rankOf, rollOf } from './rules';
import summary from './summary';

describe('meyer', () => {
  it('ranks rolls', () => {
    expect(new Set(ORDER).size).toBe(21);
    expect(rollOf([1, 2])).toBe(21);
    expect(rankOf(21)).toBeGreaterThan(rankOf(66));
    expect(rankOf(11)).toBeGreaterThan(rankOf(65));
    expect(chance(31)).toBe(1);
    expect(chance(21)).toBeCloseTo(2 / 36);
  });

  it('hides the dice and raises claims', async () => {
    const m = await play(game, { seats: 3 });
    await m.refused(['lift']);
    await m.refused(['pass']);
    await m.refused(['claim', 52]);
    await m.move(['roll']);
    expect((await m.view(0)).dice).toHaveLength(2);
    expect((await m.view(1)).dice).toEqual([]);
    expect((await m.view(null)).dice).toEqual([]);
    await m.refused(['claim', 12]);
    await m.move(['claim', 52]);
    await m.move(['pass']);
    expect((await m.view(1)).dice).toEqual([]);
    await m.refused(['claim', 52]);
    await m.move(['claim', 53]);
    expect(m.state.claim).toEqual({ seat: 1, value: 53, blind: true });
    expect((await m.summary(summary))?.scores).toEqual([3, 3, 3]);
  });

  it('takes a life from the liar or the caller', async () => {
    const m = await play(game, { seats: 2 });
    await m.move(['roll']);
    m.state.dice = [4, 3];
    await m.move(['claim', 61]);
    await m.move(['lift']);
    expect(m.state.tally.scores).toEqual([2, 3]);
    expect(m.turn).toEqual([0]);
    await m.move(['roll']);
    m.state.dice = [6, 6];
    await m.move(['claim', 61]);
    await m.move(['lift']);
    expect(m.state.tally.scores).toEqual([2, 2]);
    expect(m.turn).toEqual([1]);
  });

  it('must lift on Meyer and ends at no lives', async () => {
    const m = await play(game, { seats: 2 });
    m.state.tally.scores = [3, 1];
    await m.move(['roll']);
    m.state.dice = [2, 1];
    await m.move(['claim', 21]);
    await m.refused(['roll']);
    await m.refused(['pass']);
    await m.move(['lift']);
    expect(m.result?.winners).toEqual([0]);
  });

  it('remembers its own roll when the cup comes back', async () => {
    const m = await play(game, { seats: 2 });
    await m.move(['roll']);
    m.state.dice = [4, 1];
    await m.move(['claim', 42]);
    await m.move(['pass']);
    await m.move(['claim', 43]);
    expect(await m.bot(0, 'hard')).toEqual(['lift']);
  });

  it('finishes a match', async () => {
    const m = await play(game, { seats: 4 });
    await m.autoplay('hard');
    expect(m.result!.winners.length).toBeGreaterThan(0);
  });
});
