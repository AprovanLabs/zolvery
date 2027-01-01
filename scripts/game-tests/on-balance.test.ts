import { expect, it } from 'vitest';
import { chance } from 'zolvery/runtime';
import { choose } from '../../games/on-balance/bot';
import { current, setup, show, turn, view, vote } from '../../games/on-balance/rules';

it.each(['medium', 'hard'] as const)(
  'keep %s games near even, and remembering pays off',
  (level) => {
    const wins = (remember: boolean) => {
      const random = chance('5a'.repeat(32));
      let won = 0;
      for (let g = 0; g < 240; g++) {
        const s = setup(4 + (g % 4), chance(g.toString(16).padStart(64, '3')));
        while (!s.winner)
          for (const i of turn(s)) {
            const v = view(s, i);
            if (!remember && s.roles[i] === 'driver') v.rounds = [current(v)];
            const [what, arg] = choose(v, i, level, random);
            if (what === 'show') show(s, i, arg);
            else vote(s, i, arg, random);
          }
        if (s.winner === 'driver') won++;
      }
      return won / 240;
    };
    const mindful = wins(true);
    expect(mindful).toBeGreaterThan(0.4);
    expect(mindful).toBeLessThan(0.67);
    expect(mindful).toBeGreaterThan(wins(false) + 0.08);
  },
);
