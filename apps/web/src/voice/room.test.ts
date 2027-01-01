import { expect, it } from 'vitest';
import { fitFor, scrollFor } from './room';

it('fits a game above the pill', () => {
  expect(fitFor(400, 500, 500)).toBe(1);
  expect(fitFor(600, 480, 480)).toBe(0.8);
  // Too tall to shrink, so it scrolls.
  expect(fitFor(1000, 500, 500)).toBe(1);
  expect(fitFor(1000, 500, 300)).toBe(1);
  // An open pill shrinks a game a little, or leaves its size alone.
  expect(fitFor(400, 500, 450)).toBe(1);
  expect(fitFor(500, 500, 475)).toBe(0.95);
  expect(fitFor(600, 480, 456)).toBeCloseTo(0.76);
  expect(fitFor(500, 500, 400)).toBe(1);
  expect(fitFor(600, 480, 300)).toBe(0.8);
  expect(fitFor(0, 500, 500)).toBe(1);
});

it('scrolls targets into view', () => {
  expect(scrollFor(0, 400, 100, 200)).toBe(0);
  expect(scrollFor(0, 400, 500, 550)).toBe(166);
  expect(scrollFor(300, 400, 100, 150)).toBe(84);
  expect(scrollFor(300, 400, 5, 50)).toBe(0);
  // Too far apart for one view: the leading target wins.
  expect(scrollFor(0, 400, 100, 900, [850, 900])).toBe(516);
});
