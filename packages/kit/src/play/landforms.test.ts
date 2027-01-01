import { describe, expect, it } from 'vitest';
import { chance } from '../runtime/chance';
import { divideNet } from './divide';
import { edgeNet } from './edges';
import { flood } from './flood';
import { ALL_DIRS, grid } from './grid';
import { drainHeights, heightMap, steepest } from './heights';
import { hexGrid, hexMap } from './hex';
import {
  chokepoints,
  growPatch,
  type IslandShape,
  isJoined,
  linkCells,
  makeBarrier,
  makeIsland,
  makeLandforms,
  makeRidge,
  type SymmetryKind,
  spreadKinds,
  symmetry,
} from './landforms';
import { placeNames } from './placenames';
import { makeRiver, makeStream, riverNet } from './river';
import { landmasses } from './terrain';

const seed = (i = 1) => chance(i.toString(16).padStart(64, '0'));
const seeds = Array.from({ length: 12 }, (_, i) => i + 1);
const g = grid(9);
const h = hexGrid(5);
const boards = [g, h];
const within = (cells: readonly number[]) => {
  const set = new Set(cells);
  return (i: number) => set.has(i);
};

describe('isJoined and chokepoints', () => {
  const b = grid(5);
  // Two blocks joined through the middle cell.
  const land = within([0, 1, 5, 6, 7, 12, 17, 18, 19, 23, 24]);
  it('tells whether open cells join', () => {
    expect(isJoined(b, land)).toBe(true);
    expect(isJoined(b, (i) => land(i) && i !== 12)).toBe(false);
    expect(isJoined(b, within([0, 1, 2]), { room: 2 })).toBe(false);
    expect(isJoined(b, () => false)).toBe(false);
    expect(isJoined(b, within([0, 6]))).toBe(false);
    expect(isJoined(b, within([0, 6]), { dirs: ALL_DIRS })).toBe(true);
  });
  it('counts the cells each chokepoint holds on', () => {
    const cuts = chokepoints(b, land, { least: 2 });
    expect(cuts).toContainEqual({ cell: 12, cut: 5 });
    expect(cuts).toContainEqual({ cell: 7, cut: 4 });
    expect(chokepoints(b)).toEqual([]);
  });
  it('agrees with removing each cell', () => {
    for (const k of seeds) {
      const r = seed(k);
      const on = h.fill(() => r.next() < 0.6);
      const cuts = new Map(chokepoints(h, (i) => on[i]).map((c) => [c.cell, c.cut]));
      for (const i of h.cells) {
        if (!on[i]) continue;
        const all = [i, ...flood(h, i, (j) => on[j])];
        const parts = landmasses(h, (j) => j !== i && all.includes(j));
        expect(cuts.get(i) ?? 0).toBe(all.length - 1 - (parts[0]?.length ?? 0));
      }
    }
  });
});

describe('symmetry', () => {
  it('pairs cells both ways', () => {
    for (const b of [
      ...boards,
      grid(6, 8),
      hexMap(['.....', '......', '.......', '......', '.....']).hex,
    ])
      for (const kind of ['half-turn', 'up-down', 'left-right'] as SymmetryKind[]) {
        const s = symmetry(b, kind);
        for (const i of b.cells) expect(s.twin(s.twin(i))).toBe(i);
        expect(s.half.length * 2 + s.axis.length).toBe(b.size);
      }
  });
  it('copies one half onto the other', () => {
    const s = symmetry(g);
    expect(s.axis).toEqual([40]);
    expect(s.twin(80)).toBe(0);
    expect(s.half).toContain(80);
    expect(s.both([80, 0])).toEqual([80, 0]);
    const v = g.fill(0);
    v[80] = 1;
    expect(s.copy(v)[0]).toBe(1);
    expect(symmetry(g, 'left-right').twin(0)).toBe(8);
    expect(symmetry(g, 'up-down').twin(0)).toBe(72);
  });
});

