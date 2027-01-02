import { describe, expect, it } from 'vitest';
import { play } from 'zolvery/test';
import { game } from './game';
import {
  creaseOf,
  FLOWER,
  flat,
  fold,
  foldName,
  folds,
  follow,
  readFold,
  readPaper,
  search,
  seen,
  solved,
  tally,
  turnAt,
  writeFold,
  writePaper,
} from './paper';
import { help } from './play';

const SMALL = '2 .ot./tf../..t.';
const paper = readPaper(SMALL);
const after = (...steps: string[]) => follow(paper, steps)[steps.length];

describe('hide the thorns', () => {
  it('reads and writes sheets and folds', () => {
    expect(writePaper(paper)).toBe(SMALL);
    expect(() => readPaper('2 .o./t..')).toThrow(/flower and a thorn/);
    expect(() => readPaper('2 ft./t.')).toThrow(/Write a sheet/);
    expect(readFold('x1')).toBeNull();
    expect(folds(paper)).toHaveLength(10);
    for (const t of folds(paper)) {
      expect(readFold(writeFold(t))).toEqual(t);
      expect(turnAt(paper, t.way, creaseOf(paper, t))).toEqual(t);
    }
    expect(foldName({ way: 0, size: 2 })).toBe('Fold the left 2 columns over');
  });

  it('turns the flap over onto the rest', () => {
    const s = after('r1', 'r1');
    expect([s.cols, s.rows]).toEqual([2, 3]);
    expect(s.stacks[0]).toEqual([2, 0, 1]);
    expect(after('u1').stacks[4]).toEqual([4, 8]);
  });

  it('lets a long flap hang past the far edge', () => {
    const s = after('r3');
    expect(s.cols).toBe(3);
    expect(s.stacks.slice(0, 3)).toEqual([[3, 2], [1], [0]]);
    expect(after('l3').stacks.slice(0, 3)).toEqual([[3], [2], [0, 1]]);
  });

  it('shows what lies under a window', () => {
    const v = seen(paper, after('d1').stacks[1]);
    expect(v).toMatchObject({ cell: 5, mark: FLOWER, through: true, buried: 0 });
    expect(seen(paper, after('r1').stacks[3]).buried).toBe(1);
    expect(tally(paper, after('l1'))).toEqual({ flowers: 1, showing: 1, thorns: 3, hidden: 2 });
  });

  it('finds the shortest answers', () => {
    const { found, cut } = search(paper, { most: 20 });
    expect(cut).toBe(false);
    expect(found).toContainEqual(['d1', 'l1']);
    for (const way of found) expect(solved(paper, after(...way))).toBe(true);
    expect(search(paper, { limit: 3 }).cut).toBe(true);
    expect(solved(paper, fold(flat(paper), { way: 1, size: 1 }))).toBe(false);
  });

  it('plays, undoes, and solves', async () => {
    const m = await play(game, { content: `${SMALL}=d1l1` });
    expect(await m.view(0)).not.toHaveProperty('solution');
    expect(await m.refused(['step', [[0, ['zz']]]])).toMatch(/Choose a fold/);
    expect(await m.refused(['step', [[0, ['r4']]]])).toMatch(/no crease/);
    await m.move(['step', [[0, ['r1']]]]);
    expect(await m.refused(['step', [[1, ['d1']]]])).toMatch(/flower is covered/);
    await m.move(['step', [[0, ['r3', 'd1']]]]);
    expect(await m.refused(['step', [[2, ['r1']]]])).toMatch(/No folds left/);
    await m.move(['step', [[0, []]]]);
    expect(m.state.steps).toEqual([]);
    await m.move(['step', [[0, ['d1', 'l1']]]]);
    expect(m.result?.winners).toEqual([0]);
    await expect(play(game, { content: `${SMALL}=d1` })).rejects.toThrow(/solve/);
  });

  it('hints from wherever the player stands', async () => {
    const solution = ['d1', 'l1'];
    expect(help({ ...paper, steps: ['r1'], solution })).toEqual(['d1']);
    expect(help({ ...paper, steps: ['r3'], solution })).toEqual(['r3', 'r2']);
    const m = await play(game, { daily: true });
    await m.move(['hint']);
    expect(m.state.steps).toHaveLength(1);
    await m.autoplay();
    expect(m.result?.label).toBe('Solved with 1 hint');
  });
});
