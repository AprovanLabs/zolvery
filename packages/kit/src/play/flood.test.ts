import { describe, expect, it } from 'vitest';
import { flood, routes } from './flood';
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

describe('routes with costs', () => {
  const g = grid(3);

  it('goes around costly cells', () => {
    // 0 1 2
    // 3 4 5
    // 6 7 8
    const r = routes(g, 3, { cost: (i) => (i === 4 ? 5 : 1) });
    expect(r.steps[5]).toBe(4);
    expect(r.steps[4]).toBe(5);
    expect(r.path(5)).toHaveLength(5);
    expect(r.path(5)).not.toContain(4);
    expect(r.reached[r.reached.length - 1]).toBe(4);
    expect(r.toward(3)).toBe(-1);
    expect(r.steps[r.away(3)]).toBe(1);
  });

  it('honors limits, closed steps, and preferences', () => {
    const cost = (i: number) => (i === 8 ? Infinity : 2);
    const r = routes(g, 0, { cost, most: 7 });
    expect(r.steps[8]).toBe(-1);
    expect(r.path(8)).toHaveLength(5);
    expect(routes(g, 0, { cost, most: 4 }).steps[5]).toBe(-1);
    expect(routes(g, 0, { cost, prefer: (_, j) => -j }).toward(4)).toBe(3);
    expect(routes(g, 0, { cost, prefer: (_, j) => j }).toward(4)).toBe(1);
    const soft = routes(g, [0, 8], { cost: () => 0.1, open: (i) => i !== 2 });
    expect(soft.steps[2]).toBe(-1);
    expect(soft.path(4)).toHaveLength(3);
  });

  it('stops on cells that halt', () => {
    const r = routes(g, 0, { cost: () => 1, halt: (i) => i === 1 || i === 3 });
    expect(r.steps[1]).toBe(1);
    expect(r.steps[4]).toBe(-1);
    expect(r.away(1)).toBe(-1);
    expect(r.path(4)).toBeNull();
  });
});
