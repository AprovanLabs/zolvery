import { expect, it } from 'vitest';
import type { Strength } from 'zolvery';
import { chance } from 'zolvery/runtime';
import { chooseCard } from '../../games/dehla-pakad/bot';
import * as r from '../../games/dehla-pakad/rules';

function run(a: Strength, b: Strength, hands: number) {
  const random = chance('cd'.repeat(32));
  const s = r.start(hands, random);
  while (s.phase !== 'over') {
    const seat = r.acting(s)[0];
    if (s.phase === 'scored') r.next(s, seat, random);
    else r.playCard(s, seat, chooseCard(r.see(s, seat), seat, seat % 2 ? b : a, random), random);
  }
  return s.scores;
}

it('makes harder computers stronger', () => {
  const [a, b] = run('hard', 'easy', 20);
  const [c, d] = run('easy', 'hard', 20);
  expect(a + d).toBeGreaterThan(b + c);
});
