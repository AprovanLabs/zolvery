import { describe, expect, it } from 'vitest';
import { parseCards } from 'zolvery';
import { play } from 'zolvery/test';
import { game } from './game';
import mini from './mini';
import { choose, type State, score, start, throwable, throws, total } from './rules';
import summary from './summary';

const c = parseCards;

function from(hands: string[], pile = '9C', more: Partial<State> = {}) {
  return play<typeof game>(
    {
      ...game,
      setup: ({ seats, random }) => ({
        ...start(seats, 3, 7, random),
        hands: hands.map(c),
        pile: c(pile),
        latest: 1,
        stock: c('2D 3D 4D 5D'),
        ...more,
      }),
    },
    { seats: hands.length },
  );
}

describe('dhumbal', () => {
  it('deals five cards and hides the others', async () => {
    const m = await play(game, { seats: 4 });
    expect(m.state.hands.map((h) => h.length)).toEqual([5, 5, 5, 5]);
    const v = await m.view(1);
    expect(v.cards).toEqual(m.state.hands[1]);
    expect(v.stock).toBe(31);
    expect(v).not.toHaveProperty('hands');
    expect((await m.view(null)).cards).toEqual([]);
    expect(await m.summary(summary)).toMatchObject({ note: 'Round 1 of 5' });
  });

  it('counts jacks as nothing', () => {
    expect(total(c('JS AC 7H QD KC'))).toBe(28);
  });

  it('throws singles, sets, and suited runs', () => {
    expect(throwable(c('KS'))).toBe(true);
    expect(throwable(c('8S 8H'))).toBe(true);
    expect(throwable(c('AH 2H 3H'))).toBe(true);
    expect(throwable(c('QH KH AH'))).toBe(false);
    expect(throwable(c('4H 5H 6S'))).toBe(false);
    expect(throwable(c('4H 5H'))).toBe(false);
    expect(throws(c('4H 5H 6H 6S'))).toHaveLength(6);
  });

  it('builds a choice one card at a time', () => {
    const hand = c('4H 5H 6H 9S 9C');
    expect(choose(hand, c('4H'), '6H')).toEqual(c('4H 6H'));
    expect(choose(hand, c('4H 6H'), '9S')).toEqual(c('9S'));
    expect(choose(hand, c('9S'), '9C')).toHaveLength(2);
    expect(choose(hand, c('9S'), '9S')).toEqual([]);
  });

  it('throws several and draws one', async () => {
    const m = await from(['8S 8H 8C KD', '3C 9D']);
    expect(await m.refused(['play', { cards: c('8S KD'), from: 'stock' }])).toMatch(/set/);
    expect(await m.refused(['play', { cards: c('8S') }])).toMatch(/draw/);
    expect(await m.refused(['play', null])).toMatch(/draw/);
    await m.move(['play', { cards: c('8S 8H 8C'), from: 'stock' }]);
    expect(m.state.hands[0]).toEqual(c('KD 2D'));
    expect(m.turn).toEqual([1]);
    expect(await m.refused(['play', { cards: c('9D'), from: '9C' }])).toMatch(/taken/);
    await m.move(['play', { cards: c('9D'), from: '8H' }]);
    expect(m.state.hands[1]).toEqual(c('3C 8H'));
  });

  it('scores a show and a caught show', async () => {
    expect(score([c('2C'), c('5D'), c('9H')], 0).points).toEqual([0, 5, 9]);
    expect(score([c('5C'), c('5D'), c('9H')], 0)).toMatchObject({
      winners: [1],
      points: [25, 0, 9],
    });
    expect(score([c('5C'), c('5D'), c('9H')], null).points).toEqual([0, 0, 9]);

    const m = await from(['8S', '3C 2D']);
    expect(await m.refused(['show'])).toMatch(/7 points/);
    await m.move(['play', { cards: c('8S'), from: 'stock' }]);
    await m.move(['show']);
    expect(m.state.scores).toEqual([0, 25]);
    expect(m.state.rounds).toHaveLength(1);
    expect(m.turn).toEqual([1]);
    expect(m.state.hands[0]).toHaveLength(5);
  });

  it('ends a round when the deck runs out', async () => {
    const m = await from(['8S 9S', '3C 2H'], '9C', { stock: c('4D'), reshuffles: 1 });
    await m.move(['play', { cards: c('8S'), from: 'stock' }]);
    expect(m.state.rounds[0]).toMatchObject({ caller: null, winners: [1], points: [13, 0] });
  });

  it('gives the match to the lowest score', async () => {
    const past = score([c('AC'), c('2C')], 0);
    const m = await from(['AC', '5C'], '9C', { rounds: [past, past], scores: [0, 2] });
    await m.move(['show']);
    expect(m.result?.winners).toEqual([0]);
    expect((await m.mini(mini)).parts).toHaveLength(1);
  });

  it('plays sensibly', async () => {
    const a = await from(['JC AC', '5C']);
    expect(await a.bot(0, 'hard')).toEqual(['show']);
    const b = await from(['KS KH 2C 3D', '5C'], 'JD');
    const move = await b.bot(0, 'hard');
    expect(move).toEqual(['play', { cards: expect.arrayContaining(c('KS KH')), from: 'JD' }]);
  });

  it('offers every throw in the mini view', async () => {
    const m = await from(['QS QH QC QD', '9H TH JH KH'], '2C');
    await m.move(['play', { cards: c('QS QH QC QD'), from: 'stock' }]);
    expect((await m.mini(mini)).picks).toHaveLength(5);
    const n = await from(['2C 3C', '9H']);
    expect((await n.mini(mini)).taps.length).toBeGreaterThan(0);
  });
});
