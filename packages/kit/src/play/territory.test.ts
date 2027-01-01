import { describe, expect, it } from 'vitest';
import { chance } from '../runtime/chance';
import { flood } from './flood';
import { dealTerritories, type LandShape, territoryGraph, territoryMap } from './territory';

const seed = (i = 1) => chance(i.toString(16).padStart(64, '0'));
const SHAPES: LandShape[] = ['mainland', 'isthmus', 'islands', 'ring'];

describe('territoryMap', () => {
  it('makes joined maps of the asked size in every shape', () => {
    for (const shape of SHAPES)
      for (const count of [6, 12, 20, 33, 48])
        for (let k = 1; k <= 4; k++) {
          const map = territoryMap(seed(k * 100 + count), { count, shape });
          const g = territoryGraph(map);
          expect(map.shape).toBe(shape);
          expect(g.size).toBe(count);
          expect(flood(g, 0, () => true)).toHaveLength(count - 1);
          const listed = map.regions.flatMap((r, n) => {
            for (const i of r.territories) expect(map.territories[i].region).toBe(n);
            return r.territories;
          });
          expect(listed.sort((a, b) => a - b)).toEqual(g.cells);
          expect(new Set(map.territories.map((t) => t.name)).size).toBe(count);
          for (let c = 0; c < map.corners.length; c += 2) {
            expect(map.corners[c]).toBeGreaterThanOrEqual(0);
            expect(map.corners[c]).toBeLessThanOrEqual(map.width);
            expect(map.corners[c + 1]).toBeGreaterThanOrEqual(0);
            expect(map.corners[c + 1]).toBeLessThanOrEqual(map.height);
          }
          for (const { a, b, kind } of map.borders) {
            const shared = map.territories[a].outline.filter((c) =>
              map.territories[b].outline.includes(c),
            );
            expect(shared.length).toBe(kind === 'sea' ? shared.length : 2);
            if (kind === 'sea') expect(shared.length).toBeLessThan(2);
          }
        }
  });

  it('repeats for one seed and differs for another', () => {
    expect(territoryMap(seed(3))).toEqual(territoryMap(seed(3)));
    expect(territoryMap(seed(3)).corners).not.toEqual(territoryMap(seed(4)).corners);
  });

  it('has terrain, rivers, passes, harbors, and islands', () => {
    const map = territoryMap(seed(5), { count: 24, shape: 'isthmus', names: ['North'] });
    const ts = map.territories;
    expect(map.regions[0].name).toBe('North');
    expect(ts.filter((t) => t.terrain === 'mountain')).toHaveLength(5);
    expect(ts.some((t) => t.pass)).toBe(true);
    expect(ts.filter((t) => t.harbor).every((t) => t.coast)).toBe(true);
    expect(ts.some((t) => t.harbor)).toBe(true);
    expect(map.borders.some((b) => b.kind === 'river')).toBe(true);

    const isles = territoryGraph(territoryMap(seed(5), { count: 24, shape: 'islands' }));
    const dry = { size: isles.size, neighbors: isles.byLand };
    expect(flood(dry, 0, () => true).length).toBeLessThan(23);

    const bare = territoryMap(seed(5), { mountains: 0, rivers: 0, harbors: 0, regions: 1 });
    expect(bare.territories.every((t) => t.terrain === 'plain' && !t.harbor)).toBe(true);
    expect(bare.borders.some((b) => b.kind === 'river')).toBe(false);
  });

  it('reads borders, holders, and points', () => {
    const map = territoryMap(seed(8));
    const g = territoryGraph(map);
    expect(territoryGraph(map)).toBe(g);
    const { a, b, kind } = map.borders[0];
    expect(g.border(b, a)).toBe(kind);
    expect(g.border(a, a)).toBeNull();
    expect(g.border(-1, 3)).toBeNull();
    expect(g.isCell(g.size)).toBe(false);
    expect(g.holder(0, () => 2)).toBe(2);
    expect(g.holder(0, (i) => i)).toBeNull();
    expect(g.holder(0, () => null)).toBeNull();
    for (const i of g.cells) expect(g.at(...map.territories[i].at)).toBe(i);
    expect(g.at(-5, -5)).toBe(-1);
  });
});

describe('dealTerritories', () => {
  it('deals equal joined shares', () => {
    const map = territoryMap(seed(9), { count: 24 });
    const g = territoryGraph(map);
    const owner = dealTerritories(map, 4, seed(1), { each: 3 });
    for (let s = 0; s < 4; s++) {
      const mine = g.cells.filter((i) => owner[i] === s);
      expect(mine).toHaveLength(3);
      expect(flood(g, mine[0], (i) => owner[i] === s)).toHaveLength(2);
    }
    expect(dealTerritories(map, 3, seed(1)).includes(-1)).toBe(false);
    const mixed = dealTerritories(map, 5, seed(1), { together: false });
    expect(mixed.filter((o) => o === 4)).toHaveLength(4);
  });
});
