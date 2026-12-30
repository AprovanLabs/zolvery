import { describe, expect, it } from 'vitest';
import { type PlayingCard, parseCards } from 'zolvery';
import { play } from 'zolvery/test';
import { game } from './game';
import { acts, type Spot, tally, value } from './rules';

const loose = (c: PlayingCard): Spot => ({
  cards: [c],
  value: value(c),
  owner: null,
  fixed: false,
});
const built = (cards: string, v: number, owner: number, fixed = false): Spot => ({
  cards: parseCards(cards),
  value: v,
  owner,
  fixed,
});

async function at(a: string, b: string, table: string, stock = 'KC KD') {
  const m = await play(game);
  m.state.hands = [parseCards(a), parseCards(b)];
  m.state.spots = parseCards(table).map(loose);
  m.state.stock = parseCards(stock);
  return m;
}
const act = (card: string, on = '', build?: number): ['play', any] => [
  'play',
  build === undefined ? { card, on: parseCards(on) } : { card, on: parseCards(on), build },
];

describe('cassino', () => {
  it('deals four cards each and four to the table', async () => {
    const m = await play(game);
    expect(m.state.hands.map((h) => h.length)).toEqual([4, 4]);
    expect(m.state.spots).toHaveLength(4);
    expect(m.state.stock).toHaveLength(40);
    expect(m.turn).toEqual([0]);
  });

  it('hides the other hand and the deck', async () => {
    const m = await play(game);
    const v = await m.view(0);
    expect(v.cards).toEqual(m.state.hands[0]);
    expect(v.stock).toBe(40);
    const text = JSON.stringify(v);
    for (const c of [...m.state.hands[1], ...m.state.stock]) expect(text).not.toContain(`"${c}"`);
    expect((await m.view(null)).cards).toEqual([]);
  });

  it('takes pairs and sums together', async () => {
    const m = await at('8C 2D', '3D 4D', '8H 5S 3S 9C');
    expect(await m.refused(act('8C', '5S'))).toMatch(/add up to 8/);
    await m.move(act('8C', '8H 5S 3S'));
    expect(m.state.taken[0]).toHaveLength(4);
    expect(m.state.spots.map((s) => s.cards[0])).toEqual(['9C']);
    expect(m.turn).toEqual([1]);
  });

  it('pairs face cards only', async () => {
    const m = await at('JC 9C', '3D 4D', 'JH 5S 6S');
    expect(await m.refused(act('JC', '5S 6S'))).toMatch(/own rank/);
    expect(await m.refused(act('JC', 'JH', 9))).toMatch(/Face cards/);
    await m.move(act('JC', 'JH'));
    expect(m.state.taken[0]).toHaveLength(2);
  });

  it('scores a sweep', async () => {
    const m = await at('8C 2D', '3D 4D', '5S 3S');
    await m.move(act('8C', '5S 3S'));
    expect(m.state.sweeps).toEqual([1, 0]);
  });

  it('builds only a total held in hand', async () => {
    const m = await at('3C 8D 2H', '4D 5D', '5S 9C');
    expect(await m.refused(act('3C', '5S', 7))).toMatch(/make 7/);
    await m.move(act('3C', '5S', 8));
    expect(m.state.spots[0]).toEqual(built('5S 3C', 8, 0));
    await m.move(act('4D'));
    expect(await m.refused(act('2H'))).toMatch(/while you have a build/);
    await m.move(act('8D', '5S'));
    expect(m.state.taken[0]).toHaveLength(3);
  });

  it('refuses a build with nothing to take it', async () => {
    const m = await at('3C 7D', '4D 5D', '5S 9C');
    expect(await m.refused(act('3C', '5S', 8))).toMatch(/need an 8/);
  });

  it('lets an opponent raise a single build', async () => {
    const m = await at('8D 2H', '2D TC', '9C');
    m.state.spots.push(built('5S 3C', 8, 0));
    m.state.turn = 1;
    m.match.turn = [1];
    await m.move(act('2D', '5S', 10));
    expect(m.state.spots[1]).toEqual(built('5S 3C 2D', 10, 1));
    await m.move(act('8D'));
  });

  it('doubles a build so it cannot be raised', async () => {
    const m = await at('8C 8D 2H', 'AD 9D', '8S 6C');
    await m.move(act('8C', '8S', 8));
    expect(m.state.spots[0].fixed).toBe(true);
    expect(await m.refused(act('AD', '8S', 9))).toMatch(/doubled/);
    await m.move(act('AD'));
  });

  it('keeps a card for your own build', async () => {
    const m = await at('8D 2H', '4D 5D', '8H 9C');
    m.state.spots.push(built('5S 3C', 8, 0));
    expect(await m.refused(act('8D', '8H'))).toMatch(/Keep an 8/);
    for (const a of acts(m.state.hands[0], m.state.spots, 0)) expect(a.on).toContain('5S');
  });

  it('deals again when hands run out', async () => {
    const m = await at('2D', '', '9C', '3C 4C 5C 6C 7C 8C 9D TD');
    await m.move(act('2D'));
    expect(m.state.hands.map((h) => h.length)).toEqual([4, 4]);
    expect(m.state.stock).toHaveLength(0);
  });

  it('gives leftover cards to the last capturer', async () => {
    const m = await at('', '2D', '9C 8C', '');
    m.state.turn = 1;
    m.match.turn = [1];
    m.state.last = 0;
    m.state.taken = [parseCards('TD AS'), parseCards('3C 4C')];
    await m.move(act('2D'));
    expect(m.state.tally![0].cards).toBe(5);
    expect(m.result).toEqual({ winners: [0] });
    expect(await m.entries()).toMatchObject([{ board: 'wins', seat: 0, value: 1 }]);
  });

  it('counts eleven points', () => {
    const t = tally([parseCards('TD 2S AS AH AD AC 3S'), parseCards('4C')], [0, 2]);
    expect(t.map((x) => x.points)).toEqual([11, 2]);
  });

  it('plays on toward a target', async () => {
    const m = await at('', '2D', '9C', '');
    m.state.target = 11;
    m.state.turn = 1;
    m.match.turn = [1];
    m.state.last = 0;
    await m.move(act('2D'));
    expect(m.result).toBeNull();
    expect(m.turn).toEqual([0, 1]);
    await m.move(['next'], 0);
    await m.move(['next'], 1);
    expect(m.state.deal).toBe(1);
    expect(m.turn).toEqual([1]);
  });

  it('refuses bad moves', async () => {
    const m = await at('3C 7D', '4D 5D', '5S 9C');
    expect(await m.refused(['play', null])).toMatch(/hand/);
    expect(await m.refused(['play', { card: '3C', on: 'x' }])).toMatch(/Pick/);
    expect(await m.refused(act('3C', '3C'))).toMatch(/on the table/);
    expect(await m.refused(act('3C', '5S', 12))).toMatch(/1 to 10/);
    expect(await m.refused(['next'])).toMatch(/Finish/);
  });

  it('takes the Big Cassino', async () => {
    const m = await at('TC 4H', '4D 5D', 'TD 4C 7S');
    expect(await m.bot(0, 'hard')).toEqual(act('TC', 'TD'));
    expect(await m.bot(0, 'easy')).not.toBeNull();
  });

  it('finishes a deal', async () => {
    const m = await play(game);
    await m.autoplay('easy');
    expect(m.state.taken[0].length + m.state.taken[1].length).toBe(52);
  });
});
