import { describe, expect, it } from 'vitest';
import { type PlayingCard, parseCards } from 'zolvery';
import { play } from 'zolvery/test';
import { game } from './game';
import { legal, PACK, toPlay } from './rules';

/** A match with the given hands and deck. */
async function at(hands: string[], stock = '') {
  const m = await play(game, { seats: hands.length });
  m.state.hands = hands.map(parseCards);
  m.state.stock = stock ? parseCards(stock) : [];
  return m;
}

describe('sedma', () => {
  it('deals four cards from a 32-card deck and hides the rest', async () => {
    expect(PACK).toHaveLength(32);
    const m = await play(game, { seats: 4 });
    expect(m.state.hands.map((h) => h.length)).toEqual([4, 4, 4, 4]);
    expect(m.state.stock).toHaveLength(16);
    const v = await m.view(0);
    expect(v.stock).toBe(16);
    const text = JSON.stringify(v);
    for (const c of [...m.state.hands[2], ...m.state.stock]) expect(text).not.toContain(`"${c}"`);
    expect((await m.view(null)).cards).toEqual([]);
  });

  it('gives the trick to the last matching card or seven', async () => {
    const m = await at(['8S 9S TS', '8H QH KH']);
    await m.move(['play', '8S']);
    await m.move(['play', '8H']);
    expect(m.state.done[0].winner).toBe(1);
    expect(m.turn).toEqual([1]);
    await m.move(['play', 'KH']);
    await m.move(['play', 'TS']);
    expect(m.state.done[1]).toMatchObject({ winner: 1, points: 10 });
    expect(m.state.taken).toEqual([0, 10]);
  });

  it('lets the leader keep the trick going', async () => {
    const m = await at(['8S 7S 9S QS', '8H AH JH QH'], 'KC KD JC JD');
    expect(await m.refused(['stop'])).toMatch(/card first/);
    await m.move(['play', '8S']);
    await m.move(['play', '8H']);
    expect(m.turn).toEqual([0]);
    expect(await m.refused(['play', '9S'])).toMatch(/8 or a 7/);
    await m.move(['play', '7S']);
    await m.move(['play', 'AH']);
    expect(m.state.done[0]).toMatchObject({ winner: 0, points: 10 });
    expect(m.state.hands[0]).toEqual(expect.arrayContaining(['JD', 'KD']));
    expect(m.state.stock).toEqual([]);
  });

  it('lets the leader stop', async () => {
    const m = await at(['8S 7S 9S', '8H AH JH']);
    await m.move(['play', '8S']);
    await m.move(['play', '8H']);
    expect(await m.refused(['stop'], 1)).toMatch(/turn/);
    await m.move(['stop']);
    expect(m.state.done[0].winner).toBe(1);
  });

  it('refuses bad moves', async () => {
    const m = await at(['8S 9S', '8H AH']);
    expect(await m.refused(['play', '8H'])).toMatch(/hand/);
    expect(await m.refused(['play', 7])).toMatch(/hand/);
    expect(await m.refused(['next'])).toMatch(/Finish/);
  });

  it('pays for the last trick and for a clean sweep', async () => {
    const earlier = { plays: [{ seat: 1, card: '9C' as PlayingCard }], winner: 1, points: 0 };
    const some = await at(['8S', '9S']);
    some.state.done = [earlier];
    some.state.taken = [50, 30];
    await some.move(['play', '8S']);
    await some.move(['play', '9S']);
    expect(some.state.history).toEqual([{ side: 0, points: 1, taken: [60, 30] }]);

    const all = await at(['8S', '9S']);
    all.state.done = [earlier];
    all.state.taken = [80, 0];
    await all.move(['play', '8S']);
    await all.move(['play', '9S']);
    expect(all.state.scores).toEqual([2, 0]);
    expect(await all.refused(['stop'])).toMatch(/over/);
    await all.move(['next'], 0);
    await all.move(['next'], 1);
    expect(all.state.hand).toBe(1);
    expect(all.turn).toEqual([0]);

    const sweep = await at(['8S', '9S']);
    sweep.state.taken = [80, 0];
    await sweep.move(['play', '8S']);
    await sweep.move(['play', '9S']);
    expect(sweep.result).toEqual({ winners: [0] });
    expect(await sweep.entries()).toMatchObject([{ board: 'wins', seat: 0, value: 1 }]);
  });

  it('wins as a team', async () => {
    const m = await play(game, { seats: 4, settings: { goal: 'one' } });
    while (!m.result) {
      const s = toPlay(m.state);
      await m.move(['play', legal(m.state.hands[s], m.state)[0]]);
    }
    const h = m.state.history[0];
    expect(h.taken[0] + h.taken[1]).toBe(90);
    expect(m.result).toEqual({ winners: [h.side, h.side + 2] });
  });

  it('fights for points on the table', async () => {
    const m = await at(['AS 7S 9S JS', 'AH 8H JH QH'], '8C 9C JC QC KC KD 8D 9D');
    await m.move(['play', 'AS']);
    await m.move(['play', 'AH']);
    expect(await m.bot(0, 'hard')).toEqual(['play', '7S']);
  });
});
