import { expect, it } from 'vitest';
import { play } from 'zolvery/test';
import { game } from '../../games/hockey/game';

it('plays out with permanent teammates', async () => {
  const m = await play(game, {
    seats: ['hard', 'easy'],
    settings: { goal: '3', squad: 'fixed' },
  });
  await m.autoplay();
  expect(m.state.over).toBe(true);
  expect(m.result!.winners.every((w) => w < 2)).toBe(true);
});
