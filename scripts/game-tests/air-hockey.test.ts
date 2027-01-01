import { expect, it } from 'vitest';
import type { Random } from 'zolvery';
import { choose } from '../../games/air-hockey/bot';
import { start, step } from '../../games/air-hockey/table';

const seeded = (n: number): Random => {
  const next = () => {
    n = (n * 16807) % 2147483647;
    return n / 2147483647;
  };
  return {
    next,
    int: (a, b) => a + Math.floor(next() * (b - a + 1)),
    die: () => 1,
    pick: (items) => items[0],
    shuffle: (items) => items.slice(),
  };
};

it('makes harder computers stronger', () => {
  let won = 0;
  for (let i = 1; i <= 4; i++) {
    const r = seeded(i * 977);
    const s = start(4, r);
    const side = i % 2;
    while (!s.over)
      step(
        s,
        [0, 1].map((k) => choose(s, k, k === side ? 'hard' : 'easy')),
        r,
      );
    if (s.scores[side] > s.scores[1 - side]) won++;
  }
  expect(won).toBeGreaterThanOrEqual(3);
});
