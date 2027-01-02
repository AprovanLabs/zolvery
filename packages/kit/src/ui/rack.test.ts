import { describe, expect, it } from 'vitest';
import { rack, rackFor, rackRows } from './layout';

describe('rack layout', () => {
  it('keeps a hand in one row on a wide screen and two on a phone', () => {
    expect(rackFor(14, 870, 58, 4).rows).toBe(1);
    expect(rackFor(14, 340, 58, 4).rows).toBe(2);
    expect(rackFor(4, 340, 58, 4)).toEqual({ w: 58, rows: 1 });
    expect(rackFor(8, 370, 64, 0, 56)).toEqual({ w: 64, rows: 2 });
  });

  it('never overlaps tiles or leaves the rack', () => {
    for (const width of [320, 340, 400, 536, 870])
      for (const n of [1, 2, 8, 13, 14, 20]) {
        const breaks = Array.from({ length: n }, (_, i) => i > 0 && i % 3 === 0);
        const { w, rows } = rackFor(n, width, 58, 4);
        const f = rack(width, w, rackRows(n, width, w, rows, breaks), breaks);
        expect(f.at).toHaveLength(n);
        f.at.forEach((p, i) => {
          expect(p.x).toBeGreaterThanOrEqual(0);
          expect(p.x + f.w).toBeLessThanOrEqual(width + 1);
          const q = f.at[i + 1];
          if (q && q.row === p.row) expect(q.x - p.x).toBeGreaterThanOrEqual(f.w);
        });
      }
  });

  it('breaks rows between groups', () => {
    const breaks = Array.from({ length: 14 }, (_, i) => i === 6);
    const rowOf = rackRows(14, 400, 44, 2, breaks);
    expect(rowOf.filter((r) => r === 0)).toHaveLength(6);
  });
});
