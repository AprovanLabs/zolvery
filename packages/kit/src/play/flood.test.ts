import { describe, expect, it } from 'vitest';
import { flood } from './flood';
import { grid } from './grid';
import { hexGrid } from './hex';

describe('flood', () => {
  const g = grid(3);
  const v = [1, 1, 2, 2, 1, 2, 3, 2, 2];

  it('spreads outward from one cell or many', () => {
    expect(flood(g, 0, (i) => v[i] === 1)).toEqual([1, 4]);
    expect(flood(g, [0, 1, 4], (i) => v[i] === 2).sort()).toEqual([2, 3, 5, 7, 8]);
    expect(flood(g, 6, () => false)).toEqual([]);
  });

  it('works on hex boards', () => {
    const h = hexGrid(1);
    expect(flood(h, h.at(0, 0), () => true)).toHaveLength(6);
  });
});
