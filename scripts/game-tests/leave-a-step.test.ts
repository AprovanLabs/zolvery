import { expect, it } from 'vitest';
import { play } from 'zolvery/test';
import { game } from '../../games/leave-a-step/game';

it('finishes at every strength', async () => {
  for (const level of ['easy', 'medium', 'hard'] as const) {
    const m = await play(game, { seats: [level, 'medium'] });
    await m.autoplay(level);
    expect(m.result?.winners).toHaveLength(1);
  }
});
