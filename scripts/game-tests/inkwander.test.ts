import { expect, it } from 'vitest';
import type { Strength } from 'zolvery';
import { chance } from 'zolvery/runtime';
import { play } from 'zolvery/test';
import { choose } from '../../games/inkwander/bot';
import { game } from '../../games/inkwander/game';
import { COURSES, type Input, makeBlots, spanOf } from '../../games/inkwander/page';
import { over, start, step, words } from '../../games/inkwander/rules';

const seed = (i: number) => chance((i + 1).toString(16).padStart(8, '0').repeat(8));

/** Steps one computer player takes to finish alone. */
function alone(i: number, course: string, strength: Strength) {
  const r = seed(i);
  const s = start(2, COURSES[course], r);
  while (!over(s)) {
    if (s.t < s.p[0].due) {
      s.t = Math.min(s.end, s.p[0].due);
      continue;
    }
    const input = choose(s, 0, strength, r);
    if (input) expect(JSON.stringify(input).length).toBeLessThanOrEqual(96);
    step(s, [input, null], r);
  }
  return s;
}

it('lays blots a fitting distance apart', () => {
  for (const c of Object.values(COURSES))
    for (let i = 0; i < 100; i++) {
      const b = makeBlots(c, seed(i));
      expect(new Set(b).size).toBe(c.blots);
      expect(spanOf(b)).toBeGreaterThanOrEqual(c.span[0] - 2);
      expect(spanOf(b)).toBeLessThanOrEqual(c.span[1] + 2);
    }
});

it('finishes most races, and sooner at higher strength', () => {
  for (const course of Object.keys(COURSES)) {
    const total = { easy: 0, medium: 0, hard: 0 };
    for (const strength of ['easy', 'medium', 'hard'] as const) {
      let won = 0;
      for (let i = 0; i < 20; i++) {
        const s = alone(i, course, strength);
        total[strength] += s.t;
        if (s.won.length) won++;
      }
      expect(won).toBeGreaterThanOrEqual(strength === 'easy' ? 14 : 16);
    }
    expect(total.hard).toBeLessThan(total.medium);
    expect(total.medium).toBeLessThan(total.easy);
  }
});

it('keeps a full table inside the size a live match allows', () => {
  const r = seed(3);
  const s = start(6, COURSES['5'], r);
  const held: (Input | null)[] = s.p.map(() => null);
  let most = 0;
  while (!over(s)) {
    for (let i = 0; i < 6; i++) held[i] = choose(s, i, 'easy', r) ?? held[i];
    step(s, held, r);
    if (s.t % 50 === 0) most = Math.max(most, JSON.stringify(s).length);
  }
  expect(most).toBeLessThan(3000);
});

it('plays a whole race through the engine', async () => {
  const m = await play(game, { seats: ['hard', 'medium'], settings: { blots: '3' } });
  await m.autoplay();
  expect(m.result).not.toBeNull();
});

it('knows everyday words', () => {
  for (const w of ['ink', 'wander', 'stone', 'letters']) expect(words.has(w)).toBe(true);
  expect(words.has('quiz')).toBe(false);
});
