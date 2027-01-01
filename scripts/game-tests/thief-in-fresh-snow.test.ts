import { expect, it } from 'vitest';
import type { Strength } from 'zolvery';
import { chance } from 'zolvery/runtime';
import { choose } from '../../games/thief-in-fresh-snow/bot';
import { look, outcome, sneak, start, steps } from '../../games/thief-in-fresh-snow/rules';
import { makeField, PRIZES, playable } from '../../games/thief-in-fresh-snow/terrain';

const seeded = (k: number) => chance(k.toString(16).padStart(64, '0'));

it('generates fair fields with cover near every square', () => {
  const seen = new Set<string>();
  for (let k = 1; k <= 30; k++) {
    const f = makeField(seeded(k));
    expect(playable(f)).toBe(true);
    expect(new Set(f.prizes).size).toBe(PRIZES);
    for (let j = 1; j < f.stream.length; j++) expect(steps(f.stream[j - 1], f.stream[j])).toBe(1);
    seen.add(f.ground.join(''));
  }
  expect(seen.size).toBeGreaterThan(25);
  expect(makeField(seeded(3))).toEqual(makeField(seeded(3)));
});

it('play better on hard than on easy', () => {
  const levels: Strength[] = ['hard', 'easy'];
  let won = 0;
  for (let k = 0; k < 40; k++) {
    const r = seeded(100 + (k >> 1));
    const s = start(r);
    while (!outcome(s)) {
      const seat = s.n % 2;
      sneak(s, seat, choose(look(s, seat), levels[(seat + k) % 2], r), r);
    }
    if (outcome(s)!.winners[0] === k % 2) won++;
  }
  expect(won).toBeGreaterThan(22);
});
