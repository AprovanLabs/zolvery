import { expect, it } from 'vitest';
import type { Strength } from 'zolvery';
import { chance } from 'zolvery/runtime';
import { play as match } from 'zolvery/test';
import { decide } from '../../games/ninety-nine/bot';
import { game } from '../../games/ninety-nine/game';
import { outcome, play, see, start } from '../../games/ninety-nine/rules';

/** Share of matches the first strength wins against the second. */
function duel(a: Strength, b: Strength, games: number, seats = 2) {
  let won = 0;
  for (let i = 0; i < games; i++) {
    const r = chance(i.toString(16).padStart(64, '0'));
    const s = start(seats, 8, r);
    const side = i % seats;
    while (!outcome(s)) {
      play(s, decide(see(s, s.turn), s.turn, s.turn === side ? a : b, r), r);
    }
    const w = outcome(s)!.winners;
    if (w.includes(side)) won += 1 / w.length;
  }
  return won / games;
}

it('makes harder computers stronger', () => {
  expect(duel('medium', 'easy', 100)).toBeGreaterThan(0.65);
  expect(duel('hard', 'easy', 100)).toBeGreaterThan(0.7);
  expect(duel('hard', 'easy', 100, 4)).toBeGreaterThan(0.35);
});

it('finishes a full table', async () => {
  const m = await match(game, { seats: 6 });
  await m.autoplay('medium');
  expect(m.result).not.toBeNull();
});
