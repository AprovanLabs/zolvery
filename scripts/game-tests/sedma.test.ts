import { expect, it } from 'vitest';
import type { Strength } from 'zolvery';
import { chance } from 'zolvery/runtime';
import { choose } from '../../games/sedma/bot';
import { acting, outcome, playCard, see, start, stop } from '../../games/sedma/rules';

/** Hands one stronger side wins out of `games`. */
function duel(strong: Strength, weak: Strength, seats: number, games: number) {
  const random = chance('5e'.repeat(32));
  let won = 0;
  for (let g = 0; g < games; g++) {
    const s = start(seats, 1, random);
    while (!outcome(s)) {
      const p = acting(s)[0];
      const c = choose(see(s, p), p, p % 2 === g % 2 ? strong : weak, random);
      if (c) playCard(s, p, c);
      else stop(s, p);
    }
    if (s.history[0].side === g % 2) won++;
  }
  return won;
}

it.each([2, 4])('beats weaker bots at %i seats', (seats) => {
  expect(duel('medium', 'easy', seats, 40)).toBeGreaterThan(24);
  expect(duel('hard', 'medium', seats, 60)).toBeGreaterThan(32);
});
