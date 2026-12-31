import { describe, expect, it } from 'vitest';
import { parseCards } from 'zolvery';
import { play } from 'zolvery/test';
import { game } from './game';
import { limit, suspicion } from './rules';
import summary from './summary';

async function rigged(hands: string[]) {
  const m = await play(game);
  m.state.hands = hands.map(parseCards);
  return m;
}

describe('i doubt it', () => {
  it('deals every card and hides them', async () => {
    const m = await play(game, { seats: 4 });
    expect(m.state.hands.flat()).toHaveLength(28);
    await m.refused(['play', []]);
    await m.refused(['play', m.state.hands[0].slice(0, 5)]);
    await m.refused(['doubt', 0]);
    const card = m.state.hands[0][0];
    await m.move(['play', [card]]);
    expect(JSON.stringify(await m.view(1))).not.toContain(`"${card}"`);
    expect((await m.view(0)).mine).toEqual([card]);
  });

  it('gives the pile to whoever was wrong', async () => {
    const m = await rigged(['AS 3S 4S', '5S 6S', '3C 7C']);
    await m.move(['play', ['AS']]);
    await m.refused(['doubt', 0]);
    await m.move(['doubt', 1]);
    expect(m.state.hands[1]).toHaveLength(3);
    expect(m.turn).toEqual([1]);
    await m.move(['play', ['5S']]);
    await m.move(['doubt', 2]);
    expect(m.state.doubt).toMatchObject({ lied: true, taker: 1, took: 1 });
    expect(m.turn).toEqual([2]);
  });

  it('lets anyone doubt a last play', async () => {
    const m = await rigged(['AS', '5S 6S', '3C 7C']);
    await m.move(['play', ['AS']]);
    expect(m.turn).toEqual([1, 2]);
    await m.move(['trust'], 1);
    await m.move(['doubt', 1], 2);
    expect(m.result).toEqual({ winners: [0] });
  });

  it('ends at the turn limit', async () => {
    const m = await rigged(['AS 3S', '5S 6S', '3C']);
    m.state.turns = limit(3) - 1;
    await m.move(['play', ['AS']]);
    await m.refused(['play', ['5S']]);
    await m.move(['trust']);
    expect(m.result!.winners).toEqual([0, 2]);
  });

  it('sees through an impossible claim', async () => {
    const m = await rigged(['3S 4S 5S', 'AS AH AC AD', '3C']);
    await m.move(['play', ['3S']]);
    expect(suspicion(await m.view(1), 1, 'medium')).toBe(1);
  });

  it('finishes', async () => {
    const m = await play(game, { seats: 4 });
    await m.autoplay('hard');
    expect(m.result).not.toBeNull();
    expect((await m.summary(summary))?.scores).toHaveLength(4);
  });
});
