import { expect, it } from 'vitest';
import type { Strength } from 'zolvery';
import { chance } from 'zolvery/runtime';
import { choose } from '../../games/durak/bot';
import { apply, legal, MOST_MOVES, outcome, see, start } from '../../games/durak/rules';

function run(bots: Strength[], i: number, transfer = false) {
  const r = chance((i + 1).toString(16).padStart(64, '0'));
  const s = start(bots.length, transfer, r);
  while (!s.over) {
    const move = choose(see(s, s.turn), s.turn, bots[s.turn], r);
    const open = legal(
      s,
      s.hands[s.turn],
      s.hands.map((h) => h.length),
    );
    if (!open.some((m) => JSON.stringify(m) === JSON.stringify(move)))
      throw new Error(`Illegal move ${JSON.stringify(move)}`);
    apply(s, move);
  }
  expect(s.gone.length + s.stock.length + s.hands.flat().length).toBe(36);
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
  for (const n of [2, 3, 4, 5, 6])
    for (let i = 0; i < 4; i++) {
      const s = run(Array<Strength>(n).fill(i % 2 ? 'medium' : 'easy'), i, i > 1);
      expect(s.moves).toBeLessThan(MOST_MOVES);
    }
  run(['hard', 'hard', 'medium', 'easy'], 7, true);
});

it('plays better at higher strengths', () => {
  expect(wins('medium', 'easy', 40)).toBeGreaterThan(26);
  expect(wins('hard', 'medium', 60)).toBeGreaterThan(30);
});
