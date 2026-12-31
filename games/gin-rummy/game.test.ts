import { describe, expect, it } from 'vitest';
import { isMeld, type PlayingCard, parseCards } from 'zolvery';
import { play } from 'zolvery/test';
import { game } from './game';
import { layout, settle } from './rules';

const NINE = 'AS 2S 3S 7H 7C 7D 9C TC JC';

/** Seat 0 holds `a` plus a drawn king. */
async function holding(a: string, b: string, stock = '4D 5D 6D 8D') {
  const m = await play(game);
  m.state.hands = [parseCards(a), parseCards(b)];
  m.state.pile = parseCards('KD');
  m.state.stock = [...parseCards(stock), 'KS'];
  await m.move(['pass']);
  await m.move(['pass']);
  await m.move(['draw', 'stock']);
  return m;
}

describe('gin rummy', () => {
  it('deals ten cards each and turns one up', async () => {
    const m = await play(game);
    expect(m.state.hands.map((h) => h.length)).toEqual([10, 10]);
    expect(m.state.pile).toHaveLength(1);
    expect(m.state.stock).toHaveLength(31);
    expect(m.turn).toEqual([0]);
  });

  it('hides the other hand, the stock, and a drawn card', async () => {
    const m = await play(game);
    await m.move(['pass']);
    await m.move(['pass']);
    await m.move(['draw', 'stock']);
    const mine = await m.view(0);
    expect(mine.drew).toBe(m.state.drew);
    const theirs = await m.view(1);
    expect(theirs.drew).toBeNull();
    const text = JSON.stringify(theirs);
    for (const c of [...m.state.hands[0], ...m.state.stock]) expect(text).not.toContain(`"${c}"`);
    expect((await m.view(null)).cards).toEqual([]);
  });

  it('offers the first card to each player', async () => {
    const m = await play(game);
    expect(await m.refused(['draw', 'stock'])).toMatch(/face-up/);
    await m.move(['pass']);
    expect(m.turn).toEqual([1]);
    await m.move(['pass']);
    expect(m.turn).toEqual([0]);
    expect(await m.refused(['draw', 'pile'])).toMatch(/Both players passed/);
    expect(await m.refused(['pass'])).toMatch(/only pass/);
    await m.move(['draw', 'stock']);
    await m.move(['discard', m.state.hands[0][0]]);
    await m.move(['draw', 'pile']);
  });

  it('keeps a taken card for the turn', async () => {
    const m = await play(game);
    const up = m.state.pile[0];
    await m.move(['draw', 'pile']);
    expect(await m.refused(['discard', up])).toMatch(/just took/);
    expect(await m.refused(['draw', 'stock'])).toMatch(/Discard a card/);
  });

  it('finds the best melds with aces low', () => {
    expect(layout(parseCards('QS KS AS')).points).toBe(21);
    const l = layout(parseCards('7C 7S 7D 8D 9D'));
    expect(l.points).toBe(14);
    const six = layout(parseCards('4H 5H 6H 7H 8H 9H'));
    expect(six.points).toBe(0);
    expect(six.melds.every(isMeld)).toBe(true);
  });

  it('scores the difference after layoffs', async () => {
    const m = await holding(`${NINE} 2H`, '4S 5S 7S QD QC QH 3C 3D 8H 2D');
    await m.move(['knock', 'KS']);
    const s = m.state.scored!;
    expect(s.kind).toBe('knock');
    expect(s.laid.sort()).toEqual(['4S', '5S', '7S']);
    expect(s.hands[0].melds.every(isMeld)).toBe(true);
    expect(s.points).toBe(14);
    expect(m.result).toEqual({ winners: [0], label: '14 to 0' });
    expect(await m.entries()).toMatchObject([{ board: 'wins', seat: 0, value: 1 }]);
  });

  it('pays an undercut on a tie', () => {
    const s = settle([parseCards(`${NINE} 2H`), parseCards('4S 5S 6S 8H 8C 8D 9D TD JD 2D')], 0);
    expect(s).toMatchObject({ kind: 'undercut', winner: 1, points: 25 });
  });

  it('breaks up a meld when laying off saves more', () => {
    const s = settle(
      [parseCards('4S 5S 6S JS QS KS 2C 3C 4C AH'), parseCards('7S 8S 9S TS 9H 9C KC KD KH 2D')],
      0,
    );
    expect(s.hands[1].points).toBe(2);
    expect(s.laid.sort()).toEqual(['7S', '8S', 'TS']);
  });

  it('pays gin with no layoffs', async () => {
    const m = await holding(`${NINE} QC`, '4S 5S 7S QD QH 3C 3D 8H 2D 6C');
    await m.move(['knock', 'KS']);
    expect(m.state.scored).toMatchObject({ kind: 'gin', points: 25 + 58, laid: [] });
  });

  it('refuses an early knock', async () => {
    const m = await holding('AS 2S 3S 7H 7C 7D 9C TC 5D JH', '4S 5S 7S QD QC QH 3C 3D 8H 2D');
    expect(await m.refused(['knock', 'KS'])).toMatch(/10 or less/);
  });

  it('draws the hand with two cards left', async () => {
    const m = await holding(`${NINE} 2H`, '4S 5S 7S QD QC QH 3C 3D 8H 2D', '4D 6D');
    await m.move(['discard', 'KS']);
    expect(m.state.scored?.kind).toBe('draw');
    expect(m.result).toEqual({ winners: [], label: 'The stock ran out' });
  });

  it('plays on toward a target', async () => {
    const m = await holding(`${NINE} 2H`, '4S 5S 7S QD QC QH 3C 3D 8H 2D');
    m.state.target = 50;
    await m.move(['knock', 'KS']);
    expect(m.result).toBeNull();
    await m.move(['next'], 0);
    await m.move(['next'], 1);
    expect(m.state).toMatchObject({ hand: 1, dealer: 0, scores: [14, 0] });
    expect(m.turn).toEqual([1]);
  });

  it('refuses bad moves', async () => {
    const m = await holding(`${NINE} 2H`, '4S 5S 7S QD QC QH 3C 3D 8H 2D');
    expect(await m.refused(['discard', 'XX' as PlayingCard])).toMatch(/in your hand/);
    expect(await m.refused(['next'])).toMatch(/Finish/);
    await m.move(['discard', 'KS']);
    expect(await m.refused(['draw', 'floor' as 'stock'])).toMatch(/stock or/);
    expect(await m.refused(['discard', '4S'])).toMatch(/Draw a card/);
  });

  it('takes a useful card and goes gin', async () => {
    const m = await play(game);
    m.state.hands[0] = parseCards(`${NINE} KS`);
    m.state.pile = ['QC'];
    expect(await m.bot(0, 'hard')).toEqual(['draw', 'pile']);
    await m.move(['draw', 'pile']);
    expect(await m.bot(0, 'hard')).toEqual(['knock', 'KS']);
    expect(await m.bot(0, 'easy')).toEqual(['knock', 'KS']);
  });

  it('finishes games at every strength', async () => {
    for (const s of ['easy', 'medium', 'hard'] as const) {
      const m = await play(game, { seed: s });
      await m.autoplay(s);
      expect(m.result).not.toBeNull();
    }
  });
});
