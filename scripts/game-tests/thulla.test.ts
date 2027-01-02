import { expect, it } from 'vitest';
import type { Strength } from 'zolvery';
import { chance } from 'zolvery/runtime';
import { choose } from '../../games/thulla/bot';
import { apply, MOST_MOVES, options, outcome, see, start } from '../../games/thulla/rules';

function run(bots: Strength[], i: number) {
  const r = chance((i + 1).toString(16).padStart(64, '0'));
  const s = start(bots.length, r);
  while (!s.over) {
    const move = choose(see(s, s.turn), s.turn, bots[s.turn], r);
    if (!options(s, s.hands[s.turn]).includes(move)) throw new Error(`Illegal move ${move}`);
    apply(s, move, r);
  }
  expect(s.waste.length + s.hands.flat().length).toBe(52);
  return s;
}

function wins(a: Strength, b: Strength, n: number) {
  let won = 0;
  for (let i = 0; i < n; i++) {
    const bots: Strength[] = [b, b, b];
    bots[i % 3] = a;
    if (outcome(run(bots, i))!.winners[0] === i % 3) won++;
  }
  return won;
}

it('finishes at every table size', () => {
  for (const n of [3, 4, 5, 6, 7, 8])
    for (let i = 0; i < 4; i++) {
      const s = run(Array<Strength>(n).fill(i % 2 ? 'medium' : 'easy'), i);
      expect(s.moves).toBeLessThan(MOST_MOVES);
    }
  run(['hard', 'hard', 'medium', 'easy', 'hard'], 7);
});

it('plays better at higher strengths', () => {
  expect(wins('medium', 'easy', 60)).toBeGreaterThan(24);
  expect(wins('hard', 'medium', 60)).toBeGreaterThan(21);
});
