import { expect, it } from 'vitest';
import type { Strength } from 'zolvery';
import { chance } from 'zolvery/runtime';
import { play } from 'zolvery/test';
import { decide } from '../../games/dhumbal/bot';
import { game } from '../../games/dhumbal/game';
import { outcome, see, show, start, play as throwCards } from '../../games/dhumbal/rules';

/** Share of matches the first strength wins against the second. */
function duel(a: Strength, b: Strength, games: number) {
  let won = 0;
  for (let i = 0; i < games; i++) {
    const r = chance(i.toString(16).padStart(64, '0'));
    const s = start(2, 5, 7, r);
    const side = i % 2;
    while (!outcome(s)) {
      const m = decide(see(s, s.turn), s.turn, s.turn === side ? a : b, r);
      if (m === 'show') show(s, r);
      else throwCards(s, m, r);
    }
    const w = outcome(s)!.winners;
    if (w.includes(side)) won += 1 / w.length;
  }
  return won / games;
}

it('makes harder computers stronger', () => {
  expect(duel('medium', 'easy', 60)).toBeGreaterThan(0.55);
  expect(duel('hard', 'easy', 60)).toBeGreaterThan(0.6);
  expect(duel('hard', 'medium', 200)).toBeGreaterThan(0.52);
});

it('finishes a full table', async () => {
  const m = await play(game, { seats: 5, settings: { rounds: '3', limit: '5' } });
  await m.autoplay('medium');
  expect(m.result).not.toBeNull();
});
