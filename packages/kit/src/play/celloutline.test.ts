import { describe, expect, it } from 'vitest';
import { cellOutline, type OutlineOptions } from './celloutline';

const draw = (map: string[], o: OutlineOptions = { round: 0 }) => {
  const all = map.join('');
  return cellOutline(map.length, map[0].length, (c) => all[c] === '#', o);
};

describe('cellOutline', () => {
  it('joins touching cells into one shape', () => {
    expect(draw(['##', '#.'])).toBe('M2 0L2 1L1 1L1 2L0 2L0 0Z');
    expect(draw(['..'])).toBe('');
  });

  it('keeps cells that meet at a corner apart', () => {
    expect(draw(['#.', '.#']).split('Z')).toHaveLength(3);
    expect(draw(['.#', '#.']).split('Z')).toHaveLength(3);
    // A ring that closes only at a corner is still one outline.
    expect(draw(['###', '#.#', '##.'])).toBe('M3 0L3 2L2 2L2 1L1 1L1 2L2 2L2 3L0 3L0 0Z');
    expect(draw(['##.', '#.#', '###']).split('Z')).toHaveLength(2);
  });

  it('leaves holes open', () => {
    expect(draw(['###', '#.#', '###'])).toContain('M1 1L1 2L2 2L2 1Z');
  });

  it('pulls in and rounds', () => {
    expect(draw(['#'], { round: 0.25, inset: 0.1 })).toBe(
      'M0.65 0.1Q0.9 0.1 0.9 0.35L0.9 0.65Q0.9 0.9 0.65 0.9L0.35 0.9Q0.1 0.9 0.1 0.65L0.1 0.35Q0.1 0.1 0.35 0.1Z',
    );
  });
});
