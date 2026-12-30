import { describe, expect, it } from 'vitest';
import { grid, ORTHO } from './grid';
import { HEX_DIRS, hexGrid } from './hex';
import { jumps } from './jumps';

describe('hexGrid', () => {
  it('builds hexagons, stars, blocks, and any list of cells', () => {
    expect(hexGrid(0).size).toBe(1);
    expect(hexGrid(3).size).toBe(37);
    expect(hexGrid(4, 'star').size).toBe(121);
    expect(hexGrid(5, 7).size).toBe(35);
    const odd = hexGrid([
      [1, 0],
      [0, 0],
      [1, 0],
    ]);
    expect(odd.size).toBe(2);
    expect(odd.at(0, 0)).toBe(0);
    expect(hexGrid([]).size).toBe(0);
  });

  it('walks between neighbors', () => {
    const h = hexGrid(3);
    const mid = h.at(0, 0);
    expect(h.neighbors(mid)).toHaveLength(6);
    expect(h.neighbors(h.at(-3, 0))).toHaveLength(3);
    expect(h.within(mid, 2)).toHaveLength(18);
    expect(h.ray(mid, HEX_DIRS[0])).toHaveLength(3);
    for (const d of HEX_DIRS) {
      const far = h.step(mid, d, 3);
      expect(h.distance(mid, far)).toBe(3);
      expect(h.line(mid, far)).toHaveLength(4);
      expect(h.step(mid, d, 4)).toBe(-1);
    }
    expect(h.line(mid, h.at(1, 1))).toBeNull();
    expect(h.isCell(36)).toBe(true);
    expect(h.isCell(37)).toBe(false);
    expect(h.at(0.5, 0)).toBe(-1);
  });

  it('draws no line across a gap', () => {
    const h = hexGrid([
      [0, 0],
      [0, 1],
      [0, 3],
    ]);
    expect(h.line(0, 1)).toEqual([0, 1]);
    expect(h.distance(0, 2)).toBe(3);
    expect(h.line(0, 2)).toBeNull();
  });

  it('finds runs', () => {
    const h = hexGrid(3);
    const b = h.fill(0);
    const run = h.line(h.at(-1, 0), h.at(1, 0))!;
    for (const i of run) b[i] = 1;
    expect(h.run(b, h.at(0, 0))).toEqual(run);
    expect(h.findLine(b, 3)).toEqual(run);
    expect(h.findLine(b, 4)).toBeNull();
  });

  it('names every cell once', () => {
    for (const h of [hexGrid(4, 'star'), hexGrid(11, 11), hexGrid(5)]) {
      const names = h.cells.map((i) => h.name(i));
      expect(new Set(names).size).toBe(h.size);
      for (const i of h.cells) expect(h.parse(h.name(i))).toBe(i);
      expect(h.parse('nope')).toBe(-1);
    }
  });
});

describe('jumps', () => {
  const g = grid(1, 9);
  const row = (s: string) => [...s].map((c) => (c === '.' ? 0 : 1));

  it('steps once or chains jumps', () => {
    const j = jumps(g);
    expect(j.moves(row('x........'), 0)).toEqual([{ from: 0, to: 1, path: [0, 1] }]);
    const b = row('xx.x.x...');
    expect(j.reach(b, 0)).toEqual([2, 4, 6]);
    expect(j.path(b, 0, 6)).toEqual([0, 2, 4, 6]);
    expect(j.path(b, 0, 7)).toBeNull();
    expect(j.path(b, 0, 0)).toBeNull();
    expect(j.path(b, 0, 99)).toBeNull();
    expect(j.reach(row('xxx......'), 0)).toEqual([]);
  });

  it('passes through cells it may not stop on', () => {
    const j = jumps(g, { steps: false, stop: (i) => i !== 2 });
    expect(j.moves(row('xx.x.....'), 0)).toEqual([{ from: 0, to: 4, path: [0, 2, 4] }]);
    expect(j.path(row('xx.x.....'), 0, 2)).toBeNull();
    expect(j.reach(row('x........'), 0)).toEqual([]);
  });

  it('mirrors long jumps', () => {
    const j = jumps(g, { long: true, steps: false });
    expect(j.reach(row('x..x.....'), 0)).toEqual([6]);
    expect(j.reach(row('x..x.x...'), 0)).toEqual([]);
    expect(j.reach(row('..x.....x'), 8)).toEqual([]);
    expect(j.reach(row('...x..x..'), 6)).toEqual([0]);
  });

  it('works on grids and hex boards', () => {
    const sq = grid(5);
    const b = sq.fill(0);
    b[sq.at(2, 2)] = 1;
    b[sq.at(1, 1)] = 1;
    expect(jumps(sq).path(b, sq.at(2, 2), sq.at(0, 0))).toEqual([12, 0]);
    expect(jumps(sq, { dirs: ORTHO }).reach(b, 12)).toHaveLength(4);
    const h = hexGrid(2);
    const c = h.fill<string | null>(null);
    c[h.at(0, 0)] = 'a';
    expect(jumps(h).reach(c, h.at(0, 0))).toHaveLength(6);
  });
});
