import { expect, it } from 'vitest';
import type { Strength } from 'zolvery';
import { chance } from 'zolvery/runtime';
import { choose } from '../../games/own-trumps/bot';
import { apply, DEPTH, legal, MOST_MOVES, outcome, see, start } from '../../games/own-trumps/rules';

function run(bots: Strength[], i: number) {
  const r = chance((i + 1).toString(16).padStart(64, '0'));
  const s = start(bots.length, r);
  while (!s.over) {
    const move = choose(see(s, s.turn), s.turn, bots[s.turn], r);
    if (!legal(s).some((m) => JSON.stringify(m) === JSON.stringify(move)))
      throw new Error(`Illegal move ${JSON.stringify(move)}`);
    apply(s, move);
    if (s.pile.length > DEPTH) throw new Error('The pile is too deep');
  }
  expect(s.pile.length + s.gone.length + s.hands.flat().length).toBe(36);
  return s;
}

function wins(a: Strength, b: Strength, n: number) {
  let won = 0;
  for (let i = 0; i < n; i++) {
    const bots = i % 2 ? [a, b] : [b, a];
    if (outcome(run(bots, i))!.winners[0] === bots.indexOf(a)) won++;
  }
  return won;
}

it('finishes at every table size', () => {
  for (const n of [2, 3, 4])
    for (let i = 0; i < 6; i++) {
      const s = run(Array<Strength>(n).fill(i % 2 ? 'medium' : 'easy'), i);
      expect(s.moves).toBeLessThanOrEqual(MOST_MOVES);
    }
  run(['hard', 'hard', 'medium', 'easy'], 7);
});

it('plays better at higher strengths', () => {
  expect(wins('medium', 'easy', 40)).toBeGreaterThan(24);
  expect(wins('hard', 'medium', 60)).toBeGreaterThan(31);
});
