import { expect, it } from 'vitest';
import type { Random, Strength } from 'zolvery';
import { play } from 'zolvery/test';
import { ARENAS, ground, shove } from '../../games/whirlabout/arenas';
import { choose } from '../../games/whirlabout/bot';
import { game } from '../../games/whirlabout/game';
import { EV, type State, start, step } from '../../games/whirlabout/play';

function luck(n: number): Random {
  const next = () => {
    n = (n * 16807) % 2147483647;
    return n / 2147483647;
  };
  return {
    next,
    int: (a, b) => a + Math.floor(next() * (b - a + 1)),
    die: () => 1,
    pick: (items) => items[Math.floor(next() * items.length)],
    shuffle: (items) => items.slice(),
  };
}

function match(s: State, r: Random, level: Strength[], each?: (s: State) => void) {
  while (!s.over) {
    step(
      s,
      level.map((k, i) => choose(s, i, k)),
      r,
    );
    each?.(s);
  }
  return s;
}

it('plays out with four seats', async () => {
  const m = await play(game, {
    seats: ['hard', 'easy', 'medium', 'easy'],
    settings: { length: 'short' },
  });
  await m.autoplay();
  expect(m.result?.winners.length).toBeGreaterThan(0);
});

it('plays better on hard than on easy', () => {
  let won = 0;
  for (let g = 0; g < 8; g++) {
    const r = luck(100 + g * 7919);
    const level: Strength[] = g % 2 ? ['easy', 'hard'] : ['hard', 'easy'];
    const s = match(start('short', 'mix', 2, r), r, level);
    if (s.scores[g % 2] > s.scores[1 - (g % 2)]) won++;
  }
  expect(won).toBeGreaterThan(5);
});

it('dashes through rivals now and then', () => {
  let zips = 0;
  let bonks = 0;
  for (let g = 0; g < 4; g++) {
    const r = luck(300 + g * 7919);
    match(start('usual', 'mix', 4, r), r, ['hard', 'hard', 'medium', 'medium'], (q) => {
      for (const h of q.h) {
        if (h.e === EV.zip) zips++;
        if (h.e === EV.bonk) bonks++;
      }
    });
  }
  expect(zips).toBeGreaterThan(0);
  expect(zips).toBeLessThan(bonks / 2);
});

it('keeps players out of hedges and the state small in every arena', () => {
  let most = 0;
  let stuck = 0;
  ARENAS.forEach((a, n) => {
    const r = luck(55 + n * 101);
    const s = match(
      start('short', a.id, 6, r),
      r,
      Array.from({ length: 6 }, () => 'medium' as const),
      (q) => {
        if (q.t % 30) return;
        most = Math.max(most, JSON.stringify(q).length);
        for (const p of q.p) if (!p.out && shove(ground(q.map), { x: p.x, y: p.y }, 15)) stuck++;
      },
    );
    expect(Math.max(...s.scores)).toBeGreaterThan(0);
  });
  expect(stuck).toBe(0);
  expect(most).toBeLessThan(3400);
});
