import { expect, it } from 'vitest';
import { play } from 'zolvery/test';
import { game } from '../../games/mancala/game';
import { problem } from '../../games/mancala/pits';

it('answers an opening that leaves both stores empty', async () => {
  for (const first of [0, 1])
    for (let i = 0; i < 20; i++) {
      const m = await play(game, { seed: `reply${i}` });
      await m.move(['sow', first]);
      for (const level of ['medium', 'hard'] as const) {
        const [, at] = (await m.bot(1, level))!;
        expect(problem(m.state.ring, 1, at)).toBeNull();
      }
    }
});
