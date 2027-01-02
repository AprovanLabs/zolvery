import { expect, it } from 'vitest';
import type { BotContext, StartContext, Strength } from 'zolvery';
import { chance } from 'zolvery/runtime';
import { play } from 'zolvery/test';
import { game } from '../../games/sahkku/game';
import { race } from '../../games/sahkku/race';

const random = chance('5a'.repeat(32));

function finish(levels: Strength[]) {
  const ctx = { random, seats: 2, settings: {} } as unknown as StartContext;
  const s = game.setup(ctx);
  while (race.outcome(s) === null) {
    const turn = { ...ctx, seat: s.turn, strength: levels[s.turn] } as BotContext;
    const [name, args] = game.bot!(s, turn)!;
    game.moves[name](s, args as any, turn);
  }
  return race.outcome(s)!;
}

it('finishes', async () => {
  const m = await play(game);
  await m.autoplay('medium');
  expect(m.result?.winners).toHaveLength(1);
});

it('rewards stronger play', () => {
  let won = 0;
  for (let g = 0; g < 40; g++) {
    const me = g % 2;
    if (finish(me ? ['easy', 'medium'] : ['medium', 'easy']) === me) won++;
  }
  expect(won).toBeGreaterThan(40 / 2);
});
