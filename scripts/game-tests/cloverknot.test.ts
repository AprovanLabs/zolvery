import { expect, it } from 'vitest';
import { play } from 'zolvery/test';
import { game } from '../../games/cloverknot/game';
import { EACH, patch } from '../../games/cloverknot/patch';
import { words } from '../../games/cloverknot/rules';

it('finishes at every strength and size', async () => {
  for (const seats of [
    ['easy', 'medium'],
    ['medium', 'easy', 'hard'],
    ['easy', 'easy', 'medium', 'easy'],
  ] as const) {
    const m = await play(game, { seats: [...seats] });
    await m.autoplay();
    expect(m.result).not.toBeNull();
    expect(m.state.turns).toBe(EACH[seats.length] * seats.length);
    expect(patch.check(m.state.board, words).problem).toBeNull();
    for (const n of m.state.scores) expect(n).toBeGreaterThan(0);
  }
});
