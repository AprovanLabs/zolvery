import { describe, expect, it } from 'vitest';
import { edgeNet } from './edges';
import { flood } from './flood';

describe('edge networks', () => {
  // A square 0-1-2-3 with a diagonal, and a lone point.
  const net = edgeNet(
    [
      [0, 0],
      [1, 0],
      [1, 1],
      [0, 1],
      [3, 3],
    ],
    [
      [0, 1],
      [1, 2],
      [2, 3],
      [3, 0],
      [0, 2],
    ],
  );

  it('relates points and edges', () => {
    expect(net.size).toBe(5);
    expect(net.edgeCount).toBe(5);
    expect(net.beside(1)).toEqual([1, 2]);
    expect(net.across(1, 2)).toBe(1);
    expect(net.between(2, 0)).toBe(4);
    expect(net.between(1, 3)).toBe(-1);
    expect(net.around(0)).toEqual([0, 3, 4]);
    expect(net.neighbors(0)).toEqual([1, 3, 2]);
    expect(net.isEdge(5)).toBe(false);
    expect(net.isCell(4)).toBe(true);
    expect(net.fillEdges(0)).toEqual([0, 0, 0, 0, 0]);
    expect(flood(net, 0, () => true)).toHaveLength(3);
  });

  it('finds the cheapest way', () => {
    expect(net.path(0, 2)).toEqual({ cost: 1, edges: [4] });
    expect(net.path(0, 0)).toEqual({ cost: 0, edges: [] });
    expect(net.path(0, 4)).toBeNull();
    expect(net.path(2, 0, [1, 1, 5, 5, 9])).toEqual({ cost: 2, edges: [1, 0] });
    expect(net.path(0, 2, (e) => (e === 4 || e === 1 ? Infinity : 1))).toEqual({
      cost: 2,
      edges: [3, 2],
    });
    expect(net.distances(0)).toEqual([0, 1, 1, 1, Infinity]);
  });

  it('groups joined points', () => {
    expect(net.groups((e) => e === 0 || e === 2)).toEqual([[0, 1], [2, 3], [4]]);
  });
});
