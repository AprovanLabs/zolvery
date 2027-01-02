import { expect, it } from 'vitest';
import type { Random } from 'zolvery';
import { play } from 'zolvery/test';
import { choose } from '../../games/baseball/bot';
import { game } from '../../games/baseball/game';
import { start, step } from '../../games/baseball/play';

it('plays out between computers', async () => {
  const m = await play(game, { seats: ['hard', 'easy'], settings: { innings: '2' } });
  await m.autoplay();
  expect(m.result).toBeTruthy();
});

it('plays out with two to a team', async () => {
  const m = await play(game, {
    seats: ['medium', 'medium', 'medium', 'medium'],
    settings: { innings: '1' },
  });
  await m.autoplay();
  expect(m.result).toBeTruthy();
});

it('plays out with fixed computer teammates', async () => {
  const m = await play(game, {
    seats: ['hard', 'medium'],
    settings: { innings: '1', squad: 'fixed' },
  });
  await m.autoplay();
  expect(m.result).toBeTruthy();
});

it('plays better on hard than on easy', () => {
  let n = 7;
  const next = () => {
    n = (n * 16807) % 2147483647;
    return n / 2147483647;
  };
  const luck: Random = {
    next,
    int: (a, b) => a + Math.floor(next() * (b - a + 1)),
    die: () => 1 + Math.floor(next() * 6),
    pick: (items) => items[Math.floor(next() * items.length)],
    shuffle: (items) => items.slice(),
  };
  let won = 0;
  let runs = 0;
  for (let g = 0; g < 10; g++) {
    const s = start(3, luck);
    const hard = g % 2;
    while (!s.over)
      step(
        s,
        [0, 1].map((k) => choose(s, k, k === hard ? 'hard' : 'easy')),
        luck,
      );
    if (s.scores[hard] > s.scores[1 - hard]) won++;
    runs += s.scores[0] + s.scores[1];
  }
  expect(won).toBeGreaterThan(6);
  expect(runs).toBeGreaterThan(10);
});
