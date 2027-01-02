import { expect, it } from 'vitest';
import type { Random } from 'zolvery';
import { play } from 'zolvery/test';
import { choose } from '../../games/basketball/bot';
import { game } from '../../games/basketball/game';
import { start, step } from '../../games/basketball/play';

const fixed = (v: number): Random => ({
  next: () => v,
  int: (a) => a,
  die: () => 1,
  pick: (items) => items[0],
  shuffle: (items) => items.slice(),
});
const random = fixed(0.5);

it('plays out with two to a team', async () => {
  const m = await play(game, {
    seats: ['hard', 'easy', 'hard', 'easy'],
    settings: { goal: '11' },
  });
  await m.autoplay();
  expect(m.result?.winners).toHaveLength(2);
});

it('plays out between computers', async () => {
  const m = await play(game, { seats: ['hard', 'easy'], settings: { goal: '11' } });
  await m.autoplay();
  expect(m.result).toBeTruthy();
  expect(m.state.scores[0] + m.state.scores[1]).toBeGreaterThan(0);
});

it('plays better on hard than on easy', () => {
  let n = 7;
  const luck: Random = {
    ...random,
    next: () => {
      n = (n * 16807) % 2147483647;
      return n / 2147483647;
    },
  };
  let won = 0;
  for (let g = 0; g < 5; g++) {
    const s = start(7, luck);
    while (!s.over) step(s, [choose(s, 0, 'hard'), choose(s, 1, 'easy')], luck);
    if (s.scores[0] > s.scores[1]) won++;
  }
  expect(won).toBeGreaterThan(3);
});

it('plays out with permanent teammates', async () => {
  const m = await play(game, {
    seats: ['hard', 'easy'],
    settings: { goal: '11', squad: 'fixed' },
  });
  await m.autoplay();
  expect(m.state.over).toBe(true);
  expect(m.state.scores[0] + m.state.scores[1]).toBeGreaterThan(0);
  expect(m.result!.winners.every((w) => w < 2)).toBe(true);
});
