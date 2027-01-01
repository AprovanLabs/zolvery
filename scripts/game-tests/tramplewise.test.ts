import { expect, it } from 'vitest';
import { meadows } from '../../games/tramplewise/game';
import { Field, grassOf, hasty, read, search, walk } from '../../games/tramplewise/meadow';

it('stores best orders that hasty ones miss', () => {
  expect(meadows.count('medium')).toBeGreaterThanOrEqual(365);
  for (const level of ['easy', 'medium', 'hard'] as const)
    for (const k of [0, 50, 100]) {
      const m = read(meadows.get(level, k));
      const field = new Field(m);
      expect(grassOf(m) - search(field).least).toBe(m.best);
      expect(walk(m, hasty(field), field).left).toBeLessThan(m.best);
      expect(walk(m, hasty(field, true), field).left).toBeLessThan(m.best);
    }
});
