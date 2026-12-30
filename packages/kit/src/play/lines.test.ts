import { describe, expect, it } from 'vitest';
import { ORTHO } from './grid';
import { jumps } from './jumps';
import { lineBoard } from './lines';

describe('lineBoard', () => {
  it('joins points in each pattern', () => {
    expect(lineBoard(3, 3, 'straight').links).toHaveLength(12);
    expect(lineBoard(3, 3, 'all').links).toHaveLength(20);
    const b = lineBoard(5);
    expect(b.links).toHaveLength(56);
    expect(b.points).toHaveLength(25);
    expect(b.neighbors(12)).toHaveLength(8);
    expect(b.neighbors(12, ORTHO)).toHaveLength(4);
    expect(b.neighbors(7)).toHaveLength(4);
    expect(b.neighbors(0)).toHaveLength(3);
  });

  it('follows lines only', () => {
    const b = lineBoard(5);
    expect(b.step(0, [1, 1], 2)).toBe(12);
    expect(b.step(12, [1, 1], -1)).toBe(6);
    expect(b.step(1, [1, 1])).toBe(-1);
    expect(b.ray(0, [1, 1])).toEqual([6, 12, 18, 24]);
    expect(b.line(0, 12)).toEqual([0, 6, 12]);
    expect(b.line(1, 7)).toBeNull();
    const v = b.fill((i) => ([1, 7, 13].includes(i) ? 1 : 0));
    expect(b.findLine(v, 3)).toBeNull();
    expect(b.run(v, 7)).toEqual([7]);
    const w = b.fill((i) => ([0, 6, 12].includes(i) ? 1 : 0));
    expect(b.findLine(w, 3)).toEqual([0, 6, 12]);
    expect(b.run(w, 6)).toHaveLength(3);
    expect(
      jumps(b).reach(
        b.fill((i) => (i === 0 || i === 6 ? 1 : 0)),
        0,
      ),
    ).toContain(12);
  });

  it('takes any list of lines', () => {
    const b = lineBoard(5, 5, [
      [0, 2],
      [2, 4],
      [2, 12],
      [4, 2],
      [0, 99],
    ]);
    expect(b.points).toEqual([0, 2, 4, 12]);
    expect(b.links).toHaveLength(3);
    expect(b.isPoint(2)).toBe(true);
    expect(b.isPoint(1)).toBe(false);
    expect(b.isPoint('2')).toBe(false);
    expect(b.ray(0, [0, 1])).toEqual([2, 4]);
    expect(b.line(0, 4)).toEqual([0, 2, 4]);
  });
});
