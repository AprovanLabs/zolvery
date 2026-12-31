import { describe, expect, it } from 'vitest';
import { parseCards } from 'zolvery';
import { play } from 'zolvery/test';
import { estimate } from './bot';
import { game } from './game';
import { legal, scoreSide } from './rules';
import summary from './summary';

describe('spades', () => {
  it('scores contracts, bags, and nil', () => {
    expect(scoreSide([3, 2, 4, 2], [4, 2, 4, 3], 0, 0).total).toBe(71);
    expect(scoreSide([4, 2, 4, 2], [3, 3, 4, 3], 0, 0).total).toBe(-80);
    expect(scoreSide([3, 2, 3, 2], [4, 2, 4, 3], 0, 9)).toMatchObject({ penalty: 100, total: -38 });
    expect(scoreSide([0, 4, 5, 4], [0, 4, 5, 4], 0, 0).total).toBe(150);
    expect(scoreSide([0, 4, 5, 4], [1, 4, 4, 4], 0, 0).total).toBe(-149);
  });

  it('keeps spades back until broken', () => {
    const hand = parseCards('AS 2H');
    expect(legal(hand, [], false)).toEqual(['2H']);
    expect(legal(hand, [], true)).toHaveLength(2);
    expect(legal(['AS'], [], false)).toEqual(['AS']);
  });

  it('takes four bids and hides hands', async () => {
    const m = await play(game);
    await m.refused(['bid', 14]);
    await m.refused(['bid', '3']);
    await m.refused(['play', m.state.hands[0][0]]);
    for (let i = 0; i < 4; i++) await m.move(['bid', 3]);
    expect(m.state.phase).toBe('play');
    expect(m.turn).toEqual([0]);
    await m.refused(['play', m.state.hands[1][0]]);
    const text = JSON.stringify(await m.view(0));
    for (const c of m.state.hands[2]) expect(text).not.toContain(`"${c}"`);
    expect((await m.view(null)).cards).toEqual([]);
  });

  it('values a strong hand', () => {
    expect(estimate(parseCards('AS KS QS JS TS 9S AH KH 2H AC 3C 4C 2D'))).toBeGreaterThan(7);
  });

  it('gives both partners the win', async () => {
    const m = await play(game, { settings: { target: '0' } });
    m.state.scores = [5, 0];
    await m.autoplay('hard');
    const w = m.result!.winners;
    expect(w).toHaveLength(2);
    expect(w[1] - w[0]).toBe(2);
    expect(await m.entries()).toHaveLength(2);
    expect((await m.summary(summary))?.scores).toHaveLength(4);
  });
});
