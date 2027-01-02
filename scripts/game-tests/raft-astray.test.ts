import { expect, it } from 'vitest';
import { chance } from 'zolvery/runtime';
import { choose } from '../../games/raft-astray/bot';
import { discard, pick, setup, speak, steer, turn, view } from '../../games/raft-astray/rules';

const seed = (n: number) => chance((n + 1).toString(16).padStart(64, '0'));

it('give both sides a fair chance', () => {
  let wins = 0;
  for (let g = 0; g < 40; g++) {
    const r = seed(g * 7);
    const s = setup(4 + (g % 4), {}, r);
    while (s.phase !== 'over') {
      const seat = turn(s)[0];
      const act = choose(view(s, seat), seat, 'medium', r);
      if (act[0] === 'pick') pick(s, act[1], r);
      else if (act[0] === 'discard') discard(s, act[1]);
      else if (act[0] === 'steer') steer(s, act[1]);
      else speak(s, seat, act[1]);
    }
    if (s.winner === 'rafter') wins++;
  }
  expect(wins).toBeGreaterThan(12);
  expect(wins).toBeLessThan(33);
});
