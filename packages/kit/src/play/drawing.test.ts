import { fileURLToPath } from 'node:url';
import { createSandbox } from '@aprovan/rules-sandbox';
import { describe, expect, it } from 'vitest';
import { buildKit, compileGame } from '../compile';
import { isRefusal } from '../core';
import { sandboxRules } from '../runtime/rules';
import { play } from '../test';
import {
  blankDrawing,
  DRAWING,
  decodeDrawing,
  encodeDrawing,
  isBlankDrawing,
  isDrawing,
  readDrawing,
} from './drawing';

const square = (strokes: { thick?: boolean; points: number[] }[]) =>
  encodeDrawing({ width: 320, height: 320, strokes });

/** A zigzag of short steps, two characters each. */
const zigzag = (n: number) =>
  Array.from({ length: n }, (_, i) => [100 + (i % 2) * 20, 100 + (i % 3) * 10]).flat();

describe('drawings', () => {
  it('round-trips strokes compactly', () => {
    const shape = {
      width: 480,
      height: 320,
      strokes: [
        { thick: false, points: [0, 0, 30, 30, 0, 60, 480, 320, 479, 0] },
        { thick: true, points: [200, 100] },
      ],
    };
    const d = encodeDrawing(shape);
    expect(d).toMatch(/^[A-Za-z0-9_-]+$/);
    expect(decodeDrawing(d)).toEqual(shape);
    expect(encodeDrawing(decodeDrawing(d))).toBe(d);
    expect(square([{ points: zigzag(500) }])).toHaveLength(4 + 5 + 499 * 2);
  });

  it('rounds points, keeps them inside, and drops repeats', () => {
    const d = square([{ points: [-5, 10.4, 0, 10, 400, 20] }, { points: [] }]);
    expect(decodeDrawing(d).strokes).toEqual([{ thick: false, points: [0, 10, 320, 20] }]);
    expect(() => encodeDrawing({ width: 100, height: 100, strokes: [] })).toThrow();
  });

  it('makes blank paper of a given shape', () => {
    expect(isBlankDrawing(blankDrawing())).toBe(true);
    expect(isBlankDrawing(square([{ points: [1, 1] }]))).toBe(false);
    expect(decodeDrawing(blankDrawing(1.5))).toEqual({ width: 480, height: 320, strokes: [] });
    expect(decodeDrawing(blankDrawing(0.1))).toMatchObject({ width: 320, height: 800 });
    expect(blankDrawing(Number.NaN)).toBe(blankDrawing());
  });

  it('refuses malformed drawings', () => {
    const head = blankDrawing();
    const good = square([{ points: [100, 100, 110, 110, 300, 300] }]);
    expect(isDrawing(good)).toBe(true);
    const start = good.slice(0, 9);
    const bad: unknown[] = [
      null,
      7,
      {},
      '',
      'AAAA',
      `${head}!`,
      good.slice(0, 8),
      good.slice(0, 10),
      good.slice(0, 13),
      head + good.slice(9),
      `${start}ee`,
      `${start}f-`,
      `${start}9${start.slice(5)}`,
      `${square([{ points: [0, 0] }])}AA`,
      `${start}9____`,
    ];
    for (const b of bad) {
      expect(isDrawing(b), String(b)).toBe(false);
      let refused = false;
      try {
        readDrawing(b);
      } catch (e) {
        refused = isRefusal(e);
      }
      expect(refused).toBe(true);
    }
    expect(readDrawing(good)).toBe(good);
    expect(() => decodeDrawing('nope')).toThrow();
  });

  it('enforces limits', () => {
    const two = square([{ points: zigzag(100) }, { points: [5, 5] }]);
    expect(isDrawing(two, { size: two.length, strokes: 2 })).toBe(true);
    expect(isDrawing(two, { size: two.length - 1 })).toBe(false);
    expect(isDrawing(two, { strokes: 1 })).toBe(false);
    expect(() => readDrawing(two, { size: 150 })).toThrow(/too large/);
    const big = square([{ points: zigzag(3000) }]);
    expect(isDrawing(big)).toBe(false);
    expect(isDrawing(big, { size: DRAWING.most })).toBe(true);
    const huge = square([{ points: zigzag(7000) }]);
    expect(isDrawing(huge, { size: 1e9 })).toBe(false);
  });

  it('checks the largest drawing inside the rules sandbox', async () => {
    const kit = await buildKit(fileURLToPath(new URL('..', import.meta.url)));
    const big = square([{ points: zigzag(5900) }]);
    const src = `import { defineGame, readDrawing, decodeDrawing, encodeDrawing } from 'zolvery';
    export const game = defineGame({ name: 'D',
      setup: () => {
        const d = readDrawing('${big}', { size: 12000 });
        return { same: encodeDrawing(decodeDrawing(d)) === d };
      },
      moves: {},
    });
    export default () => null;`;
    const out = await compileGame({ 'game.tsx': src }, kit);
    const m = await play(sandboxRules(await createSandbox(), out.rules));
    expect(m.state).toEqual({ same: true });
  });
});
