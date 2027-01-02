import { expect, it } from 'vitest';
import { chance } from 'zolvery/runtime';
import { choose } from '../../games/gullmarch/bot';
import { order, outcome, start } from '../../games/gullmarch/rules';

const seeded = (n: number) => chance(n.toString(16).padStart(64, '0'));

it('lets neither seat of a duel win much more often', () => {
  const games = 240;
  let won = 0;
  for (let k = 1; k <= games; k++) {
    const s = start(2, seeded(k));
    const random = seeded(k + 1000);
    while (!s.over) order(s, choose(s, 'medium', random));
    const { winners } = outcome(s)!;
    won += winners.length !== 1 ? 0.5 : winners[0] === 0 ? 1 : 0;
  }
  expect(won / games).toBeGreaterThan(0.4);
  expect(won / games).toBeLessThan(0.6);
});
