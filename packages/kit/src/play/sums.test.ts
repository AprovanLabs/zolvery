import { describe, expect, it } from 'vitest';
import { splitSums, sumsTo } from './sums';

const id = (n: number) => n;
const sum = (g: number[]) => g.reduce((a, b) => a + b, 0);

describe('sums', () => {
  it('finds every group that makes a total, smallest first', () => {
    const found = sumsTo([1, 2, 3, 5, 8, 9], 8, id);
    expect(found[0]).toEqual([8]);
    expect(found.map((g) => g.join('+')).sort()).toEqual(['5+2+1', '5+3', '8']);
    expect(sumsTo([1, 2], 9, id)).toEqual([]);
    expect(sumsTo([1, 1, 1, 1, 1, 1], 3, id, 4)).toHaveLength(4);
  });

  it('splits items into groups of one total', () => {
    const groups = splitSums([6, 5, 4, 4, 3, 2], 8, id)!;
    expect(groups.map(sum)).toEqual([8, 8, 8]);
    expect(splitSums([5, 5, 3, 3, 2, 2], 10, id)!.map(sum)).toEqual([10, 10]);
    expect(splitSums([4, 4, 3, 3], 7, id)).toHaveLength(2);
    expect(splitSums([5, 5, 5, 3], 9, id)).toBeNull();
    expect(splitSums([5, 2], 8, id)).toBeNull();
    expect(splitSums([], 8, id)).toBeNull();
  });
});