describe('growPatch and makeRidge', () => {
  it('grows joined patches of the asked size', () => {
    for (const b of boards)
      for (const k of seeds) {
        const p = growPatch(seed(k), b, b.cells[30], 8);
        expect(p).toHaveLength(8);
        expect(isJoined(b, within(p))).toBe(true);
      }
    expect(growPatch(seed(), g, 0, 5, { fits: (i) => i < 3 })).toHaveLength(3);
    const plot = growPatch(seed(), g, 40, 9, { square: true });
    expect(new Set(plot.map(g.row)).size * new Set(plot.map(g.col)).size).toBe(9);
  });
  it('leans toward favored cells', () => {
    let right = 0;
    for (const k of seeds)
      right += growPatch(seed(k), g, 40, 7, { toward: (i) => (g.col(i) > 4 ? 2 : 0) }).filter(
        (i) => g.col(i) > 4,
      ).length;
    expect(right).toBeGreaterThan(seeds.length * 3);
  });
  it('lays ridges with gaps', () => {
    for (const b of boards)
      for (const k of seeds) {
        const r = makeRidge(seed(k), b, { length: 5, gaps: 1 })!;
        expect(r.cells).toHaveLength(4);
        expect(r.gaps).toHaveLength(1);
        expect(isJoined(b, within([...r.cells, ...r.gaps]))).toBe(true);
        expect(landmasses(b, within(r.cells))).toHaveLength(2);
      }
    const flat = makeRidge(seed(), g, { length: 5, lay: 'across', wander: 0 })!;
    expect(new Set(flat.cells.map(g.row)).size).toBe(1);
    expect(makeRidge(seed(), g, { length: 100 })).toBeNull();
    expect(makeRidge(seed(), g, { length: 20, least: 5, wander: 0, lay: 'down' })).not.toBeNull();
  });
});

describe('makeBarrier', () => {
  it('splits a board in two and opens crossings', () => {
    for (const b of boards)
      for (const lay of ['across', 'down'] as const)
        for (const k of seeds) {
          const m = makeBarrier(seed(k), b, { lay, crossings: 2, wander: 0.8 })!;
          for (let j = 1; j < m.line.length; j++)
            expect(b.neighbors(m.line[j - 1])).toContain(m.line[j]);
          expect(landmasses(b, (i) => m.side[i] >= 0)).toHaveLength(2);
          for (const part of landmasses(b, (i) => m.side[i] >= 0))
            expect(new Set(part.map((i) => m.side[i])).size).toBe(1);
          expect(m.crossings).toHaveLength(2);
          expect(isJoined(b, (i) => !m.cells.includes(i))).toBe(true);
        }
  });
  it('keeps to its place and avoids closed cells', () => {
    const m = makeBarrier(seed(), g, { lay: 'across', at: 0.5, wander: 0 })!;
    expect(m.line.every((i) => g.row(i) === 4)).toBe(true);
    expect(makeBarrier(seed(), g, { lay: 'across', fits: (i) => g.col(i) !== 4 })).toBeNull();
  });
});

describe('makeLandforms', () => {
  it('lays forms apart and leaves open ground joined', () => {
    for (const b of boards)
      for (const k of seeds) {
        const m = makeLandforms(seed(k), b, {
          ground: '.',
          forms: [
            { kind: '~', size: [3, 5] },
            { kind: '^', shape: 'ridge', size: 4, gaps: 1 },
            { kind: 'T', size: 2, count: 2, passable: true },
          ],
        })!;
        expect(m.forms).toHaveLength(4);
        expect(isJoined(b, (i) => m.tiles[i] === '.' || m.tiles[i] === 'T')).toBe(true);
        for (const f of m.forms) {
          expect(f.cells.every((i) => m.tiles[i] === f.kind)).toBe(true);
          for (const i of f.cells)
            for (const j of b.neighbors(i)) if (m.tiles[j] !== '.') expect(f.cells).toContain(j);
        }
      }
  });
  it('repeats forms for both sides', () => {
    for (const b of [...boards, grid(8)])
      for (const kind of ['half-turn', 'up-down', 'left-right'] as SymmetryKind[]) {
        const s = symmetry(b, kind);
        const m = makeLandforms(seed(2), b, {
          ground: 0,
          symmetry: kind,
          forms: [
            { kind: 1, size: 4, middle: true },
            { kind: 2, size: [1, 3], cover: 4 },
          ],
        })!;
        for (const i of b.cells) expect(m.tiles[i]).toBe(m.tiles[s.twin(i)]);
        expect(isJoined(b, within(m.forms[0].cells))).toBe(true);
        expect(m.tiles.filter((t) => t === 2)).toHaveLength(8);
      }
  });
  it('honors limits and reports when nothing fits', () => {
    const m = makeLandforms(seed(), g, {
      ground: 0,
      inset: 1,
      taken: [40],
      room: 2,
      forms: [{ kind: 1, size: 3, count: 3 }],
    })!;
    for (const i of g.cells)
      if (m.tiles[i]) {
        expect(g.neighbors(i)).toHaveLength(4);
        expect(g.distance(i, 40)).toBeGreaterThan(1);
      }
    expect(isJoined(g, (i) => !m.tiles[i] && i !== 40, { room: 2 })).toBe(true);
    const big = { kind: 1, size: 200 };
    expect(makeLandforms(seed(), g, { ground: 0, forms: [big] })).toBeNull();
    expect(
      makeLandforms(seed(), g, { ground: 0, forms: [{ ...big, optional: true }] })!.forms,
    ).toEqual([]);
  });
});

