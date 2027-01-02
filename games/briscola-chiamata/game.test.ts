import { describe, expect, it } from 'vitest';
import { parseCards } from 'zolvery';
import { play } from 'zolvery/test';
import { bestSuit, chooseCall, suspicion } from './bot';
import { game } from './game';
import mini from './mini';
import * as r from './rules';
import summary from './summary';

/** Seat 0 calls the ace of spades, which seat 2 holds. */
async function table(hands = '3') {
  const m = await play(game, { settings: { hands } });
  const fixed = ['3S 2C', '4C 5C', 'AS 6C', '7C AC', '3C KC'].map(parseCards);
  const rest = r.PACK.filter((c) => !fixed.flat().includes(c));
  m.state.hands = fixed.map((h, i) => h.concat(rest.slice(i * 6, i * 6 + 6)));
  await m.move(['bid', 71]);
  for (let i = 0; i < 4; i++) await m.move(['pass']);
  await m.move(['call', 'AS']);
  return m;
}

describe('briscola chiamata', () => {
  it('ranks threes under aces and counts 120 points', () => {
    expect(r.PACK).toHaveLength(40);
    expect(r.PACK.reduce((a, c) => a + r.points(c), 0)).toBe(r.TOTAL);
    expect(r.power('3H')).toBeGreaterThan(r.power('KH'));
    expect(r.topMissing(parseCards('AS 3S'), 'S')).toBe('KS');
  });

  it('scores both sides and raises the stakes', () => {
    expect(r.scoreHand(61, 0, 2, [40, 20, 21, 20, 19])).toEqual({
      took: 61,
      made: true,
      change: [2, -1, 1, -1, -1],
    });
    expect(r.scoreHand(81, 1, 0, [30, 50, 20, 10, 10]).change).toEqual([-3, -6, 3, 3, 3]);
  });

  it('runs an auction and gives the last seat the lowest bid', async () => {
    const m = await play(game);
    await m.refused(['bid', 65]);
    expect((await m.mini(mini, { seat: 0, summary })).taps.length).toBe(6);
    for (let i = 0; i < 4; i++) await m.move(['pass']);
    expect(m.state).toMatchObject({ phase: 'call', caller: 4, bid: 61, turn: 4 });
    await m.refused(['call', m.state.hands[4][0]]);
    await m.refused(['call', '9S']);
    expect((await m.mini(mini, { seat: 4, summary })).taps).toHaveLength(32);
    await m.mini(mini, { seat: 0, summary });
  });

  it('keeps the partner secret until the called card is played', async () => {
    const m = await table();
    expect(m.state).toMatchObject({ caller: 0, partner: 2, trump: 'S', turn: 0 });
    expect((await m.view(0)).partner).toBe(null);
    expect((await m.view(null)).partner).toBe(null);
    expect((await m.view(2)).partner).toBe(2);
    expect(JSON.stringify(await m.view(1))).not.toContain('hands');
    await m.mini(mini, { seat: 2, summary });
    await m.move(['play', '2C']);
    await m.move(['play', '4C']);
    await m.move(['play', 'AS']);
    expect((await m.view(0)).partner).toBe(2);
    await m.mini(mini, { seat: 3, summary });
    await m.mini(mini, { watching: true, summary });
    await m.move(['play', 'AC']);
    await m.move(['play', '3C']);
    expect(m.state.lastTrick).toMatchObject({ winner: 2, points: 32 });
    expect(m.state.taken[2]).toBe(32);
  });

  it('lets computers guess the partner from play', async () => {
    const m = await table();
    for (const c of parseCards('3S 4C 6C AC 3C')) await m.move(['play', c]);
    const odds = suspicion(await m.view(0), 0);
    expect(odds[3]).toBeGreaterThan(odds[2]);
    expect(odds[0]).toBe(0);
    const strong = parseCards('3H KH QH JH 7H 5H AC 2C');
    expect(bestSuit(strong)).toBe('H');
    expect(chooseCall({ ...(await m.view(0)), cards: strong })).toBe('AH');
  });

  it('breaks a tie on card points', async () => {
    const m = await table('2');
    const s = { ...m.state, phase: 'over' as const, scores: [2, 2, 0, -2, -2] };
    s.gathered = [40, 50, 90, 30, 40];
    expect(r.outcome(s)).toEqual({ winners: [1], label: 'Won at 2 on card points' });
    s.scores = [0, 0, 3, -1, -2];
    expect(r.outcome(s)).toEqual({ winners: [2], label: 'Won with 3' });
  });

  it('plays a whole game', async () => {
    const m = await table('2');
    await m.autoplay('easy');
    expect(m.state.hand).toBe(2);
    expect(m.state.taken.reduce((a, b) => a + b, 0)).toBe(120);
    expect(m.state.gathered.reduce((a, b) => a + b, 0)).toBe(240);
    expect(m.result?.winners.length).toBeGreaterThan(0);
    expect((await m.summary(summary))?.scores).toHaveLength(5);
    await m.mini(mini, { seat: 0, summary });
  });
});
