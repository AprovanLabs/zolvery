import { describe, expect, it } from 'vitest';
import { edgeGrid } from './edges';
import { ORTHO } from './grid';

describe('edgeGrid', () => {
  const g = edgeGrid(2, 3);

  it('numbers every edge once', () => {
    expect(g.edgeCount).toBe(17);
    expect(g.edges.filter(g.rim)).toHaveLength(10);
    expect(g.edges.filter(g.flat)).toHaveLength(9);
    expect(new Set(g.edges.map(g.edgeName)).size).toBe(17);
    expect(g.isEdge(16)).toBe(true);
    expect(g.isEdge(17)).toBe(false);
    expect(g.isEdge('1')).toBe(false);
    for (const i of g.cells)
      for (const e of g.sides(i)) {
        expect(g.beside(e)).toContain(i);
        const j = g.across(e, i);
        if (j >= 0) expect(g.between(i, j)).toBe(e);
      }
  });

  it('relates cells and edges', () => {
    expect(g.side(0, ORTHO[0])).toBe(0);
    expect(g.side(0, ORTHO[1])).toBe(g.side(1, ORTHO[3]));
    expect(g.side(0, ORTHO[2])).toBe(g.side(3, ORTHO[0]));
    expect(g.between(0, 4)).toBe(-1);
    expect(g.across(0, 0)).toBe(-1);
    expect(g.edgeAt(4)).toEqual([1, 1]);
    expect(g.edgeAt(g.side(4, ORTHO[1]))).toEqual([1, 2]);
    expect(g.edgeName(0)).toBe('a2 top');
    expect(g.edgeName(g.side(5, ORTHO[2]))).toBe('c1 bottom');
    expect(g.edgeName(g.side(5, ORTHO[1]))).toBe('c1 right');
  });

  it('reads drawn edges', () => {
    const v = g.fillEdges(0);
    for (const e of g.sides(0).slice(0, 3)) v[e] = 1;
    const last = g.sides(0)[3];
    expect(g.drawn(v, 0)).toBe(3);
    expect(g.closes(v, last)).toEqual([0]);
    expect(g.closes(v, g.sides(0)[0])).toEqual([]);
    expect(g.open(v, 1)).toEqual([2, 4]);
    expect(g.groups(v).map((x) => x.length)).toEqual([1, 5]);
    expect(g.groups(v, (i) => i !== 1 && i !== 4).map((x) => x.length)).toEqual([1, 2, 1]);
  });
});
