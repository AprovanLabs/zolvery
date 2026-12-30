import { describe, expect, it } from 'vitest';
import { freeTile, spell, tilesFor } from './tiles';

describe('letter tiles', () => {
  it('spells with each tile once', () => {
    expect(tilesFor('letter', 'tree')).toEqual([2, 5, 1, 4]);
    expect(tilesFor('letter', 'teeter')).toBeNull();
    expect(freeTile('letter', 't', [2])).toBe(3);
    expect(spell('letter', [5, 1, 2])).toBe('ret');
  });
});
