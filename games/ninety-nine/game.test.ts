import { describe, expect, it } from 'vitest';
import { parseCards } from 'zolvery';
import { play } from 'zolvery/test';
import { game } from './game';
import mini from './mini';
import { type State, start, totals } from './rules';
import summary from './summary';

const c = parseCards;

function from(hands: string[], total = 0, more: Partial<State> = {}) {
  return play<typeof game>(
    {
      ...game,
      setup: ({ seats, random }) => ({
        ...start(seats, 5, random),
        hands: hands.map(c),
        stock: c('2D 3D 5D 6D 7D 8D'),
        total,
        ...more,
      }),
    },
    { seats: hands.length },
  );
}

describe('ninety-nine', () => {
  it('deals three cards and starts at zero', async () => {
    const m = await play(game, { seats: 4 });
    const v = await m.view(0);
    expect(v.counts).toEqual([3, 3, 3, 3]);
    expect(v.total).toBe(0);
    expect(v.stock).toBe(40);
    expect(v).not.toHaveProperty('hands');
    expect(await m.summary(summary)).toMatchObject({ note: 'Round 1 of 5, total 0' });
  });

  it('counts each card', () => {
    expect(totals('AS', 20)).toEqual([21, 31]);
    expect(totals('AS', 90)).toEqual([91]);
    expect(totals('4S', 99)).toEqual([99]);
    expect(totals('9S', 50)).toEqual([50]);
    expect(totals('TS', 5)).toEqual([15]);
    expect(totals('TS', 50)).toEqual([40, 60]);
    expect(totals('TS', 95)).toEqual([85]);
    expect(totals('QS', 50)).toEqual([60]);
    expect(totals('KS', 3)).toEqual([99]);
    expect(totals('5S', 95)).toEqual([]);
  });

  it('plays a card and draws another', async () => {
    const m = await from(['7S AS KS', '8H 9H 4H']);
    expect(await m.refused(['play', { card: '8H' }])).toMatch(/in your hand/);
    expect(await m.refused(['play', null])).toMatch(/in your hand/);
    expect(await m.refused(['play', { card: 'AS' }])).toMatch(/1 or 11/);
    expect(await m.refused(['play', { card: '7S', to: 3 }])).toMatch(/can't make/);
    await m.move(['play', { card: 'AS', to: 11 }]);
    expect(m.state.total).toBe(11);
    expect(m.state.hands[0]).toEqual(c('7S KS 2D'));
    expect(m.turn).toEqual([1]);
  });

  it('reverses with a four', async () => {
    const m = await from(['4S 5S 6S', '8H', '8C']);
    await m.move(['play', { card: '4S' }]);
    expect(m.turn).toEqual([2]);
    expect(m.state.direction).toBe(-1);
  });

  it('ends the round when the next player is stuck', async () => {
    const m = await from(['KS 5S 6S', '8H 7H 3H', '8C 2C 9C'], 40);
    await m.move(['play', { card: 'KS' }]);
    expect(m.state.rounds[0]).toMatchObject({ loser: 1, by: 0, total: 99 });
    expect(m.state.scores).toEqual([1, 0, 1]);
    expect(m.state.total).toBe(0);
    expect(m.turn).toEqual([1]);
    expect((await m.mini(mini)).taps.length).toBeGreaterThan(0);
  });

  it('gives the match to the most points', async () => {
    const r = { loser: 1, by: 0, total: 99, hands: [c('5S'), c('8H')], pile: c('KS') };
    const m = await from(['KS 5S', '8H'], 0, { rounds: [r, r, r, r], scores: [4, 0] });
    await m.move(['play', { card: 'KS' }]);
    expect(m.result?.winners).toEqual([0]);
    expect((await m.mini(mini)).parts).toHaveLength(2);
  });

  it('saves escape cards early', async () => {
    const m = await from(['9S TS 8S', '8H'], 20);
    expect(await m.bot(0, 'hard')).toEqual(['play', { card: '8S', to: 28 }]);
    expect((await m.mini(mini)).taps).toHaveLength(4);
  });
});
