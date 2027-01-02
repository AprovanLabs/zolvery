import { expect, it } from 'vitest';
import type { Random, Strength } from 'zolvery';
import { play } from 'zolvery/test';
import { choose } from '../../games/rugby/bot';
import { game } from '../../games/rugby/game';
import { start, step } from '../../games/rugby/pitch';

function seeded(n: number): Random {
  return {
    next: () => {
      n = (n * 16807) % 2147483647;
      return n / 2147483647;
    },
    int: (a) => a,
    die: () => 1,
    pick: (items) => items[0],
    shuffle: (items) => items.slice(),
  };
}

/** Tries scored by `a` and `b` over a few matches, swapping ends. */
function series(a: Strength, b: Strength, n: number) {
  const luck = seeded(7);
  const tries = [0, 0];
  for (let g = 0; g < n; g++) {
    const s = start(3, luck);
    const flip = g % 2;
    while (!s.over) {
      const mine = choose(s, flip, a);
      const theirs = choose(s, 1 - flip, b);
      step(s, flip ? [theirs, mine] : [mine, theirs], luck);
    }
    tries[0] += s.scores[flip];
    tries[1] += s.scores[1 - flip];
  }
  return tries;
}

it('plays out between computers', async () => {
  const m = await play(game, { seats: ['hard', 'easy'], settings: { goal: '2' } });
  await m.autoplay();
  expect(m.result).toBeTruthy();
  expect(m.state.scores[0] + m.state.scores[1]).toBeGreaterThan(0);
});

it('plays out with a fixed squad inside the state limit', async () => {
  const m = await play(game, {
    seats: [null, 'medium'],
    settings: { goal: '2', squad: 'fixed' },
  });
  await m.autoplay();
  expect(m.result).toBeTruthy();
  expect(JSON.stringify(m.state).length).toBeLessThan(3000);
});

it('plays better on hard than on easy', () => {
  const [hard, easy] = series('hard', 'easy', 4);
  expect(hard).toBeGreaterThan(easy);
});
