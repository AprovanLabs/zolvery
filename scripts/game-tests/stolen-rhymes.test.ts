import { expect, it } from 'vitest';
import { play } from 'zolvery/test';
import { game } from '../../games/stolen-rhymes/game';
import { readRhymes, rhymeCount, rhymesAt } from '../../games/stolen-rhymes/rhymes';

/** Weeks in small runs, so no one test takes long. */
const RUNS = Array.from({ length: Math.ceil(rhymeCount / 8) }, (_, k) =>
  Array.from({ length: Math.min(8, rhymeCount - k * 8) }, (_, i) => k * 8 + i),
);

for (const run of RUNS)
  it(`has valid sets with eight examples each from week ${run[0] + 1}`, () => {
    for (const i of run) {
      const r = rhymesAt(i);
      expect(readRhymes(r)).toEqual(r);
      expect(r.examples.length).toBeGreaterThanOrEqual(8);
      expect(['ABAB', 'AABB', 'ABBA']).toContain(r.scheme);
    }
  });

for (const run of RUNS)
  it(`finishes every week by itself from week ${run[0] + 1}`, async () => {
    for (const i of run) {
      const m = await play(game, { content: rhymesAt(i) });
      await m.autoplay();
      expect(await m.entries()).toHaveLength(1);
    }
  });
