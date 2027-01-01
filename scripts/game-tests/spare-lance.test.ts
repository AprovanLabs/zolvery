import { expect, it } from 'vitest';
import { chance } from 'zolvery/runtime';
import { choose } from '../../games/spare-lance/bot';
import {
  acting,
  arrange,
  outcome,
  play,
  see,
  sendSpare,
  start,
} from '../../games/spare-lance/rules';

it('usually beats the easy bot', () => {
  const random = chance('ab'.repeat(32));
  let won = 0;
  for (let g = 0; g < 60; g++) {
    const s = start(random);
    while (!outcome(s)) {
      const p = acting(s)[0];
      const [kind, arg] = choose(see(s, p), p, p === g % 2 ? 'hard' : 'easy', random);
      if (kind === 'arrange') arrange(s, p, arg);
      else if (kind === 'play') play(s, p, arg);
      else sendSpare(s, p, arg);
    }
    if (outcome(s)!.winners[0] === g % 2) won++;
  }
  expect(won).toBeGreaterThan(33);
});
