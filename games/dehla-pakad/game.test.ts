import { describe, expect, it } from 'vitest';
import { deck, parseCards } from 'zolvery';
import { play } from 'zolvery/test';
import { game } from './game';
import mini from './mini';
import * as r from './rules';
import summary from './summary';

async function table(hands = '3') {
  const m = await play(game, { settings: { hands } });
  m.state.hands = ['AS KS TS 2H 3H', '2S 3S 4S 5H 6H', '5S 6S 7S 7H 8H', '8S 9S JS 3C 2D'].map(
    parseCards,
  );
  const used = m.state.hands.flat();
  m.state.stock = deck().filter((c) => !used.includes(c));
  return m;
}

describe('dehla pakad', () => {
  it("gives a split to the dealer's opponents", () => {
    expect(r.needed(1, 3)).toBe(3);
    expect(r.needed(0, 3)).toBe(2);
    expect(r.handWinner([2, 2], 3)).toBe(0);
    expect(r.handWinner([2, 2], 0)).toBe(1);
    expect(r.handWinner([1, 3], 3)).toBe(1);
  });

  it('piles tricks up until one player wins two in a row', async () => {
    const m = await table();
    expect(m.turn).toEqual([0]);
    for (const c of parseCards('TS 2S 5S')) await m.move(['play', c]);
    await m.refused(['play', '2D']);
    await m.move(['play', '8S']);
    expect(m.state).toMatchObject({ pot: 1, potTens: ['TS'], streak: 0, turn: 0, trump: null });
    expect((await m.mini(mini, { seat: 0, summary })).taps).toHaveLength(4);
    for (const c of parseCards('AS 3S 6S 9S')) await m.move(['play', c]);
    expect(m.state).toMatchObject({ pot: 0, potTens: [], streak: null, tens: [['TS'], []] });
    expect(m.state.lastTrick).toMatchObject({ winner: 0, took: 2, before: ['TS'], streak: 0 });
  });

  it('sets trump with the first off-suit card and deals the rest', async () => {
    const m = await table();
    for (const c of parseCards('AS 2S 5S 8S 2H 5H 7H')) await m.move(['play', c]);
    await m.mini(mini, { seat: 3, summary });
    await m.mini(mini, { watching: true, summary });
    await m.move(['play', '2D']);
    expect(m.state).toMatchObject({ trump: 'D', maker: 3, dealt: 2, turn: 3, streak: 3, pot: 2 });
    expect(m.state.hands.map((h) => h.length)).toEqual([11, 11, 11, 11]);
    const v = await m.view(1);
    expect(v.cards).toHaveLength(11);
    expect(v).not.toHaveProperty('hands');
    expect((await m.view(null)).cards).toEqual([]);
  });

  it('draws trump when nobody breaks suit', async () => {
    const m = await table();
    for (let i = 0; i < 5; i++) {
      // A real deck can't keep four seats in suit for five tricks, so restock them.
      m.state.hands = ['AS', '2S', '3S', '4S'].map((c) => parseCards(`${c} `.repeat(5 - i).trim()));
      for (let k = 0; k < 4; k++) await m.move(['play', m.state.hands[m.state.turn][0]]);
    }
    expect(m.state).toMatchObject({ trump: 'S', maker: null, dealt: 5 });
  });

  it('gives the last trick the pile and lets the winners deal', async () => {
    const m = await table();
    Object.assign(m.state, {
      trump: 'S',
      dealt: 1,
      hands: ['AS', '2S', '3S', '4S'].map(parseCards),
      history: deck()
        .slice(0, 48)
        .map((card, i) => ({ seat: i % 4, card })),
      pot: 3,
      potTens: parseCards('TH TD'),
      streak: 1,
      tens: [[], parseCards('TC TS')],
      turn: 0,
    });
    for (const c of parseCards('AS 2S 3S 4S')) await m.move(['play', c]);
    expect(m.state.scored).toEqual({ tens: [2, 2], winner: 0, kot: false, split: true, points: 1 });
    expect(m.state.phase).toBe('scored');
    await m.mini(mini, { seat: 0, summary });
    await m.move(['next'], 0);
    await m.refused(['next'], 0);
    for (const s of [1, 2, 3]) await m.move(['next'], s);
    expect(m.state).toMatchObject({ hand: 2, dealer: 0, turn: 1, scores: [1, 0] });
  });

  it('plays a whole hand', async () => {
    const m = await play(game, { settings: { hands: '1' } });
    await m.autoplay('easy');
    expect(m.state.tens.flat()).toHaveLength(4);
    expect(m.result?.winners).toHaveLength(2);
    expect((await m.summary(summary))?.scores).toHaveLength(4);
    await m.mini(mini, { seat: 0, summary });
  });
});
