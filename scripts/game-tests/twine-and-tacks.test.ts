import { expect, it } from 'vitest';
import { inkGap } from 'zolvery';
import { checkEntry, entryProblem } from 'zolvery/runtime';
import { gameData, play } from 'zolvery/test';
import { game } from '../../games/twine-and-tacks/game';
import { type Day, entryOf, REACH, readDay, SIDE } from '../../games/twine-and-tacks/twine';

it('gives every subject three spread tacks and eight examples', async () => {
  const days = Object.values(gameData<Day>());
  const m = await play(game);
  expect(m.manifest.daily).toMatchObject({ attempts: 1, distinct: days.length });
  expect(new Set(days.map((d) => d.subject)).size).toBe(days.length);
  for (const d of days) {
    expect(readDay(d), d.subject).toEqual(d);
    expect(new Set(d.examples).size, d.subject).toBe(8);
    for (const e of d.examples)
      expect(entryProblem(checkEntry(entryOf(e, d), 'pick')), d.subject).toBeNull();
    for (const [i, [x, y]] of d.tacks.entries()) {
      expect(Math.min(x, y, SIDE - x, SIDE - y), d.subject).toBeGreaterThanOrEqual(40);
      const [u, v] = d.tacks[(i + 1) % 3];
      expect(Math.hypot(x - u, y - v), d.subject).toBeGreaterThan(100);
      for (const e of d.examples) expect(inkGap(e, x, y), d.subject).toBeLessThan(REACH / 2);
    }
  }
});
