import { describe, expect, it } from 'vitest';
import { parseCards } from 'zolvery';
import { play } from 'zolvery/test';
import { game } from './game';
import { sorted, toPlay } from './rules';

async function at(a: string, b: string) {
  const m = await play(game);
  m.state.hands = [sorted(parseCards(a)), sorted(parseCards(b))];
  return m;
}

describe('trick and tie', () => {
  it('deals three hidden cards each', async () => {
    const m = await play(game);
    expect(m.state.hands.map((h) => h.length)).toEqual([3, 3]);
    const text = JSON.stringify(await m.view(0));
    for (const c of m.state.hands[1]) expect(text).not.toContain(`"${c}"`);
    expect((await m.view(null)).cards).toEqual([]);
  });

  it('ranks threes and twos above aces', () => {
    expect(sorted(parseCards('AS 3S 4S 2S KS'))).toEqual(['4S', 'KS', 'AS', '2S', '3S']);
  });

  it('ends a hand once someone has two tricks', async () => {
    const m = await at('AS 2S 4S', '2H 3H 5H');
    await m.move(['play', 'AS']);
    await m.move(['play', '2H']);
    expect(m.turn).toEqual([1]);
    await m.move(['play', '3H']);
    await m.move(['play', '2S']);
    expect(m.state.history).toEqual([{ winner: 1, how: 'played', points: 1 }]);
    expect(await m.refused(['play', '4S'])).toMatch(/over/);
    await m.move(['next'], 0);
    await m.move(['next'], 1);
    expect(m.state.hand).toBe(1);
    expect(m.turn).toEqual([1]);
  });

  it('ties equal cards and drawn hands', async () => {
    const m = await at('9S 3S 4S', '9H 2H 5H');
    await m.move(['play', '9S']);
    await m.move(['play', '9H']);
    expect(m.state.done[0].winner).toBeNull();
    expect(m.turn).toEqual([0]);
    await m.move(['play', '3S']);
    await m.move(['play', '2H']);
    await m.move(['play', '4S']);
    await m.move(['play', '5H']);
    expect(m.state.history).toEqual([{ winner: null, how: 'played', points: 0 }]);
    expect(m.state.scores).toEqual([0, 0]);
  });

  it('pays a point when a dare is refused', async () => {
    const m = await at('9S 3S 4S', '9H 2H 5H');
    await m.move(['play', '9S']);
    await m.move(['dare']);
    expect(m.turn).toEqual([0]);
    expect(await m.refused(['play', '3S'])).toMatch(/dare first/);
    await m.move(['fold']);
    expect(m.state.history).toEqual([{ winner: 1, how: 'folded', points: 1 }]);
  });

  it('gives the whole game to whoever wins an accepted dare', async () => {
    const m = await at('2S 3S 4S', '9H AH 5H');
    m.state.scores = [1, 3];
    await m.move(['dare']);
    await m.move(['accept']);
    expect(m.turn).toEqual([0]);
    expect(await m.refused(['dare'])).toMatch(/already/);
    for (const c of parseCards('2S 9H 3S AH')) await m.move(['play', c]);
    expect(m.state.scores).toEqual([5, 3]);
    expect(m.result).toEqual({ winners: [0] });
    expect(await m.entries()).toMatchObject([{ board: 'wins', seat: 0, value: 1 }]);
  });

  it('refuses bad moves', async () => {
    const m = await at('2S 3S 4S', '9H AH 5H');
    expect(await m.refused(['play', '9H'])).toMatch(/hand/);
    expect(await m.refused(['play', 7])).toMatch(/hand/);
    expect(await m.refused(['dare'], 1)).toMatch(/turn/);
    expect(await m.refused(['accept'])).toMatch(/Nobody/);
    expect(await m.refused(['next'])).toMatch(/Finish/);
  });

  it('plays through to five', async () => {
    const m = await play(game);
    while (!m.result) {
      if (m.state.over) {
        await m.move(['next'], 0);
        await m.move(['next'], 1);
      } else await m.move(['play', m.state.hands[toPlay(m.state)][0]]);
    }
    expect(Math.max(...m.state.scores)).toBe(5);
  });

  it('dares with a sure hand and folds a hopeless one', async () => {
    const m = await at('2S 3S 3H', '9H 4H 5H');
    expect(await m.bot(0, 'hard')).toEqual(['dare']);
    await m.move(['dare']);
    expect(await m.bot(1, 'hard')).toEqual(['fold']);
    m.state.scores = [4, 0];
    expect(await m.bot(1, 'hard')).toEqual(['accept']);
  });
});
