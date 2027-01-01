import { describe, expect, it } from 'vitest';
import { explore, fogOver, hideInFog, isExplored, pathInFog, sightFrom } from './fog';
import { ALL_DIRS, grid } from './grid';
import { hexGrid } from './hex';

const g = grid(5);

describe('fog', () => {
  it('sees around a cell on squares and hexes', () => {
    expect(sightFrom(g, 12, 1)).toHaveLength(5);
    expect(sightFrom(g, 12, 2, ALL_DIRS)).toHaveLength(25);
    expect(sightFrom(g, 0, 1, ALL_DIRS).sort()).toEqual([0, 1, 5, 6]);
    const h = hexGrid(3);
    expect(sightFrom(h, h.cells[18], 1)).toHaveLength(7);
  });

  it('remembers what was explored and hides the rest', () => {
    const fog = explore(fogOver(g), [0, 1, 2]);
    expect(isExplored(fog, 2)).toBe(true);
    expect(isExplored(fog, 3)).toBe(false);
    expect(explore(fog, [1])).toBe(fog);
    expect(hideInFog(fog, g.cells, '?').slice(1, 4)).toEqual([1, 2, '?']);
    expect(pathInFog(fog, [0, 5, 1, 2])).toEqual([1, 2]);
    expect(pathInFog(fog, [0, 5])).toEqual([]);
  });
});
