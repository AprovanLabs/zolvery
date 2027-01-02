import { describe, expect, it } from 'vitest';
import { parseCards } from 'zolvery';
import { play } from 'zolvery/test';
import { bestSuit } from './bot';
import { game } from './game';
import mini from './mini';
import * as r from './rules';
import summary from './summary';

const HANDS = ['5S 4S 3S 2H AH', '5H 4H 9C 2S 3C', '6D 3D KD 7S 4C', '2C 8C QC 9D 5D'].map(
  parseCards,
);

async function table(bids: string, hands = '3') {
  const m = await play(game, { seats: 4, settings: { hands } });
  m.state.hands = HANDS.map((h) => h.slice());
  const list = parseCards(bids);
  for (let i = 0; i < 4; i++) await m.move(['bid', list[i]], i);
  return m;
}

describe('truf', () => {
  it('reads bids from cards and breaks ties by suit', () => {
    expect(parseCards('JS QC KH AD 7C TS').map(r.bidOf)).toEqual([0, 0, 0, 1, 7, 10]);
    expect(r.topBidder(parseCards('5C 5D 5H 4S'))).toBe(2);
    expect(r.topBidder(parseCards('5H 5S 2D 2C'))).toBe(1);
    expect(r.bidCard(parseCards('KS JS 4S'), 0, 'S')).toBe('JS');
  });

  it('scores the difference either way', () => {
    expect(r.modeOf(14)).toBe('chase');
    expect(r.modeOf(12)).toBe('dodge');
    expect(r.modeOf(13)).toBe(null);
    expect(r.scoreOf('chase', 4, 6)).toBe(2);
    expect(r.scoreOf('dodge', 4, 6)).toBe(-2);
    expect(r.scoreOf('dodge', -1, 1)).toBe(-2);
  });

  it('keeps bids secret until all are in', async () => {
    const m = await play(game, { seats: 3 });
    expect(m.state.hands.flat().some((c) => c[1] === 'C')).toBe(false);
    await m.refused(['bid', m.state.hands[1][0]], 0);
    const card = m.state.hands[0][0];
    await m.move(['bid', card], 0);
    await m.refused(['bid', card], 0);
    expect((await m.view(0)).mine).toBe(card);
    const other = await m.view(1);
    expect(other.bidders).toEqual([0]);
    expect(JSON.stringify(other)).not.toContain(`"${card}"`);
    expect((await m.view(null)).cards).toEqual([]);
    expect((await m.mini(mini, { seat: 1, summary })).taps.length).toBeGreaterThan(0);
  });

  it('hides trumps until the trick ends', async () => {
    const m = await table('5S 5H 6D 2C');
    expect(m.state).toMatchObject({ phase: 'play', trump: 'D', mode: 'chase', top: 2 });
    await m.refused(['play', '6D']);
    await m.move(['play', '4C']);
    await m.move(['play', '8C']);
    await m.move(['play', '2H']);
    await m.move(['play', '3C']);
    expect(m.state.lastTrick?.winner).toBe(3);
    await m.move(['play', '2C']);
    await m.move(['play', '3S']);
    await m.move(['play', '9C']);
    await m.move(['play', 'KD']);
    expect(m.state.tricks).toEqual([0, 0, 1, 1]);
    await m.move(['play', '7S']);
    await m.move(['play', '9D']);
    expect((await m.view(0)).trick[1].card).toBe(null);
    expect((await m.view(3)).trick[1].card).toBe('9D');
    expect(JSON.stringify(await m.view(0))).not.toContain('"9D"');
    await m.mini(mini, { seat: 0, summary });
    await m.mini(mini, { watching: true, summary });
  });

  it('lets the top bidder break a total of 13', async () => {
    const m = await table('5S 3C 3D 2C');
    expect(m.state.phase).toBe('shift');
    expect(m.turn).toEqual([0]);
    await m.mini(mini, { seat: 0, summary });
    await m.refused(['shift', 0]);
    await m.move(['shift', -1]);
    expect(m.state.bids).toEqual([4, 2, 2, 1]);
    expect(m.state.mode).toBe('dodge');
  });

  it('values a strong hand and ends after the last hand', async () => {
    expect(
      bestSuit(parseCards('AS KS QS JS TS 9S AH KH 2H AC 3C 4C 2D'), 4).tricks,
    ).toBeGreaterThan(7);
    const m = await table('5S 5H 6D 2C', '1');
    await m.autoplay('hard');
    expect(r.sum(m.state.tricks)).toBe(5);
    expect(m.result).toBeTruthy();
    expect((await m.summary(summary))?.scores).toHaveLength(4);
    await m.mini(mini, { seat: 0, summary });
  });
});
