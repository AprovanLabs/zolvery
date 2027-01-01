import { expect, it } from 'vitest';
import { type Random, toShot } from 'zolvery';
import { fly, LEAN, RINGS, ringAt } from '../../games/clatterhoop/alley';
import { choose } from '../../games/clatterhoop/bot';
import { roll, start } from '../../games/clatterhoop/match';

function seeded(n: number): Random {
  let s = n;
  const next = () => {
    s = (s * 16807) % 2147483647;
    return s / 2147483647;
  };
  return { next, int: (a: number, b: number) => a + Math.floor(next() * (b - a + 1)) } as Random;
}

it('drops every ball in a hole and shows what it scored', () => {
  for (let l = -LEAN; l <= LEAN; l += 0.06)
    for (let p = 0.01; p <= 1; p += 0.07) {
      const shot = toShot(l, -1, p);
      const f = fly(shot);
      expect(f.time - f.land).toBeLessThan(4);
      expect(fly(shot, true).ring).toBe(f.ring);
    }
  expect(ringAt(RINGS[2].at[0], RINGS[2].at[1])).toBe(2);
});

it('plays better on harder levels', () => {
  const average = (level: 'easy' | 'medium' | 'hard') => {
    const random = seeded(7);
    let sum = 0;
    for (let i = 0; i < 40; i++) {
      const s = start(1);
      while (!s.over) roll(s, choose(s, level, random));
      sum += s.scores[0];
    }
    return sum / 40;
  };
  const [easy, medium, hard] = [average('easy'), average('medium'), average('hard')];
  expect(easy).toBeGreaterThan(150);
  expect(medium).toBeGreaterThan(easy + 20);
  expect(hard).toBeGreaterThan(medium + 20);
  expect(hard).toBeLessThan(420);
});
