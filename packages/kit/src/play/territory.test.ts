import { describe, expect, it } from 'vitest';
import { chance } from '../runtime/chance';
import { flood, routes } from './flood';
import {
  dealTerritories,
  dealTerritoryGroups,
  type LandShape,
  type TerritoryMap,
  territoryGraph,
  territoryMap,
} from './territory';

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

describe('symmetric territory maps', () => {
  const make = (k: number, o: Parameters<typeof territoryMap>[1] = {}) =>
    territoryMap(seed(k), { count: 16, regions: 4, ...o, symmetry: 'half-turn' });

  it('repeats one half in the other for every shape and size', () => {
    for (const shape of SHAPES)
      for (const count of [6, 11, 16, 30, 48])
        for (let k = 1; k <= 2; k++) {
          const map = make(k * 50 + count, { count, shape, regions: undefined });
          const g = territoryGraph(map);
          const s = g.symmetry!;
          const n = Math.ceil(count / 2) * 2;
          expect(map.shape).toBe(shape);
          expect(g.size).toBe(n);
          expect(flood(g, 0, () => true)).toHaveLength(n - 1);
          expect(s.half).toHaveLength(n / 2);
          expect(s.axis).toEqual([]);
          const half = new Set(s.half);
          const ts = map.territories;
          for (const i of g.cells) {
            const j = s.twin(i);
            expect(s.twin(j)).toBe(i);
            expect(half.has(i)).not.toBe(half.has(j));
            const look = (c: number) => [ts[c].terrain, ts[c].pass, ts[c].harbor, ts[c].coast];
            expect(look(j)).toEqual(look(i));
            expect(g.at(...ts[i].at)).toBe(i);
          }
          for (const { a, b, kind } of map.borders)
            expect(g.border(s.twin(a), s.twin(b))).toBe(kind);
          for (const r of map.regions) {
            const other = map.regions[ts[s.twin(r.territories[0])].region].territories;
            expect(r.territories.map(s.twin).sort((a, b) => a - b)).toEqual(other);
          }
          expect(new Set(ts.map((t) => t.name)).size).toBe(n);
          for (let c = 0; c < map.corners.length; c += 2) {
            expect(map.corners[c]).toBeGreaterThanOrEqual(0);
            expect(map.corners[c]).toBeLessThanOrEqual(map.width);
            expect(map.corners[c + 1]).toBeGreaterThanOrEqual(0);
            expect(map.corners[c + 1]).toBeLessThanOrEqual(map.height);
          }
        }
  });

  it('offers the same symmetry helpers as grids', () => {
    const map = make(3);
    const s = territoryGraph(map).symmetry!;
    const [a, b] = s.half;
    expect(s.both([a, b, s.twin(a)])).toEqual([a, s.twin(a), b, s.twin(b)]);
    expect(s.twin(99)).toBe(-1);
    const values = map.territories.map((_, i) => i);
    const copied = s.copy(values);
    expect(copied[s.twin(a)]).toBe(a);
    expect(values[s.twin(a)]).toBe(s.twin(a));
    expect(make(3)).toEqual(map);
    expect(territoryGraph(territoryMap(seed(3))).symmetry).toBeNull();
  });

  it('keeps the asked number of borders between the halves', () => {
    for (const shape of SHAPES)
      for (let k = 1; k <= 3; k++) {
        const map = make(k, { shape, front: 4 });
        const half = new Set(map.half);
        expect(
          map.borders.filter(({ a, b }) => half.has(a) !== half.has(b)).length,
        ).toBeGreaterThanOrEqual(4);
      }
  });

  it('leaves out passes when asked', () => {
    for (let k = 1; k <= 4; k++) {
      expect(make(k, { shape: 'isthmus', passes: false }).territories.some((t) => t.pass)).toBe(
        false,
      );
      const plain = territoryMap(seed(k), { count: 24, shape: 'isthmus', passes: false });
      expect(plain.territories.some((t) => t.pass)).toBe(false);
    }
    expect(make(2, { shape: 'isthmus' }).territories.filter((t) => t.pass)).toHaveLength(2);
  });

  it('deals two seats matching starts', () => {
    for (const shape of SHAPES) {
      const map = make(7, { shape });
      const g = territoryGraph(map);
      const s = g.symmetry!;
      for (const o of [{ each: 3 }, { each: 4, together: false }, {}]) {
        const owner = dealTerritories(map, 2, seed(2), o);
        expect(owner.filter((w) => w === 0)).toHaveLength(o.each ?? 8);
        for (const i of g.cells) expect(owner[s.twin(i)]).toBe(owner[i] < 0 ? -1 : 1 - owner[i]);
      }
      const owner = dealTerritories(map, 2, seed(2), { each: 3 });
      expect(flood(g, owner.indexOf(0), (i) => owner[i] === 0)).toHaveLength(2);
    }
  });
});

it('draws the same map however an engine sorts', () => {
  const usual = territoryMap(seed(11), { count: 24 });
  const sort = Array.prototype.sort;
  // An insertion sort compares in another order than the engine's own.
  Array.prototype.sort = function <T>(this: T[], by?: (a: T, b: T) => number) {
    if (!by) return sort.call(this);
    for (let i = 1; i < this.length; i++)
      for (let j = i; j > 0 && by(this[j - 1], this[j]) > 0; j--)
        [this[j - 1], this[j]] = [this[j], this[j - 1]];
    return this;
  };
  let other: typeof usual;
  try {
    other = territoryMap(seed(11), { count: 24 });
  } finally {
    Array.prototype.sort = sort;
  }
  expect(other).toEqual(usual);
});

