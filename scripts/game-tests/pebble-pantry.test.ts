import { expect, it } from 'vitest';
import type { Random, Strength } from 'zolvery';
import { chance } from 'zolvery/runtime';
import { choose } from '../../games/pebble-pantry/bot';
import {
  outcome,
  over,
  type State,
  start,
  type Take,
  take,
  turnOf,
} from '../../games/pebble-pantry/rules';

type Player = (s: State, seat: number, r: Random) => Take;
const bot =
  (level: Strength): Player =>
  (s, seat, r) =>
    choose(s, seat, level, r);
const any: Player = (s, seat, r) => {
  const all: Take[] = [];
  s.bowls.forEach((b, from) => {
    b.forEach((c, shape) => {
      if (c)
        s.racks[seat].forEach((col, i) => {
          if (col.length < 4) all.push({ from, shape, col: i });
        });
    });
  });
  return r.pick(all);
};

function share(a: Player, b: Player, seats: number, games: number) {
  const r = chance('cd'.repeat(32));
  let won = 0;
  for (let g = 0; g < games; g++) {
    const s = start(seats, r);
    const me = g % seats;
    while (!over(s)) {
      const t = turnOf(s);
      take(s, t, (t === me ? a : b)(s, t, r), r);
    }
    if (outcome(s)!.winners.includes(me)) won++;
  }
  return won / games;
}

it('beats random play', () => {
  expect(share(bot('easy'), any, 2, 20)).toBeGreaterThan(0.8);
  expect(share(bot('medium'), any, 4, 8)).toBeGreaterThan(0.7);
});

it('plays harder at bigger tables', () => {
  expect(share(bot('hard'), bot('medium'), 3, 24)).toBeGreaterThan(0.45);
  expect(share(bot('hard'), bot('medium'), 4, 24)).toBeGreaterThan(0.35);
});