describe('makeIsland', () => {
  const shapes: IslandShape[] = ['round', 'neck', 'cape', 'bay'];
  it('makes one island of the exact size with no lakes', () => {
    for (const b of [h, grid(11)])
      for (const shape of shapes)
        for (const k of [1, 2, 3]) {
          const isle = makeIsland(seed(k), b, { size: 25, shape })!;
          expect(new Set(isle).size).toBe(25);
          const on = within(isle);
          expect(isJoined(b, on, { room: b === h ? 2 : 1 })).toBe(true);
          expect(landmasses(b, (i) => !on(i))).toHaveLength(1);
        }
  });
  it('gives necks a narrow pass and keeps chosen cells', () => {
    const narrow = (shape: IslandShape) =>
      seeds.filter((k) => {
        const isle = makeIsland(seed(k), h, { size: 25, shape })!;
        return chokepoints(h, within(isle), { least: 3 }).length > 0;
      }).length;
    expect(narrow('neck')).toBeGreaterThan(narrow('round'));
    const keep = [h.at(3, -3), h.at(3, -2), h.at(3, -1), h.at(3, 0)];
    const isle = makeIsland(seed(), h, { size: 25, keep })!;
    expect(isle).toEqual(expect.arrayContaining(keep));
    expect(makeIsland(seed(), g, { size: 200 })).toBeNull();
  });
});

describe('spreadKinds and linkCells', () => {
  it('deals exact counts and gathers kinds', () => {
    const alike = (clump: number) => {
      let n = 0;
      for (const k of seeds) {
        const kinds = spreadKinds(seed(k), g, [27, 27, 27], { clump });
        for (const v of [0, 1, 2]) expect(kinds.filter((x) => x === v)).toHaveLength(27);
        for (const i of g.cells) n += g.neighbors(i).filter((j) => kinds[j] === kinds[i]).length;
      }
      return n;
    };
    expect(alike(1)).toBeGreaterThan(alike(0) * 1.5);
    expect(spreadKinds(seed(), g, [2], { cells: [3, 4] }).filter((v) => v === 0)).toHaveLength(2);
  });
  it('links every cell with the asked loops', () => {
    const b = grid(3);
    const cells = [0, 1, 2, 3, 4, 6, 7];
    for (const k of seeds) {
      const links = linkCells(seed(k), b, cells, { loops: 1, most: 3 })!;
      expect(links).toHaveLength(7);
      const net = edgeNet(
        b.cells.map((i) => [b.col(i), b.row(i)] as const),
        links,
      );
      expect(flood(net, 0, () => true)).toHaveLength(6);
      for (const i of cells) expect(net.around(i).length).toBeLessThanOrEqual(3);
    }
    expect(linkCells(seed(), b, [0, 8])).toBeNull();
  });
});

