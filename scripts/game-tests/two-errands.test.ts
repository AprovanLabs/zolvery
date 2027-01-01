import { expect, it } from 'vitest';
import type { Strength } from 'zolvery';
import { play } from 'zolvery/test';
import { game } from '../../games/two-errands/game';
import { over, scores } from '../../games/two-errands/rules';
import summary from '../../games/two-errands/summary';

it('finishes at every table size', async () => {
  const levels: Strength[] = ['hard', 'medium', 'easy'];
  for (const seats of [2, 3, 4]) {
    const m = await play(game, { seats });
    await m.autoplay(levels[seats - 2]);
    expect(over(m.state)).toBe(true);
    expect(await m.summary(summary)).toEqual({ scores: scores(m.state), unit: 'points' });
  }
});
