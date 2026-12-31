import { describe, expect, it } from 'vitest';
import { parseCards } from 'zolvery';
import { play } from 'zolvery/test';
import { game } from './game';
import { arrange, extend, gain, plan } from './rules';
import summary from './summary';

const meld = (t: string) => arrange(parseCards(t), () => 0);

describe('rummy 500', () => {
  it('knows sets and runs', () => {
    expect(meld('7S 7H 7C')?.run).toBe(false);
    expect(meld('QS KS AS')?.low).toBe(12);
    expect(meld('AS 2S 3S')?.low).toBe(1);
    expect(meld('KS AS 2S')).toBeNull();
    expect(gain([], { cards: parseCards('AS 2S 3S'), onto: -1 })).toBe(15);
    expect(gain([], { cards: parseCards('AS AH AC'), onto: -1 })).toBe(45);
    expect(extend(meld('2S 3S 4S')!, ['AS'], 1)?.low).toBe(1);
    expect(extend(meld('AS 2S 3S')!, ['KS'], 1)).toBeNull();
    expect(plan(parseCards('4S 5S 6S 7S 9H 9C 9D'), [])).toHaveLength(3);
  });

  it('digs into the discards', async () => {
    const m = await play(game);
    expect(m.state.hands[0]).toHaveLength(13);
    m.state.hands[0] = parseCards('5H 6H 9C');
    m.state.pile = parseCards('2C 7H KD');
    await m.refused(['take', 0]);
    await m.refused(['take', 9]);
    await m.refused(['discard', '9C']);
    await m.move(['take', 1]);
    expect(m.state.pile).toEqual(['2C']);
    expect(m.state.hands[0].sort()).toEqual(['9C', 'KD']);
    expect(m.state.laid[0]).toBe(15);
    await m.refused(['lay', [{ cards: ['9C'], onto: 0 }]]);
    await m.refused(['lay', [null]]);
    await m.move(['discard', 'KD']);
    expect(m.turn).toEqual([1]);
  });

  it('scores a hand when someone goes out', async () => {
    const m = await play(game, { settings: { target: '0' } });
    m.state.hands = [parseCards('KS KH'), parseCards('AC 2D')];
    m.state.pile = ['KC'];
    await m.move(['take', 0]);
    expect(m.state.scores).toEqual([30, -20]);
    expect(m.result).toEqual({ winners: [0] });
  });

  it('ends the hand when the stock is empty', async () => {
    const m = await play(game, { seats: 3 });
    expect(m.state.hands[0]).toHaveLength(7);
    await m.refused(['stop']);
    const text = JSON.stringify(await m.view(0));
    for (const c of m.state.stock) expect(text).not.toContain(`"${c}"`);
    m.state.stock = [];
    await m.refused(['draw']);
    await m.move(['stop']);
    expect(m.state.phase).toBe('scored');
    expect((await m.summary(summary))?.scores).toHaveLength(3);
  });

  it('plays a hand', async () => {
    const m = await play(game, { settings: { target: '0' } });
    await m.autoplay('medium');
    expect(m.result).not.toBeNull();
  });
});