describe('heightMap', () => {
  it('spreads hills evenly over every height', () => {
    const b = grid(6);
    const m = heightMap(seed(), b, { high: 9, peaks: 2 });
    expect(heightMap(seed(), b, { high: 9, peaks: 2 })).toEqual(m);
    for (let v = 1; v <= 9; v++) expect(m.filter((x) => x === v)).toHaveLength(4);
  });
  it('makes slopes that drain without cliffs', () => {
    for (const b of boards)
      for (const k of seeds) {
        const m = heightMap(seed(k), b, { shape: 'slope', high: 4, cliff: 1, drains: true });
        expect(steepest(b, m)).toBeLessThanOrEqual(1);
        const low = b.cells.filter((i) => b.row(i) === b.row(b.size - 1));
        expect(drainHeights(b, m, low)).toEqual(m);
        expect(m[0]).toBeGreaterThan(m[b.size - 1]);
      }
    const m = heightMap(seed(), g, { shape: 'slope', toward: 'right', rough: 0 });
    expect(m[g.at(4, 0)]).toBe(5);
    expect(m[g.at(4, 8)]).toBe(1);
  });
  it('fills hollows and carries streams', () => {
    const b = grid(3);
    expect(drainHeights(b, [3, 3, 3, 3, 1, 3, 2, 2, 2])).toEqual([3, 3, 3, 3, 2, 3, 2, 2, 2]);
    const m = heightMap(seed(), g, { shape: 'slope', high: 3, drains: true });
    expect(makeStream(seed(), g, { height: m })).not.toBeNull();
  });
});

describe('divideNet', () => {
  const at: [number, number][] = [];
  const links: [number, number][] = [];
  for (let r = 0; r < 6; r++)
    for (let c = 0; c < 4; c++) {
      const i = at.push([c + (r % 2) / 2, r * 0.87]) - 1;
      for (let j = 0; j < i; j++)
        if (Math.hypot(at[i][0] - at[j][0], at[i][1] - at[j][1]) < 1.1) links.push([j, i]);
    }
  const net = edgeNet(at, links);
  it('leaves a few crossings between two joined sides', () => {
    for (const k of seeds) {
      const d = divideNet(seed(k), net, { crossings: 2 })!;
      expect(d.crossings).toHaveLength(2);
      expect(net.groups((e) => !d.closed.includes(e))).toHaveLength(1);
      const cut = [...d.closed, ...d.crossings];
      expect(net.groups((e) => !cut.includes(e))).toHaveLength(2);
      expect(d.side.filter((s) => s === 0)).toHaveLength(12);
      expect(d.line.length).toBeGreaterThan(2);
    }
    expect(divideNet(seed(), net, { crossings: 50 })).toBeNull();
  });
});

describe('placeNames', () => {
  it('invents different names', () => {
    const names = placeNames(seed(), 30);
    expect(new Set(names).size).toBe(30);
    expect(placeNames(seed(), 30)).toEqual(names);
    const more = placeNames(seed(), 10, { taken: names, kind: 'coast', longest: 8 });
    for (const n of more) {
      expect(names).not.toContain(n);
      expect(n.length).toBeLessThanOrEqual(8);
    }
    expect(placeNames(seed(), 1, { heads: ['Mill'], tails: [' End'] })).toEqual(['Mill End']);
    expect(new Set(placeNames(seed(), 3, { heads: ['A'], tails: ['b'] })).size).toBe(3);
  });
});

describe('journey rivers', () => {
  it('keep both mouths in reach from every fork', () => {
    for (const k of seeds) {
      const river = makeRiver(seed(k), { length: 7, journey: { shortest: 4 } });
      const net = riverNet(river);
      expect(net.springs).toHaveLength(1);
      expect(net.mouths).toHaveLength(2);
      expect(river.bends).toHaveLength(river.channels.length);
      for (const i of net.cells) {
        if (net.mouths.includes(i)) continue;
        const out = net.below(i);
        expect(out).toHaveLength(2);
        expect(net.beside(out[0])[1]).not.toBe(net.beside(out[1])[1]);
        expect(net.downstream(i)).toEqual(expect.arrayContaining([...net.mouths]));
      }
      const fewest = net.reckon(
        () => 0,
        (d) => 1 + Math.min(...d),
      );
      expect(fewest[0]).toBeGreaterThanOrEqual(4);
    }
  });
  it('fits bounds and falls back on hard settings', () => {
    const river = makeRiver(seed(), {
      length: 12,
      journey: { shortest: 11, exits: 1, skips: 0 },
      toward: 'right',
      bounds: [0, 0, 10, 5],
    });
    for (const [x, y] of river.at) {
      expect(x).toBeGreaterThanOrEqual(0);
      expect(x).toBeLessThanOrEqual(10);
      expect(y).toBeLessThanOrEqual(5);
    }
    expect(river.at[0][0]).toBe(0);
  });
});
