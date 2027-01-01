import { expect, it } from 'vitest';
import { bestOf, type Random, type Strength } from 'zolvery';
import { chance } from 'zolvery/runtime';
import { choose } from '../../games/spool-and-loom/bot';
import {
  clothOf,
  gain,
  keep,
  over,
  scores,
  see,
  start,
  type View,
  type Weave,
} from '../../games/spool-and-loom/rules';

type Player = (v: View, seat: number, r: Random) => Weave;
const bot =
  (s: Strength): Player =>
  (v, seat, r) =>
    choose(v, seat, s, r);
const greedy: Player = (v, seat, r) => {
  const c = clothOf(v.kept[seat]);
  return bestOf(v.hand, (x) => gain(c, x), r)!;
};
const careless: Player = (v, _, r) => r.pick(v.hand);

function simulate(players: Player[], r: Random) {
  const s = start(players.length, r);
  while (!over(s)) {
    const picks = players.map((p, i) => p(see(s, i), i, r));
    picks.forEach((c, i) => {
      keep(s, i, c, r);
    });
  }
  return scores(s.kept);
}

/** The share of games `a` wins against a table of `b`, moving around the seats. */
function share(a: Player, b: Player, seats: number, games: number) {
  const r = chance('cd'.repeat(32));
  let won = 0;
  for (let g = 0; g < games; g++) {
    const me = g % seats;
    const all = simulate(
      Array.from({ length: seats }, (_, i) => (i === me ? a : b)),
      r,
    );
    const top = Math.max(...all);
    if (all[me] === top) won += 1 / all.filter((x) => x === top).length;
  }
  return won / games;
}

it('beats careless and short-sighted play', () => {
  expect(share(bot('easy'), careless, 3, 80)).toBeGreaterThan(0.6);
  expect(share(bot('medium'), bot('easy'), 3, 80)).toBeGreaterThan(0.45);
  expect(share(bot('medium'), greedy, 4, 100)).toBeGreaterThan(0.33);
  expect(share(bot('hard'), greedy, 3, 12)).toBeGreaterThan(0.45);
});
