import { describe, expect, it } from 'vitest';
import { parseCards } from 'zolvery';
import { play, type TestMatch } from 'zolvery/test';
import { strategy } from './bot';
import { game } from './game';
import { count, HANDS, START, total } from './table';

type M = TestMatch<typeof game>;

/** Deals a hand and replaces its cards. */
async function rigged(mine: string, dealer: string, next = '2C 3C 4C', stake = 10, seats = 1) {
  const m = await play(game, { seats });
  for (let i = 0; i < seats; i++) await m.move(['stake', stake], i);
  // Undo anything a dealt 21 settled, so the chosen cards decide.
  const s = m.state;
  Object.assign(s, { hand: 1, phase: 'play', turn: 0 });
  s.staked = s.players.map(() => stake);
  for (const p of s.players) Object.assign(p, { points: START - stake, stake, outcome: null });
  m.match.turn = [0];
  m.state.players[0].cards = parseCards(mine);
  m.state.dealer = parseCards(dealer);
  m.state.deck = parseCards(next);
  return m;
}

const outcome = (m: M, seat = 0) => [m.state.players[seat].outcome, m.state.players[seat].points];

describe('blackjack totals', () => {
  it.each([
    ['AS KH', 21, true],
    ['AS 6H', 17, true],
    ['AS 6H TC', 17, false],
    ['AS AH 9C', 21, true],
    ['AS AH AC AD', 14, true],
    ['JS QH KC', 30, false],
  ])('%s is %i', (cards, n, soft) => {
    expect(count(parseCards(cards))).toEqual({ total: n, soft });
  });
});

