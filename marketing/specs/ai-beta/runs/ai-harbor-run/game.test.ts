import { expect, it } from 'vitest';
import { play } from 'zolvery/test';
import { game } from './game';

it('starts and refuses a bad move', async () => {
  const m = await play(game);
  expect(m.result).toBeNull();
  await m.refused(['sail', { from: -1, to: -1 }]);
});
