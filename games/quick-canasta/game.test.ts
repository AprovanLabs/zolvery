import { describe, expect, it } from 'vitest';
import { parseCards as cards, type PlayingCard } from 'zolvery';
import { play } from 'zolvery/test';
import { game } from './game';
import { chosen, NONE, offers, onto, press } from './pick';
import { isCanasta, isWild, plainLay, rewind, wayOut } from './rules';
import summary from './summary';

const OTHER = '3C 5C 7C 9C JC KC';

/** Seat 0 is about to draw `next`. */
async function table(hand: string, o: { pile?: string; melds?: string[]; stock?: string } = {}) {
  const m = await play(game);
  m.state.hands = [cards(hand), cards(OTHER)];
  m.state.pile = cards(o.pile ?? '4D');
  m.state.melds = [(o.melds ?? []).map(cards), []];
  m.state.stock = cards(o.stock ?? '6D 8D TD');
  return m;
}

describe('quick canasta', () => {
  it('deals eleven cards with a wild 2 each', async () => {
    const m = await play(game);
    for (const h of m.state.hands) {
      expect(h).toHaveLength(11);
      expect(h.filter(isWild)).toHaveLength(1);
    }
    expect(m.state.stock).toHaveLength(29);
    expect(m.state.stock.filter(isWild)).toHaveLength(2);
    expect(isWild(m.state.pile[0])).toBe(false);
    expect(m.turn).toEqual([0]);
  });

  it('hides the other hand and the deck', async () => {
    const m = await play(game);
    await m.move(['draw']);
    expect((await m.view(0)).drew).toBe(m.state.drew);
    const theirs = await m.view(1);
    expect(theirs.drew).toBeNull();
    expect(theirs.counts).toEqual([12, 11]);
    const text = JSON.stringify(theirs);
    for (const c of [...m.state.hands[0], ...m.state.stock]) expect(text).not.toContain(`"${c}"`);
    expect((await m.view(null)).cards).toEqual([]);
  });

  it('takes the whole pile with a matching pair', async () => {
    const m = await table('8S 8H QS', { pile: '5D 6S 8C' });
    await m.move(['take']);
    expect(m.state.melds[0]).toEqual([cards('8S 8H 8C')]);
    expect(m.state.hands[0]).toEqual(cards('QS 5D 6S'));
    expect(m.state.pile).toEqual([]);
  });

  it('needs a natural pair to take the pile', async () => {
    const m = await table('8S 2H QS', { pile: '8C' });
    expect(await m.refused(['take'])).toMatch(/pair/);
    m.state.pile = cards('2C');
    expect(await m.refused(['take'])).toMatch(/wild/);
  });

  it('lays down sets and adds to them', async () => {
    const m = await table('7S 7H 7D 7C 2S 2H 2C 9S 9H KS');
    expect(await m.refused(['lay', [{ cards: cards('7S 7H 7D') }]])).toMatch(/Draw/);
    await m.move(['draw']);
    expect(await m.refused(['lay', [{ cards: cards('9S 9H') }]])).toMatch(/three/);
    expect(await m.refused(['lay', [{ cards: cards('KS 2S 2H') }]])).toMatch(/two matching/);
    expect(await m.refused(['lay', [{ cards: cards('KS 9S 9H') }]])).toMatch(/one rank/);
    expect(await m.refused(['lay', [{ cards: cards('2S'), onto: '9' }]])).toMatch(/Choose a set/);
    expect(await m.refused(['lay', [{ cards: cards('AS AH AD') }]])).toMatch(/in your hand/);
    await m.move(['lay', [{ cards: cards('9S 9H 2S') }, { cards: cards('7S 7H 7D') }]]);
    await m.move(['lay', [{ cards: cards('2H'), onto: '9' }]]);
    expect(await m.refused(['lay', [{ cards: cards('2C'), onto: '9' }]])).toMatch(/at most two/);
    await m.move(['lay', [{ cards: cards('7C') }]]);
    expect(m.state.melds[0]).toEqual([cards('9S 9H 2S 2H'), cards('7S 7H 7D 7C')]);
    expect((await m.summary(summary))?.scores).toEqual([18, 0]);
  });

  it('counts five cards or four naturals as a canasta', () => {
    expect(isCanasta(cards('7S 7H 7D 2C'))).toBe(false);
    expect(isCanasta(cards('7S 7H 7D 2C 2D'))).toBe(true);
    expect(isCanasta(cards('7S 7H 7D 7C'))).toBe(true);
  });

  it('keeps cards in hand until there is a canasta', async () => {
    const m = await table('7S 7H 7D');
    await m.move(['draw']);
    expect(await m.refused(['lay', [{ cards: cards('7S 7H 7D') }]])).toMatch(/need a canasta/);
    expect(await m.refused(['out'])).toMatch(/can't go out/);
    expect(plainLay(m.state.hands[0], []).melds).toEqual([]);
  });

  it('scores going out', async () => {
    const m = await table('7S 7H 7D 7C 9S 9H 2S');
    await m.move(['draw']);
    await m.move(['out']);
    expect(m.state.out).toBe(0);
    expect(m.state.pile).toEqual(cards('4D TD'));
    expect(m.state.tally).toEqual([
      { cards: 7, canastas: 10, left: 0, out: 5, total: 22 },
      { cards: 0, canastas: 0, left: 6, out: 0, total: -6 },
    ]);
    expect(m.result).toEqual({ winners: [0], label: '22 to -6' });
    expect((await m.view(0)).shown[1]).toEqual(cards(OTHER));
    expect(await m.entries()).toMatchObject([{ board: 'wins', seat: 0, value: 1 }]);
  });

  it('ends when the deck runs out', async () => {
    const m = await table('7S 9H', { stock: 'TD', melds: ['AS AH AD'] });
    await m.move(['draw']);
    await m.move(['discard', 'TD']);
    expect(m.state.out).toBeNull();
    expect(m.result).toEqual({ winners: [0], label: '1 to -6' });
  });

  it('refuses bad moves', async () => {
    const m = await table('7S 9H');
    expect(await m.refused(['discard', '7S'])).toMatch(/Draw/);
    await m.move(['draw']);
    expect(await m.refused(['draw'])).toMatch(/already/);
    expect(await m.refused(['discard', 'XX' as PlayingCard])).toMatch(/in your hand/);
    expect(await m.refused(['lay', null as any])).toMatch(/Choose/);
    await m.move(['discard', '7S']);
    expect(m.turn).toEqual([1]);
  });

  it('chooses a whole group with one tap', () => {
    const hand = cards('7S 7H 7D 9S 9H 2S 2H KS');
    const p = press(hand, [], NONE, '7H');
    expect(chosen(hand, p)).toEqual(cards('7S 7H 7D'));
    expect(offers(hand, [], p).map((o) => [o.extra, o.canasta])).toEqual([
      [0, false],
      [2, true],
    ]);
    const q = press(hand, [], p, '9S');
    expect(offers(hand, [], q)[0].lay.cards).toEqual(cards('9S 9H 2S'));
    expect(press(hand, [], q, '9H')).toEqual(NONE);
    const w = press(hand, [], NONE, '2H');
    expect(chosen(hand, press(hand, [], w, '9S'))).toEqual(cards('9S 9H 2H'));
    const meld = cards('AS AH AD');
    expect(onto(hand, [meld], w, meld)).toEqual({ cards: ['2H'], onto: 'A' });
    expect(offers(hand, [], press(hand, [], NONE, 'KS'))).toEqual([]);
  });

  it('finds a way out', () => {
    const melds = [cards('7S 7H 7D 7C')];
    expect(wayOut(cards('9S 9H 2S KS'), melds)?.hand).toEqual(['KS']);
    expect(wayOut(cards('9S QS KS'), melds)).toBeNull();
  });

  it('replays the table', async () => {
    const m = await table('8S 8H 6H 6C QS', { pile: '5D 6S 8C' });
    await m.move(['take']);
    await m.move(['lay', [{ cards: cards('6H 6C 6S') }]]);
    await m.move(['discard', 'QS']);
    await m.move(['draw']);
    const v = await m.view(0);
    expect(rewind(v, 0)).toEqual({
      pile: cards('5D 6S 8C'),
      stock: 3,
      counts: [5, 6],
      melds: [[], []],
    });
  });

  it('takes the pile and goes out as the computer', async () => {
    const m = await table('8S 8H 8D 2S QS', { pile: '8C' });
    expect(await m.bot(0, 'hard')).toEqual(['take']);
    await m.move(['take']);
    await m.move((await m.bot(0, 'hard'))!);
    expect(await m.bot(0, 'hard')).toEqual(['discard', 'QS']);
  });

  it('finishes games at every strength', async () => {
    for (const s of ['easy', 'medium', 'hard'] as const) {
      const m = await play(game, { seed: s });
      await m.autoplay(s);
      expect(m.result).not.toBeNull();
    }
  });
});