describe('blackjack', () => {
  it('accepts only whole stakes a seat can cover', async () => {
    const m = await play(game, { seats: 2 });
    for (const bad of [0, -5, 2.5, '10', null]) await m.refused(['stake', bad]);
    expect(await m.refused(['stake', START + 1])).toMatch(/only have/);
    expect(await m.refused(['hit'])).toMatch(/Stake/);
    await m.move(['stake', 20], 0);
    expect(m.state.players[0].points).toBe(80);
    expect(m.turn).toEqual([1]);
    await m.move(['sitOut'], 1);
    expect(m.state.players[0].cards).toHaveLength(2);
    expect(m.state.players[1].cards).toHaveLength(0);
  });

  it('keeps a lone player in the game and moves on when everyone sits out', async () => {
    const solo = await play(game);
    expect(await solo.refused(['sitOut'])).toMatch(/Stake/);
    const m = await play(game, { seats: 2 });
    await m.move(['sitOut'], 0);
    await m.move(['sitOut'], 1);
    expect(m.state).toMatchObject({ hand: 2, phase: 'stake', dealer: [] });
  });

  it('hides the hole card and the deck', async () => {
    const m = await rigged('TS 6H', '9C 7D');
    for (const seat of [0, null]) {
      const v = await m.view(seat);
      expect(v.dealer).toEqual(['9C', null]);
      expect(JSON.stringify(v)).not.toMatch(/7D|2C/);
    }
    await m.move(['stand']);
    expect((await m.view(0)).dealer).toEqual(['9C', '7D', '2C']);
  });

  it('pays even points, pushes ties, and takes losses', async () => {
    const win = await rigged('AS KH', 'TC 9D');
    await win.move(['stand']);
    expect(outcome(win)).toEqual(['win', 110]);
    const push = await rigged('TS 9H', 'TC 9D');
    await push.move(['stand']);
    expect(outcome(push)).toEqual(['push', 100]);
    const lose = await rigged('TS 8H', 'TC 9D');
    await lose.move(['stand']);
    expect(outcome(lose)).toEqual(['lose', 90]);
    const broke = await rigged('TS 2H', 'TC 6D', '9S');
    await broke.move(['stand']);
    expect(outcome(broke)).toEqual(['win', 110]);
  });

  it('stands the dealer on soft 17 and when the deck runs out', async () => {
    const soft = await rigged('TS 8H', 'AC 6D');
    await soft.move(['stand']);
    expect(soft.state.dealer).toHaveLength(2);
    const dry = await rigged('TS 8H', '5C 6D', '2C');
    await dry.move(['stand']);
    expect(total(dry.state.dealer)).toBe(13);
    expect(outcome(dry)).toEqual(['win', 110]);
  });

  it('loses a bust even when the dealer busts too', async () => {
    const m = await rigged('TS 6H', 'TC 6D', '9S 9H', 10, 2);
    m.state.players[1].cards = parseCards('TH 8H');
    await m.move(['hit']);
    expect(m.turn).toEqual([1]);
    await m.move(['stand']);
    expect(outcome(m, 0)).toEqual(['bust', 90]);
    expect(outcome(m, 1)).toEqual(['win', 110]);
  });

  it('doubles on the first two cards only', async () => {
    const m = await rigged('6S 5H', 'TC 8D', 'TS');
    await m.move(['double']);
    expect(m.state.staked).toEqual([20]);
    expect(outcome(m)).toEqual(['win', 120]);
    const late = await rigged('2S 3H', 'TC 8D', '4S 5S');
    await late.move(['hit']);
    expect(await late.refused(['double'])).toMatch(/first two/);
    const poor = await rigged('6S 5H', 'TC 8D', 'TS', 60);
    expect(await poor.refused(['double'])).toMatch(/Not enough/);
  });

  it('ends after the last hand or when the points run out', async () => {
    const last = await rigged('TS 9H', 'TC 8D');
    last.state.hand = HANDS;
    await last.move(['stand']);
    expect(last.result).toEqual({ winners: [0], label: 'Finished with 110 points' });
    const out = await rigged('TS 7H', 'TC 8D', '2C', START);
    await out.move(['stand']);
    expect(out.result).toEqual({ winners: [], label: 'Out of points' });
  });

  it('skips seats with no points', async () => {
    const m = await rigged('TS 7H', 'TC 8D', '2C', 10, 2);
    m.state.players[0].points = 0;
    m.state.players[1].cards = parseCards('TH 9H');
    await m.move(['stand']);
    await m.move(['stand']);
    expect(m.turn).toEqual([1]);
  });

  it('deals the same cards to everyone on the same seed', async () => {
    const a = await play(game, { seed: 'day', daily: true });
    const b = await play(game, { seed: 'day', daily: true });
    await a.move(['stake', 5]);
    await b.move(['stake', 50]);
    expect(a.state.dealer).toEqual(b.state.dealer);
    if (a.state.phase === 'play') await a.move(['hit']);
    if (a.state.phase === 'play') await a.move(['stand']);
    if (b.state.phase === 'play') await b.move(['stand']);
    await a.move(['stake', 5]);
    await b.move(['stake', 5]);
    expect(a.state.dealer.slice(0, 2)).toEqual(b.state.dealer.slice(0, 2));
  });

  it('feeds each board the right matches', async () => {
    const daily = await play(game, { daily: true });
    await daily.autoplay();
    expect(await daily.entries()).toMatchObject([
      { board: 'today', value: daily.state.players[0].points },
    ]);
    const solo = await play(game, { daily: false });
    await solo.autoplay();
    expect(await solo.entries()).toEqual([]);
    const duel = await rigged('TS 9H', 'TC 8D', '2C', 10, 2);
    duel.state.players[1].cards = parseCards('TH 7H');
    duel.state.hand = HANDS;
    await duel.move(['stand']);
    await duel.move(['stand']);
    expect(await duel.entries()).toMatchObject([{ board: 'wins', seat: 0, value: 1 }]);
  });

  it('finishes at every strength', async () => {
    for (const level of ['easy', 'medium', 'hard'] as const) {
      const m = await play(game, { seats: [null, level, level] });
      await m.autoplay(level);
      expect(m.result).not.toBeNull();
    }
  });

  it('plays basic strategy on hard', () => {
    expect(strategy(11, false, 6, true)).toBe('double');
    expect(strategy(11, false, 6, false)).toBe('hit');
    expect(strategy(13, false, 5, true)).toBe('stand');
    expect(strategy(13, false, 10, true)).toBe('hit');
    expect(strategy(18, true, 9, false)).toBe('hit');
    expect(strategy(19, true, 1, true)).toBe('stand');
  });
});
