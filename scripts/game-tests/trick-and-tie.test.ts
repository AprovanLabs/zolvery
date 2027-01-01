import { expect, it } from 'vitest';
import type { Strength } from 'zolvery';
import { chance } from 'zolvery/runtime';
import { choose } from '../../games/trick-and-tie/bot';
import {
  acting,
  answer,
  dare,
  next,
  outcome,
  playCard,
  see,
  start,
} from '../../games/trick-and-tie/rules';

/** Matches the stronger bot wins out of `games`. */
function duel(strong: Strength, weak: Strength, games: number) {
  const random = chance('7a'.repeat(32));
  let won = 0;
  for (let g = 0; g < games; g++) {
    const s = start(random);
    while (!outcome(s)) {
      const p = acting(s)[0];
      if (s.over) {
        next(s, p, random);
        continue;
      }
      const [kind, card] = choose(see(s, p), p, p === g % 2 ? strong : weak, random);
      if (kind === 'play') playCard(s, p, card);
      else if (kind === 'dare') dare(s, p);
      else answer(s, p, kind === 'accept');
    }
    if (outcome(s)!.winners[0] === g % 2) won++;
  }
  return won;
}

it('beats weaker bots', () => {
  expect(duel('medium', 'easy', 100)).toBeGreaterThan(55);
  expect(duel('hard', 'easy', 100)).toBeGreaterThan(58);
  expect(duel('hard', 'medium', 200)).toBeGreaterThan(100);
});
