import { describe, expect, it } from 'vitest';
import { HEX_DIRS, hexGrid } from '../play/hex';
import { hexLayout, hexNear, hexToward } from './hex';

const h = hexGrid(3);
const mid = h.at(0, 0);
const all = () => true;

describe('hex layout', () => {
  it('keeps neighbors one unit apart however it turns', () => {
    for (let t = -1; t < 6; t++) {
      const l = hexLayout(h, t, 0.7);
      for (const i of h.neighbors(mid))
        expect(Math.hypot(l.x[i] - l.x[mid], l.y[i] - l.y[mid])).toBeCloseTo(1);
      expect(Math.min(...l.x)).toBeCloseTo(0.7);
      expect(l.width - Math.max(...l.x)).toBeCloseTo(0.7);
      expect(l.faces).toHaveLength(54);
    }
  });

  it('turns clockwise', () => {
    const right = h.step(mid, HEX_DIRS[0]);
    const l = hexLayout(h, 1, 0.7);
    expect(l.x[right]).toBeGreaterThan(l.x[mid]);
    expect(l.y[right]).toBeGreaterThan(l.y[mid]);
    const back = hexLayout(h, 3, 0.7);
    expect(back.order[0]).toBe(h.size - 1);
  });

  it('follows the arrow keys', () => {
    const l = hexLayout(h, 0, 0.7);
    expect(hexToward(l, mid, [0, 1], all)).toBe(h.at(0, 1));
    expect(hexToward(l, mid, [0, -1], all)).toBe(h.at(0, -1));
    expect(h.row(hexToward(l, mid, [1, 0], all))).toBe(1);
    expect(h.row(hexToward(l, mid, [-1, 0], all))).toBe(-1);
    expect(hexToward(l, h.at(0, 3), [0, 1], all)).toBe(-1);
    expect(hexToward(l, mid, [0, 1], (i) => h.row(i) === 0 && i !== h.at(0, 1))).toBe(h.at(0, 2));
  });

  it('finds the cell nearest a press', () => {
    const l = hexLayout(h, 0, 0.7);
    expect(hexNear(l, l.x[mid] + 0.3, l.y[mid], 0.6, all)).toBe(mid);
    expect(hexNear(l, l.x[mid] + 0.3, l.y[mid], 0.9, (i) => i !== mid)).toBe(h.at(0, 1));
    expect(hexNear(l, -5, -5, 1, all)).toBe(-1);
  });
});
