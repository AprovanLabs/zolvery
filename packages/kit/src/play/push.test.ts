import { describe, expect, it } from 'vitest';
import { defineGame } from '../core';
import { defineMini } from '../mini/define';
import { miniPush } from '../mini/push';
import type { MiniContext } from '../mini/types';
import { chance } from '../runtime/chance';
import { play } from '../test';
import { flood } from './flood';
import { grid } from './grid';
import { pushBoard, pushFloor, readSteps, writeSteps } from './push';

const board = pushBoard();
const TEXT = '#.../.@b./..#o';

describe('pushBoard', () => {
  it('reads and writes boards', () => {
    const r = board.room(TEXT);
    expect([r.rows, r.cols, r.start.at, r.start.blocks]).toEqual([3, 4, 5, [6]]);
    expect(board.write(r.cols, r.floor, r.start)).toBe(TEXT);
    const stacked = board.room('+B./...');
    expect(stacked.floor).toBe('oo....');
    expect(board.write(3, stacked.floor, stacked.start)).toBe('+B./...');
    expect(() => board.room('.../...')).toThrow(/@/);
    expect(() => board.room('@x./..o')).toThrow(/Unknown/);
    expect(() => board.room('@b/..o')).toThrow(/equal/);
    expect(board.same('@b/..o=rr')).toBe(board.same('o../b@'));
  });
  it('walks, pushes, and solves', () => {
    const r = board.room(TEXT);
    expect(board.step(r, r.start, 1)).toMatchObject({ at: 6, blocks: [7] });
    expect(board.reach(r, r.start)).toHaveLength(9);
    expect(board.walkTo(r, r.start, 7)).toHaveLength(4);
    expect(board.walkTo(r, r.start, 6)).toBeNull();
    expect(writeSteps(board.solve(r)!)).toBe('rurd');
    expect(readSteps('urdl')).toEqual([0, 1, 2, 3]);
  });
  it('takes rules of its own', () => {
    const merge = pushBoard<number>({
      blocks: '12',
      floors: '',
      solid: 's',
      extra: (t) => Number(t),
      push(r, p, i, d) {
        const to = r.next(p.blocks[i], d);
        const j = p.blocks.indexOf(to);
        if (to < 0 || j < 0) return undefined;
        const blocks = p.blocks.slice();
        const kinds = p.kinds.slice();
        blocks[i] = -1;
        kinds[j] = '2';
        return { at: p.blocks[i], blocks, kinds };
      },
      won: (r, p) => p.kinds.filter((k) => k === '2').length === r.extra,
    });
    const r = merge.room('@11s/.... 1');
    expect(merge.solve(r)).toEqual([1]);
    expect(r.solid(3)).toBe(true);
  });
  it('plays as a step puzzle', async () => {
    const game = defineGame(board.game({ name: 'Push', description: 'Push.', bank: TEXT }));
    const m = await play(game, { daily: false });
    expect(await m.refused(['step', [[0, [9]]]])).toMatch(/Move/);
    await m.move(['step', [[0, [3]]]]);
    await m.move(['hint']);
    await m.autoplay();
    expect(m.result).not.toBeNull();
  });
  it('hints from wherever the walker stands', () => {
    const rules = board.rules(TEXT);
    const p = rules.read(TEXT);
    const r = board.room(p);
    const solution = rules.solve(p)!;
    for (const c of board.reach(r, r.start)) {
      let steps = board.walkTo(r, r.start, c) ?? [];
      const kept = steps.length;
      for (let i = 0; i < 3 && !rules.done({ ...p, steps } as any); i++) {
        steps = rules.help({ ...p, steps, solution } as any);
        expect(steps.slice(0, kept)).toEqual(board.walkTo(r, r.start, c) ?? []);
        expect(board.replay(p, steps)).toHaveLength(steps.length + 1);
      }
      expect(rules.done({ ...p, steps } as any)).toBe(true);
    }
  });
  it('offers steps, pushes, and walks in mini mode', async () => {
    const game = defineGame(board.game({ name: 'Push', description: 'Push.', bank: TEXT }));
    const m = await play(game, { daily: false });
    const ctx = { myTurn: true, watching: false, result: null } as MiniContext;
    const v = miniPush(board)({ board: TEXT, steps: [], hints: 0 } as any, ctx);
    const moves = v.moves as any[];
    expect(moves.map((x) => x.a11y.label)).toContain('Push block right');
    expect(new Set(moves.map((x) => x.to)).size).toBe(moves.length);
    expect(v.puzzle).toMatchObject({ steps: 0, reset: true });
    await m.mini(defineMini({ view: miniPush(board) }));
    await m.move(moves.find((x) => x.to === 7).move);
    expect(
      miniPush(board)({ board: TEXT, steps: [], hints: 0 } as any, { ...ctx, myTurn: false }).moves,
    ).toEqual([]);
  });
  it('scatters walls that leave the floor joined', () => {
    const f = pushFloor(chance('cd'.repeat(32)), 6, 7, { walls: [6, 9] })!;
    const g = grid(6, 7);
    const open = [...f].filter((c) => c === '.').length;
    expect(flood(g, f.indexOf('.'), (c) => f[c] === '.').length + 1).toBe(open);
  });
});
