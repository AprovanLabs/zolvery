import { describe, expect, it } from 'vitest';
import { parseCards, suitOf } from 'zolvery';
import { play } from 'zolvery/test';
import { game } from './game';
import { isEight, RESHUFFLES, type State, start, total } from './table';

function from(hands: string[], pile: string, stock: string, more: Partial<State> = {}) {
  return play<typeof game>(
    {
      ...game,
      setup: ({ seats, settings, random }) => {
        const cards = parseCards(pile);
        return {
          ...start(seats, settings.length === 'hundred' ? 100 : 0, random),
          hands: hands.map(parseCards),
          starter: cards[0],
          pile: cards,
          suit: suitOf(cards[cards.length - 1]),
          stock: parseCards(stock),
          ...more,
        };
      },
    },
    { seats: hands.length, settings: { length: more.target ? 'hundred' : 'one' } },
  );
}

describe('crazy eights', () => {
  it('deals seven cards to two players and five to more', async () => {
    const two = await play(game);
    expect(two.state.hands.map((h) => h.length)).toEqual([7, 7]);
    expect(isEight(two.state.starter)).toBe(false);
    expect(two.state.stock).toHaveLength(37);
    const four = await play(game, { seats: 4 });
    expect(four.state.hands.map((h) => h.length)).toEqual([5, 5, 5, 5]);
    expect(four.manifest.shared).toBe(false);
  });

  it('hides other hands and the stock', async () => {
    const m = await play(game);
    const v = await m.view(0);
    expect(v.cards).toEqual(m.state.hands[0]);
    expect(v.left).toEqual([7, 7]);
    expect(v.stock).toBe(37);
    expect(v).not.toHaveProperty('hands');
    expect((await m.view(null)).cards).toEqual([]);
  });

  it('matches suit or rank', async () => {
    const m = await from(['3H 5C 9S', '3D 9C'], '5H', 'KD');
    expect(await m.refused(['play', { card: '9S' }])).toMatch(/Match hearts/);
    expect(await m.refused(['play', { card: '3D' }])).toMatch(/in your hand/);
    expect(await m.refused(['play', 'x'])).toMatch(/in your hand/);
    expect(await m.refused(['draw'])).toMatch(/card to play/);
    await m.move(['play', { card: '5C' }]);
    expect(m.state.suit).toBe('C');
    expect(m.turn).toEqual([1]);
    await m.move(['play', { card: '9C' }]);
    await m.move(['play', { card: '9S' }]);
  });

  it('names a suit with an eight', async () => {
    const m = await from(['8C 2D', '4S 8D 6C'], '5H', 'KD');
    expect(await m.refused(['play', { card: '8C' }])).toMatch(/Name a suit/);
    expect(await m.refused(['play', { card: '8C', suit: 'X' }])).toMatch(/Name a suit/);
    await m.move(['play', { card: '8C', suit: 'S' }]);
    expect(await m.refused(['play', { card: '6C' }])).toMatch(/spades/);
    await m.move(['play', { card: '8D', suit: 'H' }]);
    expect(m.state.suit).toBe('H');
  });

  it('draws until a card fits, up to three', async () => {
    const m = await from(['2D', '3C 4C'], '5H', '6C 7H 9C 9D 9S TC');
    await m.move(['draw']);
    expect(m.state.hands[0]).toEqual(['2D', '6C', '7H']);
    expect(m.turn).toEqual([0]);
    expect((await m.view(0)).found).toBe('7H');
    expect((await m.view(1)).found).toBeNull();
    await m.move(['play', { card: '7H' }]);
    await m.move(['draw']);
    expect(m.state.hands[1]).toHaveLength(5);
    expect(m.state.turns[2]).toEqual({ seat: 1, drew: 3, card: null, suit: 'H' });
    expect(m.turn).toEqual([0]);
  });

  it('reshuffles played cards, then ends a stuck hand', async () => {
    const m = await from(['2D', '3C 4C'], '7H 5H', '');
    await m.move(['draw']);
    expect(m.state.pile).toEqual(['5H']);
    expect(m.state.hands[0]).toEqual(['2D', '7H']);

    const stuck = await from(['KD', '3C 4C'], '7H 5H', '', { reshuffles: RESHUFFLES });
    await stuck.move(['draw']);
    await stuck.move(['draw']);
    expect(stuck.state.scored).toMatchObject({ winner: 1, points: 10, stuck: true });
    expect(stuck.result?.winners).toEqual([1]);
  });

  it('scores the cards left and plays on to 100', async () => {
    expect(total(parseCards('8C KH AS 4D'))).toBe(65);
    const m = await from(['8C', 'KH 4D'], '5H', '', { target: 100 });
    await m.move(['play', { card: '8C' }]);
    expect(m.state.scores).toEqual([14, 0]);
    expect(m.result).toBeNull();
    expect(m.turn).toEqual([0, 1]);
    await m.move(['next'], 0);
    await m.move(['next'], 1);
    expect(m.state.hand).toBe(1);
    expect(m.turn).toEqual([1]);

    const end = await from(['5C', '8H'], '5H', '', { target: 100, scores: [60, 0] });
    await end.move(['play', { card: '5C' }]);
    expect(end.result?.winners).toEqual([0]);
  });

  it('saves eights and names its longest suit', async () => {
    const m = await from(['8C 3H 4H', '2C'], '5H', '');
    expect(await m.bot(0, 'hard')).toEqual(['play', { card: '4H' }]);
    const n = await from(['8C 3S 4S 2D', '2C'], '5H', '');
    expect(await n.bot(0, 'hard')).toEqual(['play', { card: '8C', suit: 'S' }]);
  });

  it('finishes games at every strength', async () => {
    for (const s of ['easy', 'medium', 'hard'] as const) {
      const m = await play(game, { seats: 3, seed: s });
      await m.autoplay(s);
      expect(m.result?.winners).toHaveLength(1);
    }
  });
});