describe('options for symmetric maps and deals', () => {
  const make = (k: number, o: Parameters<typeof territoryMap>[1] = {}) =>
    territoryMap(seed(k), { count: 20, ...o, symmetry: 'half-turn' });
  const apart = (map: TerritoryMap, owner: number[]) => {
    const g = territoryGraph(map);
    const steps = routes(
      g,
      g.cells.filter((i) => owner[i] === 0),
    ).steps;
    return Math.min(...g.cells.filter((i) => owner[i] > 0).map((i) => steps[i]));
  };

  it('keeps the asked number of borders by land between the halves', () => {
    for (const shape of SHAPES)
      for (const [count, landFront] of [
        [10, 3],
        [16, 4],
        [32, 8],
      ])
        for (let k = 1; k <= 3; k++) {
          const map = make(k, { count, shape, landFront, crossings: 0 });
          const dry = territoryGraph(map).symmetry!.front.filter((b) => b.kind !== 'sea');
          expect(dry.length).toBeGreaterThanOrEqual(landFront);
          if (shape !== 'islands') expect(map.borders.some((b) => b.kind === 'sea')).toBe(false);
        }
  });

  it('finds the borders between halves and the twin of each border', () => {
    const map = make(5, { shape: 'mainland', landFront: 3 });
    const g = territoryGraph(map);
    const s = g.symmetry!;
    const half = new Set(s.half);
    expect(s.front).toEqual(map.borders.filter(({ a, b }) => half.has(a) !== half.has(b)));
    for (const e of map.borders) {
      const t = s.twinBorder(e)!;
      expect(s.twinBorder(e.b, e.a)).toBe(t);
      expect([t.a, t.b].sort()).toEqual([s.twin(e.a), s.twin(e.b)].sort());
      expect(s.twinBorder(t)).toBe(e);
    }
    expect(s.twinBorder(0, 0)).toBeNull();
    expect(s.twinBorder(0, 99)).toBeNull();
    for (const e of s.front) e.kind = 'river';
    for (const e of s.front) {
      expect(g.border(e.a, e.b)).toBe('river');
      expect(s.twinBorder(e)!.kind).toBe('river');
    }
  });

  it('makes one region of the whole map and rounds odd counts up', () => {
    for (const shape of SHAPES) {
      const map = make(2, { shape, regions: 1, harbors: 3 });
      expect(map.regions).toHaveLength(1);
      expect(map.regions[0].territories).toHaveLength(20);
      expect(map.territories.every((t) => t.region === 0)).toBe(true);
      expect(map.territories.filter((t) => t.harbor)).toHaveLength(4);
    }
    expect(make(2, { shape: 'mainland', regions: 3 }).regions).toHaveLength(4);
  });

  for (const sym of [true, false])
    describe(sym ? 'dealing on a symmetric map' : 'dealing on any map', () => {
      const seats = sym ? 2 : 3;
      const board = (k: number) =>
        territoryMap(seed(k), {
          count: 24,
          shape: 'mainland',
          symmetry: sym ? 'half-turn' : undefined,
        });
      const count = (owner: number[], s: number) => owner.filter((o) => o === s).length;

      it('tells where each area began', () => {
        const map = board(1);
        for (const together of [true, false]) {
          const { owner, starts } = dealTerritoryGroups(map, seats, seed(1), { each: 3, together });
          expect(owner).toEqual(dealTerritories(map, seats, seed(1), { each: 3, together }));
          expect(starts.map((i) => owner[i])).toEqual(starts.map((_, s) => s));
        }
        expect(dealTerritoryGroups(map, 0, seed(1)).starts).toEqual([]);
      });

      it('grows from the given starts', () => {
        const map = board(2);
        const g = territoryGraph(map);
        for (const together of [true, false]) {
          const { owner, starts } = dealTerritoryGroups(map, seats, seed(3), {
            each: 3,
            together,
            starts: [-1, 7],
          });
          expect(starts[1]).toBe(7);
          expect(owner[7]).toBe(1);
          expect(count(owner, 0)).toBe(3);
          expect(count(owner, 1)).toBe(3);
          if (sym) expect(starts[0]).toBe(g.symmetry!.twin(7));
          if (together) expect(flood(g, 7, (i) => owner[i] === 1)).toHaveLength(2);
        }
        const given = sym ? [4] : [0, 12, 23];
        const { starts } = dealTerritoryGroups(map, seats, seed(3), { each: 2, starts: given });
        expect(starts.slice(0, given.length)).toEqual(given);
      });

      it('deals only territories that fit', () => {
        const map = board(3);
        const fits = (i: number) =>
          map.territories[i].terrain === 'plain' && !map.territories[i].pass;
        for (const o of [{ each: 3 }, {}, { together: false }]) {
          const owner = dealTerritories(map, seats, seed(4), { ...o, fits });
          owner.forEach((w, i) => {
            if (w >= 0) expect(fits(i)).toBe(true);
          });
          expect(count(owner, 0)).toBeGreaterThanOrEqual(3);
          expect(count(owner, 1)).toBe(count(owner, 0));
        }
        const none = dealTerritoryGroups(map, seats, seed(4), { fits: () => false });
        expect(none.owner.every((w) => w === -1)).toBe(true);
        expect(none.starts.every((i) => i === -1)).toBe(true);
      });

      it('keeps areas the asked distance apart', () => {
        for (let k = 1; k <= 6; k++) {
          const map = board(k);
          expect(
            apart(map, dealTerritories(map, seats, seed(k), { each: 2, gap: 3 })),
          ).toBeGreaterThanOrEqual(3);
          const close = apart(map, dealTerritories(map, seats, seed(k), { each: 2, gap: [1, 2] }));
          expect(close).toBeLessThanOrEqual(2);
        }
      });
    });
});
