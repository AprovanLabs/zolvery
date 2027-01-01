import { expect, it } from 'vitest';
import bank from '../../games/before-the-orchard/puzzles.txt';
import { parse, solveValley, write } from '../../games/before-the-orchard/valley';

// A road crosses, woods grow over it, woodcutters fell some, and a river floods in.
const VALLEY = 'river:a4b4c4 cutters:b3c4 woods:b3b4c4d4 road:b3b4b5 = 4321';
const { valley, answer } = parse(VALLEY);

it('keeps a bank of distinct valleys with one history each', () => {
  const lines = bank.trim().split(/\n+/);
  expect(lines).toHaveLength(800);
  expect(new Set(lines.map((l) => l.split('=')[0])).size).toBe(800);
  for (const line of lines) {
    const p = parse(line);
    expect(solveValley(p.valley).list).toEqual([p.answer]);
  }
  expect(write(valley.events, answer)).toBe(VALLEY);
});
