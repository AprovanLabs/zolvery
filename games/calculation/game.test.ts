import { describe, expect, it } from 'vitest';
import { aceLow, type PlayingCard, parseCards, type Suit } from 'zolvery';
import { play } from 'zolvery/test';
import { game } from './game';
import { built, DECK, SEQUENCES, WASTE } from './rules';

const LETTERS = 'A23456789TJQK';
const home = (f: number, n: number) =>
  SEQUENCES[f].slice(0, n).map((r) => `${LETTERS[r - 1]}${'CDHS'[f] as Suit}` as PlayingCard);

async function at(card: string, stock: string, waste: string[] = [], daily = false) {
  const m = await play(game, { daily });
  m.state.homes = [0, 1, 2, 3].map((f) => home(f, 1));
  m.state.card = card ? parseCards(card)[0] : null;
  m.state.stock = parseCards(stock);
  m.state.waste = [0, 1, 2, 3].map((i) => parseCards(waste[i] ?? ''));
  return m;
}
const go = (from: number, to: number): ['play', { from: number; to: number }] => [
  'play',
  { from, to },
];

describe('calculation', () => {
  it('counts each foundation through every rank to a king', () => {
    expect(SEQUENCES[1]).toEqual([2, 4, 6, 8, 10, 12, 1, 3, 5, 7, 9, 11, 13]);
    expect(SEQUENCES[2]).toEqual([3, 6, 9, 12, 2, 5, 8, 11, 1, 4, 7, 10, 13]);
    expect(SEQUENCES[3]).toEqual([4, 8, 12, 3, 7, 11, 2, 6, 10, 1, 5, 9, 13]);
    for (const s of SEQUENCES) expect(new Set(s).size).toBe(13);
  });

  it('lays out four foundations and hides the deck', async () => {
    const m = await play(game, { daily: false });
    expect(m.state.homes.map((h) => aceLow(h[0]))).toEqual([1, 2, 3, 4]);
    expect(m.state.waste).toHaveLength(4);
    expect(new Set([...m.state.homes.flat(), m.state.card, ...m.state.stock]).size).toBe(52);
    const v = await m.view(0);
    expect(v.left).toBe(47);
    expect(JSON.stringify(v)).not.toContain(`"${m.state.stock[0]}"`);
    expect((await play(game, { daily: false, settings: { piles: '3' } })).state.waste).toHaveLength(
      3,
    );
    expect((await play(game, { daily: true, settings: { piles: '3' } })).state.waste).toHaveLength(
      4,
    );
  });

  it('builds by rank in any suit and turns the next card', async () => {
    const m = await at('8H', 'KS 6D');
    await m.move(go(DECK, 3));
    expect(m.state.homes[3]).toEqual(['4S', '8H']);
    expect(m.state.card).toBe('KS');
    await m.move(go(DECK, WASTE + 1));
    expect(m.state.waste[1]).toEqual(['KS']);
    await m.move(go(DECK, 2));
    expect(m.state.card).toBeNull();
  });

  it('builds only from the top of a waste pile', async () => {
    const m = await at('KS', 'KD', ['2H 8D']);
    expect(await m.refused(go(WASTE, 0))).toMatch(/needs a 2/);
    expect(await m.refused(go(WASTE, WASTE + 1))).toMatch(/can't go/);
    await m.move(go(WASTE, 3));
    await m.move(go(WASTE, 0));
    expect(built(m.state)).toBe(6);
  });

  it('refuses bad moves', async () => {
    const m = await at('KS', 'KD');
    expect(await m.refused(go(DECK, 3))).toMatch(/needs an 8/);
    expect(await m.refused(go(0, 1))).toMatch(/can't go/);
    expect(await m.refused(go(DECK, 9))).toMatch(/can't go/);
    expect(await m.refused(['play', null])).toMatch(/can't go/);
    expect(await m.refused(['undo'])).toMatch(/undo/);
    expect(await m.refused(['finish'])).toMatch(/still have moves/);
  });

  it('undoes freely in practice', async () => {
    const m = await at('8H', 'KS');
    await m.move(go(DECK, 3));
    await m.move(go(DECK, WASTE));
    await m.move(['undo']);
    await m.move(['undo']);
    expect(m.state.card).toBe('8H');
    expect(m.state.stock).toEqual(['KS']);
    expect(built(m.state)).toBe(4);
  });

  it('keeps turned cards turned in the daily deal', async () => {
    const m = await at('KS', 'KD', ['8H'], true);
    await m.move(go(WASTE, 3));
    await m.move(['undo']);
    await m.move(go(WASTE, 3));
    await m.move(go(DECK, WASTE));
    expect(await m.refused(['undo'])).toMatch(/next is turned/);
  });

  it('waits when stuck while a move can be undone', async () => {
    const m = await at('KS', '');
    await m.move(go(DECK, WASTE));
    expect(m.result).toBeNull();
    expect(await m.bot()).toEqual(['finish']);
    await m.move(['finish']);
    expect(m.result).toEqual({ winners: [], label: 'Built 4 of 52 cards' });
    expect(await m.entries()).toEqual([]);

    const d = await at('4H', '', ['KS'], true);
    d.state.homes[0] = home(0, 2);
    await d.move(go(DECK, 1));
    await d.move(['finish']);
    expect(await d.entries()).toMatchObject([{ board: 'today', value: 6 }]);
  });

  it('wins when every card is built', async () => {
    const m = await at('KS', '');
    m.state.homes = [home(0, 12), home(1, 13), home(2, 13), home(3, 13)];
    await m.move(go(DECK, 0));
    expect(m.result).toEqual({ winners: [0], label: 'All 52 cards built' });
  });

  it('finds the order that builds the most', async () => {
    // The 4 fits two foundations, and only one order frees the 6.
    const m = await at('', '', ['6H 4D']);
    m.state.homes[0] = home(0, 3);
    m.state.homes[2] = home(2, 2);
    expect(await m.bot()).toEqual(go(WASTE, 1));
  });

  it('plays a whole deal', async () => {
    const m = await play(game, { daily: true });
    await m.autoplay('hard');
    expect(m.result).not.toBeNull();
    expect(built(m.state)).toBeGreaterThan(15);
  });
});
