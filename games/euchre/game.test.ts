import { describe, expect, it } from 'vitest';
import { parseCards, suitOf } from 'zolvery';
import { play } from 'zolvery/test';
import { game } from './game';
import { changes, legal, PACK } from './rules';
import summary from './summary';

describe('euchre', () => {
  it('scores hands', () => {
    expect(PACK).toHaveLength(24);
    expect(changes(0, 3, false)).toEqual([1, 0]);
    expect(changes(1, 5, false)).toEqual([0, 2]);
    expect(changes(2, 5, true)).toEqual([4, 0]);
    expect(changes(3, 2, true)).toEqual([2, 0]);
    expect(legal(parseCards('JD 9D'), [{ seat: 0, card: 'AH' }], 'H')).toEqual(['JD']);
  });

  it('gives the dealer the turned-up card', async () => {
    const m = await play(game);
    const up = suitOf(m.state.up);
    await m.refused(['make', [up === 'S' ? 'H' : 'S', false]]);
    await m.refused(['make', 'x']);
    await m.move(['make', [up, false]]);
    expect(m.turn).toEqual([3]);
    expect(m.state.hands[3]).toHaveLength(6);
    await m.move(['discard', m.state.hands[3][0]]);
    expect(m.state.phase).toBe('play');
    expect(m.turn).toEqual([0]);
  });

  it('makes the dealer name trump in the second round', async () => {
    const m = await play(game);
    const up = suitOf(m.state.up);
    for (let i = 0; i < 4; i++) await m.move(['pass']);
    await m.refused(['make', [up, false]]);
    for (let i = 0; i < 3; i++) await m.move(['pass']);
    await m.refused(['pass']);
    await m.move(['make', [up === 'S' ? 'H' : 'S', true]]);
    expect(m.turn).toEqual([0]);
    await m.move(['play', m.state.hands[0][0]]);
    expect(m.turn).toEqual([2]);
  });

  it('skips the discard when the dealer sits out', async () => {
    const m = await play(game);
    await m.move(['pass']);
    await m.move(['make', [suitOf(m.state.up), true]]);
    expect(m.state.phase).toBe('play');
    expect(m.state.hands[3]).toHaveLength(5);
  });

  it('hides other hands and finishes', async () => {
    const m = await play(game);
    const text = JSON.stringify(await m.view(0));
    for (const c of m.state.hands[1]) expect(text).not.toContain(`"${c}"`);
    await m.autoplay('medium');
    expect(m.result!.winners).toHaveLength(2);
    expect(await m.entries()).toHaveLength(2);
    expect((await m.summary(summary))?.scores).toHaveLength(4);
  });
});
