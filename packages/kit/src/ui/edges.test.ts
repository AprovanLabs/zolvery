import { describe, expect, it } from 'vitest';
import { edgeGrid, edgeNet } from '../play/edges';
import { ORTHO } from '../play/grid';
import { edgeNear, edgePlan, edgeToward } from './edges';

describe('edge boards', () => {
  const g = edgeGrid(3);
  const plan = edgePlan(g);
  const all = () => true;
  const [top, , bottom, left] = g.sides(4);

  it('picks the nearest edge', () => {
    for (const e of g.edges) expect(edgeNear(g, plan.x[e], plan.y[e], all, all)).toBe(e);
    expect(edgeNear(g, plan.x[top] + 0.1, plan.y[top] + 0.3, all, all)).toBe(top);
    expect(edgeNear(g, -2, -2, all, all)).toBe(-1);
  });

  it('leans a little toward open edges', () => {
    const open = (e: number) => e !== top;
    expect(edgeNear(g, plan.x[top] - 0.3, plan.y[top] + 0.28, all, open)).toBe(left);
    expect(edgeNear(g, plan.x[top], plan.y[top], all, open)).toBe(top);
  });

  it('moves between edges with arrow keys', () => {
    expect(edgeToward(g, top, [0, 1], all)).toBe(g.sides(5)[0]);
    expect(edgeToward(g, left, [1, 0], all)).toBe(g.sides(7)[3]);
    expect(edgeToward(g, top, [1, 0], all)).toBe(left);
    expect(edgeToward(g, left, [0, 1], all)).toBe(top);
    expect(edgeToward(g, 0, [-1, 0], all)).toBe(-1);
    const seen = new Set([0]);
    for (const e of seen)
      for (const d of ORTHO) {
        const j = edgeToward(g, e, d, all);
        if (j >= 0) seen.add(j);
      }
    expect(seen.size).toBe(g.edgeCount);
    expect(edgeToward(g, top, [1, 0], g.flat)).toBe(bottom);
  });
});

describe('network boards', () => {
  const net = edgeNet(
    [
      [0, 0],
      [1, 0],
      [2, 0],
      [0.5, 0.9],
      [1.5, 0.9],
    ],
    [
      [0, 1],
      [1, 2],
      [0, 3],
      [1, 3],
      [1, 4],
      [2, 4],
      [3, 4],
    ],
  );
  const plan = edgePlan(net);
  const all = () => true;

  it('picks the nearest edge along its length', () => {
    for (const e of net.edges) expect(edgeNear(net, plan.x[e], plan.y[e], all, all)).toBe(e);
    const { ux, uy } = plan.net!;
    expect(edgeNear(net, plan.x[2] + ux[2] * 0.25, plan.y[2] + uy[2] * 0.25, all, all)).toBe(2);
    expect(edgeNear(net, -3, -3, all, all)).toBe(-1);
  });

  it('reaches every edge with arrow keys', () => {
    expect(edgeToward(net, 0, [0, 1], all)).toBeGreaterThanOrEqual(0);
    const seen = new Set([0]);
    const todo = [0];
    while (todo.length) {
      const e = todo.pop()!;
      for (const d of ORTHO) {
        const j = edgeToward(net, e, d, all);
        if (j >= 0 && !seen.has(j)) {
          seen.add(j);
          todo.push(j);
        }
      }
    }
    expect(seen.size).toBe(net.edgeCount);
  });
});
