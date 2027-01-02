import { expect, it } from 'vitest';
import { play } from 'zolvery/test';
import { choose } from '../../games/soccer/bot';
import { game } from '../../games/soccer/game';
import { start, step } from '../../games/soccer/pitch';
import { chance } from '../../packages/kit/src/runtime/chance';

it('plays out between computers', async () => {
  const m = await play(game, { seats: ['hard', 'easy'], settings: { goal: '3' } });
  await m.autoplay();
  expect(m.result).toBeTruthy();
  expect(m.state.scores[0] + m.state.scores[1]).toBeGreaterThan(0);
});

it('plays out with two to a team', async () => {
  const m = await play(game, {
    seats: ['hard', 'easy', 'hard', 'easy'],
    settings: { goal: '3' },
  });
  await m.autoplay();
  expect(m.result?.winners).toHaveLength(2);
});

it('plays better on hard than on easy', () => {
  let won = 0;
  for (let g = 0; g < 5; g++) {
    const r = chance(String(g).repeat(64));
    const s = start(3, r);
    while (!s.over) step(s, [choose(s, 0, 'hard'), choose(s, 1, 'easy')], r);
    if (s.scores[0] > s.scores[1]) won++;
  }
  expect(won).toBeGreaterThan(3);
});

it('plays out with fixed teammates', async () => {
  const m = await play(game, {
    seats: ['hard', 'easy'],
    settings: { goal: '3', squad: 'fixed' },
  });
  expect(m.state.seats).toHaveLength(6);
  await m.autoplay();
  expect(m.state.over).toBe(true);
  expect(m.result!.winners.every((w) => w < 2)).toBe(true);
});
