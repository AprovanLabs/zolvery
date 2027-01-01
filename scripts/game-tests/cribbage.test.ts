import { expect, it } from 'vitest';
import { play } from 'zolvery/test';
import { game } from '../../games/cribbage/game';

it('finishes games at every strength', async () => {
  for (const s of ['easy', 'medium', 'hard'] as const) {
    const m = await play(game, { seed: s });
    await m.autoplay(s);
    expect(m.result?.winners).toHaveLength(1);
  }
});
