import { expect, it } from 'vitest';
import type { Random, Strength } from 'zolvery';
import { play } from 'zolvery/test';
import { choose } from '../../games/dodgeball/bot';
import { game } from '../../games/dodgeball/game';
import { start, step } from '../../games/dodgeball/play';

const seeded = (n: number): Random => {
  const next = () => {
    n = (n * 16807) % 2147483647;
    return n / 2147483647;
  };
  return {
    next,
    int: (a, b) => a + Math.floor(next() * (b - a + 1)),
    die: () => 1 + Math.floor(next() * 6),
    pick: (items) => items[Math.floor(next() * items.length)],
    shuffle: (items) => items.slice(),
  };
};

it('plays out with two to a team', async () => {
  const m = await play(game, {
    seats: ['hard', 'easy', 'hard', 'easy'],
    settings: { goal: '6' },
  });
  await m.autoplay();
  expect(m.result?.winners).toHaveLength(2);
});

it('plays better on hard than on easy', () => {
  const luck = seeded(7);
  let won = 0;
  for (let g = 0; g < 6; g++) {
    const s = start(6, luck);
    const side = g % 2;
    const level = (k: number): Strength => (k === side ? 'hard' : 'easy');
    while (!s.over) step(s, [choose(s, 0, level(0)), choose(s, 1, level(1))], luck);
    if (s.scores[side] > s.scores[1 - side]) won++;
  }
  expect(won).toBeGreaterThan(4);
});

it('keeps a full match small enough to send', () => {
  const luck = seeded(3);
  const s = start(10, luck, 6);
  let most = 0;
  while (!s.over) {
    step(
      s,
      s.seats.map((_, k) => choose(s, k, 'medium')),
      luck,
    );
    if (s.t % 60 === 0) most = Math.max(most, JSON.stringify(s).length);
  }
  expect(most).toBeLessThan(3500);
  expect(s.scores[0] + s.scores[1]).toBeGreaterThan(5);
});

it('plays out with fixed teammates', async () => {
  const m = await play(game, {
    seats: ['medium', 'medium'],
    settings: { goal: '6', squad: 'fixed' },
  });
  await m.autoplay();
  expect(m.result?.winners).toHaveLength(1);
});
