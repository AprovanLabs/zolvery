import { describe, expect, it } from 'vitest';
import { refuse } from '../core';
import { chance } from '../runtime/chance';
import { deck, type PlayingCard, parseCards } from './cards';
import { type DrawTable, drawTurns } from './drawturns';

const random = chance('ab'.repeat(32));
const c = parseCards;

function table<N = any>(
  hands: string[],
  pile: string,
  stock: string,
  step: 'draw' | 'discard' = 'draw',
): DrawTable<PlayingCard, N> {
  const p = c(pile);
  return {
    turn: 0,
    direction: 1,
    step,
    pile: p,
    latest: Math.min(1, p.length),
    current: null,
    plays: [],
    reshuffles: 0,
    closing: null,
    over: false,
    hands: hands.map(c),
    stock: c(stock),
    drawn: hands.map(() => []),
  };
}

describe('drawTurns', () => {
  it('deals hands and turns up a card', () => {
    const turns = drawTurns();
    const t = turns.deal(deck('standard', random), { seats: 3, each: 5, turn: 1 });
    expect(t.hands.map((h) => h.length)).toEqual([5, 5, 5]);
    expect(t.pile).toHaveLength(1);
    expect(t.stock).toHaveLength(36);
    expect(t.turn).toBe(1);
    expect(t.step).toBe('draw');
  });

  it('draws, discards, and passes the turn', () => {
    const turns = drawTurns();
    const t = table(['2C 3C', '4C 5C'], '9H', 'KS QS');
    expect(() => turns.discard(t, '2C', random)).toThrow(/Draw a card first/);
    expect(() => turns.draw(t, 'moon', random)).toThrow(/can't be taken/);
    turns.draw(t, 'stock', random);
    expect(t.hands[0]).toEqual(c('2C 3C KS'));
    expect(() => turns.draw(t, 'stock', random)).toThrow(/Discard a card first/);
    expect(() => turns.ready(t)).toThrow(/Finish your turn/);
    expect(() => turns.discard(t, '4C', random)).toThrow(/in your hand/);
    expect(() => turns.discard(t, ['2C', '3C'], random)).toThrow(/one card/);
    expect(() => turns.discard(t, [], random)).toThrow(/Choose a card/);
    turns.discard(t, '2C', random);
    expect(t.pile).toEqual(c('9H 2C'));
    expect(t.turn).toBe(1);
    expect(t.plays).toEqual([{ seat: 0, drew: 1, took: null, discarded: ['2C'] }]);
  });

  it('keeps a taken card for the turn and remembers who holds it', () => {
    const turns = drawTurns();
    const t = table(['2C 3C', '4C 5C'], '9H', 'KS QS');
    turns.draw(t, 'pile', random);
    expect(turns.locked(t)).toBe('9H');
    expect(() => turns.discard(t, '9H', random)).toThrow(/just took/);
    turns.discard(t, '2C', random);
    expect(turns.known(t, 0)).toEqual(['9H']);
    turns.play(t, '4C', 'stock', random);
    turns.play(t, '9H', 'stock', random);
    expect(turns.known(t, 0)).toEqual([]);
  });

  it('discards several cards first and offers the discard before', () => {
    const turns = drawTurns<DrawTable>({
      first: 'discard',
      take: 'latest',
      most: 5,
      check: (cards) => cards.slice().sort(),
    });
    const t = table(['5C 6C 7C 9D', '2H 3H'], 'AS', 'KS QS', 'discard');
    expect(() => turns.discard(t, ['5C', '5C'], random)).toThrow(/in your hand/);
    turns.discard(t, ['7C', '5C', '6C'], random);
    expect(turns.offers(t)).toEqual(['AS']);
    expect(() => turns.draw(t, '5C', random)).toThrow(/can't be taken/);
    turns.draw(t, 'AS', random);
    expect(t.pile).toEqual(c('5C 6C 7C'));
    expect(turns.offers(t)).toEqual(c('5C 6C 7C'));
    turns.play(t, '2H', '6C', random);
    expect(t.hands[1]).toEqual(c('3H 6C'));
    expect(turns.offers(t)).toEqual(['2H']);
  });

  it('offers only the ends of a discard', () => {
    const turns = drawTurns<DrawTable>({ first: 'discard', take: 'ends', most: 4 });
    const t = table(['5C 6C 7C', '2H'], 'AS', 'KS', 'discard');
    turns.play(t, c('5C 6C 7C'), 'stock', random);
    expect(turns.offers(t)).toEqual(c('5C 7C'));
  });

  it('refills by itself, reshuffles, reverses, and keeps notes', () => {
    type S = DrawTable<PlayingCard, number> & { total: number };
    const turns = drawTurns<S>({
      first: 'discard',
      take: 'none',
      auto: true,
      reshuffles: 1,
      onDiscard(s, play) {
        s.total += 1;
        turns.note(s, s.total);
        if (play.discarded[0][0] === '4') turns.reverse(s);
      },
    });
    const t: S = { ...table<number>(['4C 5C', '6C', '7C'], '2D 3D', '', 'discard'), total: 0 };
    expect(turns.offers(t)).toEqual([]);
    turns.discard(t, '4C', random);
    expect(t.turn).toBe(2);
    expect(t.pile).toEqual(c('3D 4C'));
    expect(t.hands[0]).toEqual(c('5C 2D'));
    expect(t.reshuffles).toBe(1);
    expect(t.plays[0].note).toBe(1);
    expect(turns.canDraw(t)).toBe(false);
    turns.discard(t, '7C', random);
    expect(t.plays[1].drew).toBe(0);
    expect(t.turn).toBe(1);
  });

  it('swaps a held card and gives everyone a last turn', () => {
    const turns = drawTurns<DrawTable>({ hold: true });
    const t = table(['2C 3C', '4C 5C', '6C 7C'], '9H', 'KS QS JS TS');
    turns.draw(t, 'stock', random);
    expect(t.hands[0]).toEqual(c('2C 3C'));
    expect(turns.see(t, 0).drawn).toEqual(['KS']);
    expect(() => turns.swap(t, 2, random)).toThrow(/Choose a card/);
    turns.swap(t, 1, random);
    expect(t.hands[0]).toEqual(c('2C KS'));
    expect(t.plays[0]).toMatchObject({ at: 1, discarded: ['3C'] });
    turns.lastRound(t);
    turns.pass(t, random);
    turns.draw(t, 'pile', random);
    expect(() => turns.discard(t, '3C', random)).toThrow(/just took/);
    turns.swap(t, 0, random);
    expect(t.over).toBe(false);
    turns.play(t, 'QS', 'stock', random);
    expect(t.over).toBe(true);
    expect(() => turns.draw(t, 'stock', random)).toThrow(/over/);
  });

  it('ends mid-turn and skips seats that are out', () => {
    const turns = drawTurns<DrawTable>({
      first: 'discard',
      auto: true,
      active: (_, seat) => seat !== 1,
      check: (cards) => {
        if (cards[0] === '3C') refuse('Not that one');
      },
      onDiscard: (s, play) => {
        if (play.discarded[0] === '8C') turns.end(s);
      },
    });
    const t = table(['2C 3C', '4C', '8C 9C'], '', 'KS QS', 'discard');
    expect(() => turns.discard(t, '3C', random)).toThrow(/Not that one/);
    turns.discard(t, '2C', random);
    expect(t.turn).toBe(2);
    turns.discard(t, '8C', random);
    expect(t.over).toBe(true);
    expect(t.stock).toEqual(['QS']);
    expect(t.plays).toHaveLength(2);
    expect(t.current).toBeNull();
  });

  it('hides other hands and the stock', () => {
    type S = DrawTable & { round: number };
    const turns = drawTurns<S>();
    const t: S = { ...table(['2C', '4C 5C'], '9H', 'KS QS'), round: 3 };
    turns.draw(t, 'stock', random);
    const v = turns.see(t, 1);
    expect(v).toMatchObject({ round: 3, cards: c('4C 5C'), counts: [2, 2], stock: 1, drawn: [] });
    expect(JSON.stringify(v)).not.toMatch(/KS|QS|2C/);
    expect(turns.see(t, null).cards).toEqual([]);
    expect(turns.canDraw(v)).toBe(true);
  });

  it('lists unseen cards', () => {
    const turns = drawTurns();
    const t = table(['2C', '3C'], '4C', '2C');
    expect(turns.unseen(turns.see(t, 0), c('2C 2C 3C 4C'))).toEqual(c('2C 3C'));
  });
});
