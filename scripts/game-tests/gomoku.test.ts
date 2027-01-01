import { expect, it } from 'vitest';
import { play } from 'zolvery/test';
import { game } from '../../games/gomoku/game';

it('finishes at every strength', async () => {
  for (const level of ['easy', 'medium', 'hard'] as const) {
    const m = await play(game, { seats: [level, 'easy'], settings: { opening: 'swap' } });
    await m.autoplay(level);
    expect(m.result).not.toBeNull();
  }
});
