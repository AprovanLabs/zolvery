import { expect, it } from 'vitest';
import type { Strength } from 'zolvery';
import { chance } from 'zolvery/runtime';
import { choose, keeps } from '../../games/goita/bot';
import {
  answer,
  apply,
  legal,
  next,
  outcome,
  SEATS,
  see,
  side,
  start,
} from '../../games/goita/rules';

function run(bots: Strength[], i: number, target = 0) {
  const r = chance((i + 1).toString(16).padStart(64, '0'));
  const s = start(target, r);
  let moves = 0;
  while (s.phase !== 'over') {
    moves++;
    if (s.phase === 'scored') for (const k of SEATS) next(s, k, r);
    else if (s.phase === 'ask') answer(s, keeps(see(s, s.turn), bots[s.turn], r), r);
    else {
      const move = choose(see(s, s.turn), s.turn, bots[s.turn], r);
      const open = legal(s, s.hands[s.turn]);
      if (!open.some((m) => JSON.stringify(m) === JSON.stringify(move)))
        throw new Error(`Illegal move ${JSON.stringify(move)}`);
      apply(s, move);
    }
  }
  expect(s.hands.flat().length + s.pairs.length * 2).toBe(32);
  return { s, moves };
}

function wins(a: Strength, b: Strength, n: number) {
  let won = 0;
  for (let i = 0; i < n; i++) {
    const bots = i % 2 ? [a, b, a, b] : [b, a, b, a];
    if (bots[outcome(run(bots, i).s)!.winners[0]] === a) won++;
  }
  return won;
}

it('finishes a full game', () => {
  for (let i = 0; i < 4; i++) {
    const { s, moves } = run(['medium', 'easy', 'medium', 'easy'], i, 150);
    expect(s.scores[side(s.scored!.winner)]).toBeGreaterThanOrEqual(150);
    expect(moves).toBeLessThan(400);
  }
});

it('plays better at higher strengths', () => {
  const a = wins('medium', 'easy', 100);
  const b = wins('hard', 'medium', 60);
  expect(a).toBeGreaterThan(58);
  expect(b).toBeGreaterThan(30);
});
