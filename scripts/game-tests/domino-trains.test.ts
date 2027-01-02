import { expect, it } from 'vitest';
import type { Random, Strength } from 'zolvery';
import { chance } from 'zolvery/runtime';
import { play } from 'zolvery/test';
import { choose } from '../../games/domino-trains/bot';
import { game } from '../../games/domino-trains/game';
import {
  knock,
  lay,
  type Play,
  plays,
  pull,
  see,
  start,
  type View,
} from '../../games/domino-trains/rules';
import summary from '../../games/domino-trains/summary';

type Player = (v: View, seat: number, r: Random) => Play;
const bot =
  (level: Strength): Player =>
  (v, seat, r) =>
    choose(v, seat, level, r);
const careless: Player = (v, seat, r) => r.pick(plays(v, seat, v.tiles));

/** How often `a` beats `b` over single rounds. */
function share(a: Player, b: Player, games: number) {
  const r = chance('7a'.repeat(32));
  let won = 0;
  for (let g = 0; g < games; g++) {
    const s = start(2, 1, r);
    const me = g % 2;
    while (!s.over) {
      const seat = s.turn;
      const v = see(s, seat);
      if (plays(v, seat, v.tiles).length) lay(s, seat, (seat === me ? a : b)(v, seat, r));
      else if (s.yard.length) pull(s, seat);
      else knock(s, seat);
    }
    const [x, y] = [s.scores[me], s.scores[1 - me]];
    won += x < y ? 1 : x === y ? 0.5 : 0;
  }
  return won / games;
}

it('finishes at every table size', async () => {
  const levels: Strength[] = ['hard', 'medium', 'easy', 'hard', 'medium'];
  for (const seats of [2, 3, 4, 5, 6]) {
    const m = await play(game, { seats });
    expect((await m.summary(summary))!.board!.rows).toBe(seats + 1);
    await m.autoplay(levels[seats - 2]);
    expect(m.state.round).toBe(2);
    expect(await m.summary(summary)).toMatchObject({ scores: m.state.scores, unit: 'pips' });
  }
});

it('rewards planning', () => {
  expect(share(careless, bot('medium'), 100)).toBeLessThan(0.45);
  expect(share(bot('hard'), bot('easy'), 100)).toBeGreaterThan(0.6);
  expect(share(bot('hard'), bot('medium'), 200)).toBeGreaterThan(0.5);
});
