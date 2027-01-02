import { expect, it } from 'vitest';
import type { Random, Strength } from 'zolvery';
import { play } from 'zolvery/test';
import { choose, step } from '../../games/capture-the-flag/bot';
import { outOfHedges } from '../../games/capture-the-flag/field';
import { game } from '../../games/capture-the-flag/game';
import { type State, start } from '../../games/capture-the-flag/play';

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

it('plays out with two to a team', async () => {
  const m = await play(game, {
    seats: ['hard', 'easy', 'hard', 'easy'],
    settings: { goal: '2' },
  });
  await m.autoplay();
  expect(m.result?.winners).toHaveLength(2);
});

it('plays out in fixed control', async () => {
  const m = await play(game, {
    seats: [null, 'medium'],
    settings: { goal: '2', squad: 'fixed' },
  });
  await m.autoplay();
  expect(m.result).toBeTruthy();
  expect(m.result!.winners.every((w) => w < 2)).toBe(true);
});

it('plays better on hard than on easy', () => {
  let won = 0;
  for (let g = 0; g < 4; g++) {
    const r = luck(100 + g * 13);
    const level: Strength[] = g % 2 ? ['easy', 'hard'] : ['hard', 'easy'];
    const squad = { control: 'switch' as const, bots: level, strength: level[0] };
    const s = match(start(2, r, 2, squad), r, level);
    if (s.scores[g % 2] > s.scores[1 - (g % 2)]) won++;
  }
  expect(won).toBeGreaterThan(2);
});

it('keeps runners out of hedges and the state small with six seats', () => {
  const r = luck(55);
  const squad = {
    control: 'fixed' as const,
    bots: [null, 'medium' as const],
    strength: 'medium' as const,
  };
  const s = start(3, r, 2, squad);
  expect(s.seats).toHaveLength(6);
  let most = 0;
  let stuck = 0;
  match(s, r, ['medium', 'medium'], (q) => {
    if (q.t % 30) return;
    most = Math.max(most, JSON.stringify(q).length);
    for (const p of q.p) if (outOfHedges({ x: p.x, y: p.y }, 15)) stuck++;
  });
  expect(stuck).toBe(0);
  expect(most).toBeLessThan(3500);
  expect(s.scores[0] + s.scores[1]).toBeGreaterThan(0);
});
