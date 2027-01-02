import { expect, it } from 'vitest';
import type { Strength } from 'zolvery';
import { chance } from 'zolvery/runtime';
import { choose } from '../../games/cucumber/bot';
import { acting, next, outcome, playCard, see, start } from '../../games/cucumber/rules';

/** Penalties one stronger bot takes against the average of the others. */
function duel(strong: Strength, weak: Strength, seats: number, games: number) {
  const random = chance('cd'.repeat(32));
  let mine = 0;
  let theirs = 0;
  for (let g = 0; g < games; g++) {
    const s = start(seats, 3, g % 2 === 0, random);
    const me = g % seats;
    while (!outcome(s)) {
      const p = acting(s)[0];
      if (s.over) next(s, p, random);
      else playCard(s, p, choose(see(s, p), p, p === me ? strong : weak, random));
    }
    mine += s.scores[me];
    theirs += (s.scores.reduce((a, b) => a + b) - s.scores[me]) / (seats - 1);
  }
  return mine / theirs;
}

it.each([2, 4, 7])('takes fewer penalties than weaker bots at %i seats', (seats) => {
  expect(duel('medium', 'easy', seats, 28)).toBeLessThan(0.85);
  expect(duel('hard', 'medium', seats, 28)).toBeLessThan(0.9);
});
