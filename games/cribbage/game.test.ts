import { describe, expect, it } from 'vitest';
import { type PlayingCard, parseCards } from 'zolvery';
import { play } from 'zolvery/test';
import { game } from './game';
import { count, pegged, sum, worth } from './score';

const value = (hand: string, cut: string, crib = false) => {
  const n = worth(parseCards(hand), cut as PlayingCard, crib);
  expect(sum(count(parseCards(hand), cut as PlayingCard, crib))).toBe(n);
  return n;
};
const pegs = (seq: string) => sum(pegged(parseCards(seq)));

/** Seat 0 keeps `a`, seat 1 deals and keeps `b`. */
async function dealt(a: string, b: string, cut = 'KD', scores = [0, 0]) {
  const m = await play(game);
  const spare = parseCards('2C 9D 4C QS');
  m.state.hands = [
    [...parseCards(a), ...spare.slice(0, 2)],
    [...parseCards(b), ...spare.slice(2)],
  ];
  m.state.cut = cut as PlayingCard;
  m.state.scores = scores;
  await m.move(['lay', spare.slice(0, 2)], 0);
  await m.move(['lay', spare.slice(2)], 1);
  return m;
}

describe('cribbage', () => {
  it('counts hands', () => {
    expect(value('5S 5H 5C JD', '5D')).toBe(29);
    expect(value('2S 4H 6C 8D', 'TC')).toBe(0);
    expect(value('JS QH QC KD', '2C')).toBe(8);
    expect(value('TS JH JC JD', 'QS')).toBe(15);
    expect(value('TS TH JC JD', 'QS')).toBe(16);
    expect(value('AS 2H 3C 4D', '5C')).toBe(7);
    expect(value('QS KH AC 3D', '8C')).toBe(0);
  });

  it('counts flushes and the jack', () => {
    expect(value('2S 4S 6S 8S', 'TC')).toBe(4);
    expect(value('2S 4S 6S 8S', 'TC', true)).toBe(0);
    expect(value('2S 4S 6S 8S', 'TS', true)).toBe(5);
    expect(value('JC 2S 4H 8D', 'KC')).toBe(1);
    expect(sum(count(parseCards('5S 5H TC 2D'), null))).toBe(6);
  });

  it('counts pegging', () => {
    expect(pegs('TS 5H')).toBe(2);
    expect(pegs('7S 7H')).toBe(2);
    expect(pegs('5S 5H 5C')).toBe(8);
    expect(pegs('3S 3H 3C 3D')).toBe(12);
    expect(pegs('7S 5H 6C')).toBe(3);
    expect(pegs('3S 7H 6C 4D 5S')).toBe(5);
    expect(pegs('3S 4H 4C 5D')).toBe(0);
    expect(pegs('TS JH AC KD')).toBe(2);
  });

  it('hides hands, the crib, and the cut', async () => {
    const m = await play(game);
    expect(m.turn).toEqual([0, 1]);
    const [a, b] = m.state.hands.map((h) => h.slice());
    await m.move(['lay', b.slice(0, 2)], 1);
    let v = await m.view(0);
    expect(v.starter).toBeNull();
    expect(v.gave).toEqual([]);
    await m.move(['lay', a.slice(0, 2)], 0);
    v = await m.view(0);
    expect(v.gave).toEqual(a.slice(0, 2));
    expect((await m.view(1)).gave).toEqual(b.slice(0, 2));
    const text = JSON.stringify(v);
    for (const c of b) expect(text).not.toContain(`"${c}"`);
    expect((await m.view(null)).cards).toEqual([]);
  });

  it('scores two for cutting a jack', async () => {
    const m = await dealt('AS 2S 3S 4S', '6H 7H 8H 9H', 'JD');
    expect(m.state.scores).toEqual([0, 2]);
    expect(m.turn).toEqual([0]);
  });

  it('plays through a go', async () => {
    const m = await dealt('TS 8S 3S AH', 'KH QH 9H 7H');
    await m.move(['play', 'TS']);
    await m.move(['play', 'KH']);
    await m.move(['play', '8S']);
    expect(m.turn).toEqual([0]);
    await m.move(['play', '3S']);
    expect(m.state.scores).toEqual([2, 0]);
    expect(m.turn).toEqual([1]);
    await m.move(['play', 'QH']);
    await m.move(['play', 'AH']);
    await m.move(['play', '9H']);
    expect(m.turn).toEqual([1]);
    await m.move(['play', '7H']);
    expect(m.state.pegs[7].combos[0].kind).toBe('last');
    expect(m.state.phase).toBe('show');
    expect(m.state.shown.map((h) => [h.seat, h.crib])).toEqual([
      [0, false],
      [1, false],
      [1, true],
    ]);
    await m.move(['next'], 0);
    await m.move(['next'], 1);
    expect(m.state).toMatchObject({ hand: 1, dealer: 0, phase: 'crib' });
  });

  it('scores one for a go', async () => {
    const m = await dealt('TS 8S 9S 6H', 'KH QH 9H 7H');
    await m.move(['play', 'TS']);
    await m.move(['play', 'KH']);
    await m.move(['play', '9S']);
    expect(m.state.scores).toEqual([1, 0]);
    expect(m.turn).toEqual([1]);
  });

  it('ends the moment someone reaches the target', async () => {
    const m = await dealt('TS 5S 3S AH', '5H QH 9H 7H', 'KD', [60, 20]);
    await m.move(['play', 'TS']);
    await m.move(['play', '5H']);
    await m.move(['play', '5S']);
    expect(m.state.scores).toEqual([61, 22]);
    expect(m.result).toEqual({ winners: [0], label: '61 to 22, a skunk' });
    expect(await m.entries()).toMatchObject([{ board: 'wins', seat: 0, value: 1 }]);
  });

  it('counts the non-dealer out first', async () => {
    const m = await dealt('5S 5C TS TH', '5H 5D KS KC', 'QD', [50, 50]);
    for (const c of ['TS', 'KS', 'TH', '5H', '5S', 'KC', '5C', '5D'] as PlayingCard[])
      await m.move(['play', c]);
    expect(m.result?.winners).toEqual([0]);
    expect(m.state.shown).toHaveLength(1);
  });

  it('refuses bad moves', async () => {
    const m = await play(game);
    const c = m.state.hands[0][0];
    expect(await m.refused(['lay', [c, c]], 0)).toMatch(/two cards/);
    expect(await m.refused(['lay', m.state.hands[1].slice(0, 2)], 0)).toMatch(/in your hand/);
    expect(await m.refused(['play', c], 0)).toMatch(/crib is filled/);
    expect(await m.refused(['next'], 0)).toMatch(/Finish/);
    const n = await dealt('TS 8S 9S AH', 'KH QH 9H 7H');
    await n.move(['play', 'TS']);
    await n.move(['play', 'KH']);
    await n.move(['play', '9S']);
    expect(await n.refused(['play', '8S'])).toMatch(/past 31/);
  });

  it('keeps a strong hand and takes points', async () => {
    const m = await play(game);
    m.state.hands[0] = parseCards('5S 5H 5C JD KS 9C');
    const [, gave] = (await m.bot(0, 'hard')) as ['lay', PlayingCard[]];
    expect(gave.sort()).toEqual(['9C', 'KS']);
    const n = await dealt('TS 8S 3S AH', '5H 7H 9H 2H');
    await n.move(['play', 'TS']);
    expect(await n.bot(1, 'medium')).toEqual(['play', '5H']);
  });

  it('finishes games at every strength', async () => {
    for (const s of ['easy', 'medium', 'hard'] as const) {
      const m = await play(game, { seed: s });
      await m.autoplay(s);
      expect(m.result?.winners).toHaveLength(1);
    }
  });
});
