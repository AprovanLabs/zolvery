import { expect, it } from 'vitest';
import type { Random, Strength } from 'zolvery';
import { play } from 'zolvery/test';
import { choose } from '../../games/volleyball/bot';
import { game } from '../../games/volleyball/game';
import { start, step } from '../../games/volleyball/play';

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

function match(levels: Strength[], seed: number, goal = 5, seats = 2) {
  const random = seeded(seed);
  const s = start(goal, random, seats);
  const seen = new Set<string>();
  let most = 0;
  while (!s.over) {
    step(
      s,
      s.seats.map((t, k) => choose(s, k, levels[t.side])),
      random,
    );
    if (s.ball.flight) seen.add(s.ball.flight);
    if (s.t % 97 === 0) most = Math.max(most, JSON.stringify(s).length);
  }
  return { s, seen, most };
}

it('plays out between computers', async () => {
  const m = await play(game, { seats: ['hard', 'easy'], settings: { goal: '5' } });
  await m.autoplay();
  expect(m.result).toBeTruthy();
  expect(m.state.scores[0] + m.state.scores[1]).toBeGreaterThan(0);
});

it('plays better on hard than on easy', () => {
  let won = 0;
  const seen = new Set<string>();
  for (let g = 0; g < 8; g++) {
    const flip = g % 2;
    const r = match(flip ? ['easy', 'hard'] : ['hard', 'easy'], 7 + g * 101);
    if (r.s.scores[flip] > r.s.scores[1 - flip]) won++;
    for (const f of r.seen) seen.add(f);
  }
  expect(won).toBeGreaterThan(5);
  for (const f of ['serve', 'pass', 'spike', 'lob', 'stuff']) expect(seen).toContain(f);
});

it('finishes most matches before time runs out', () => {
  let done = 0;
  for (let g = 0; g < 6; g++) {
    const { s } = match(['medium', 'medium'], 31 + g * 77, 7);
    if (Math.max(...s.scores) >= 7) done++;
  }
  expect(done).toBeGreaterThan(2);
});

it('keeps state small with three to a team', () => {
  const { s, most } = match(['hard', 'medium'], 5, 5, 6);
  expect(s.scores[0] + s.scores[1]).toBeGreaterThan(2);
  expect(most).toBeLessThan(4000);
});

it('plays out with fixed computer teammates', async () => {
  const m = await play(game, { seats: [null, 'medium'], settings: { squad: 'fixed', goal: '5' } });
  expect(m.state.seats.length).toBe(6);
  await m.autoplay();
  expect(m.result).toBeTruthy();
});

it('plays out with a computer beside a person', async () => {
  const m = await play(game, {
    seats: [null, null, 'medium', null],
    settings: { goal: '5' },
  });
  await m.autoplay();
  expect(m.result).toBeTruthy();
});
