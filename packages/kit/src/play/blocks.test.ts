import { describe, expect, it } from 'vitest';
import {
  blockKey,
  blockLayout,
  blockShape,
  blockSize,
  blockTurns,
  flipBlock,
  type GridBlock,
  joinBlockMoves,
  turnBlock,
} from './blocks';
import { grid } from './grid';

const g = grid(6, 5);

describe('block shapes', () => {
  it('reads bars, drawings, and cells', () => {
    expect(blockShape(1, 2)).toEqual([
      [0, 0],
      [0, 1],
    ]);
    expect(blockShape('.#/##')).toEqual(blockShape(['.#', '##']));
    expect(
      blockShape([
        [3, 4],
        [4, 4],
      ]),
    ).toEqual(blockShape(2, 1));
    expect(blockSize(blockShape(3, 2))).toEqual([3, 2]);
    expect(() => blockShape('..')).toThrow();
    expect(() => blockShape([])).toThrow();
  });

  it('turns clockwise and keeps cells in order', () => {
    const l = blockShape('#./#./##');
    expect(blockKey(turnBlock(l))).toBe(blockKey(blockShape('###/#..')));
    expect(turnBlock(l)[0]).toEqual([0, 2]);
    expect(turnBlock(l, -1)).toEqual(turnBlock(l, 3));
    expect(turnBlock(l, 4)).toEqual(l);
    expect(blockKey(flipBlock(l))).toBe(blockKey(blockShape('.#/.#/##')));
  });

  it('lists each different way once', () => {
    expect(blockTurns(blockShape(2, 2))).toHaveLength(1);
    expect(blockTurns(blockShape(1, 2))).toHaveLength(2);
    expect(blockTurns(blockShape(1, 2), { ordered: true })).toHaveLength(4);
    expect(blockTurns(blockShape('#./#./##'), { flip: true })).toHaveLength(8);
  });
});

describe('sliding blocks', () => {
  const layout = blockLayout(g, {
    slide: 'along',
    gates: [{ cell: 2, dir: [-1, 0], only: [0] }],
  });
  const blocks: GridBlock[] = [
    { shape: blockShape(2, 1), at: g.at(4, 2) },
    { shape: blockShape(1, 3), at: g.at(2, 0) },
  ];

  it('slides each block the way it is longer', () => {
    expect(layout.slideOf(blocks[0])).toBe('down');
    expect(layout.slideOf(blocks[1])).toBe('across');
    expect(layout.moves(blocks, 0)).toEqual([[0, g.at(3, 2)]]);
    expect(layout.moves(blocks, 1)).toEqual([
      [1, g.at(2, 1)],
      [1, g.at(2, 2)],
    ]);
    expect(layout.taken(blocks)[g.at(2, 2)]).toBe(1);
    expect(layout.reach(blocks, 1, [0, -1])).toBe(0);
    expect(layout.path(blocks, 1, g.at(2, 2))).toEqual([10, 11, 12]);
  });

  it('refuses moves that are not open', () => {
    for (const m of [null, [0], [2, 3], [0, 0], [1, g.at(2, 3)], [1, -1], ['1', 11], [1, 11.5]])
      expect(layout.legal(blocks, m)).toBe(false);
    expect(layout.legal(blocks, [1, 11])).toBe(true);
  });

  it('carries a block out through its gate', () => {
    expect(layout.exit(blocks, 0, [-1, 0])).toBeNull();
    const clear = [blocks[0], { shape: blockShape(1, 2), at: 0 }];
    expect(layout.exit(clear, 0, [-1, 0])).toBe(layout.gates[0]);
    expect(layout.moves(clear, 0).map((m) => m[1])).toEqual([17, 12, 7, -1]);
    expect(layout.wayOut(clear, 0)?.path).toEqual([22, 17, 12, 7, 2]);
    expect(layout.legal(clear, [1, -1])).toBe(false);
    const gone = layout.apply(clear, [0, -1]);
    expect(gone[0].at).toBe(-1);
    expect(layout.moves(gone, 0)).toEqual([]);
  });

  it('lets through only what fits a gate', () => {
    const wide = blockLayout(g, { gates: [{ cell: g.at(5, 1), dir: [1, 0], width: 2 }] });
    const box = (c: number) => [{ shape: blockShape(2, 2), at: g.at(1, c) }];
    expect(wide.legal(box(1), [0, -1])).toBe(true);
    expect(wide.legal(box(0), [0, -1])).toBe(false);
  });

  it('stops at walls and after the most cells', () => {
    const one = [{ shape: blockShape(1, 1), at: 0 }];
    expect(blockLayout(g, { walls: [3, 5] }).moves(one)).toEqual([
      [0, 1],
      [0, 2],
    ]);
    expect(blockLayout(g, { most: 1 }).moves(one)).toHaveLength(2);
    expect(blockLayout(g, { slide: 'none' }).moves(one)).toEqual([]);
  });

  it('bends around corners', () => {
    const h = grid(3);
    const round = blockLayout(h, { slide: 'around', walls: [1, 4] });
    const one = [{ shape: blockShape(1, 1), at: 0 }];
    expect(round.path(one, 0, 2)).toEqual([0, 3, 6, 7, 8, 5, 2]);
    const out = blockLayout(h, {
      slide: 'around',
      walls: [1, 4],
      gates: [{ cell: 2, dir: [-1, 0] }],
    });
    expect(out.legal(one, [0, 2])).toBe(false);
    expect(out.legal(one, [0, -1])).toBe(true);
    expect(out.wayOut(one, 0)?.path).toEqual([0, 3, 6, 7, 8, 5, 2]);
  });

  it('joins nudges of one block', () => {
    let moves = joinBlockMoves(layout, blocks, [], [1, 11]);
    moves = joinBlockMoves(layout, blocks, moves, [1, 12]);
    expect(moves).toEqual([[1, 12]]);
    expect(joinBlockMoves(layout, blocks, moves, [1, 10])).toEqual([]);
    expect(joinBlockMoves(layout, blocks, moves, [0, 17])).toHaveLength(2);
  });
});

describe('fitting blocks', () => {
  const h = grid(3);
  const layout = blockLayout(h, { slide: 'lift', liftOff: true });
  const bar = blockShape(1, 3);
  const blocks: GridBlock[] = [
    { shape: bar, at: -1 },
    { shape: blockShape(1, 1), at: 4 },
  ];

  it('finds where a block fits', () => {
    expect(layout.spots(blocks, 0)).toEqual([0, 6]);
    expect(layout.spots(blocks, 0, turnBlock(bar))).toEqual([0, 2]);
    expect(layout.fits(blocks, 0, 1)).toBe(false);
    expect(layout.over(blocks, 0, 8)).toBe(6);
    expect(layout.over(blocks, 0, 5)).toBe(-1);
    expect(layout.cells(bar, 1)).toBeNull();
  });

  it('lifts blocks on and off', () => {
    const on = layout.apply(blocks, [0, 6]);
    expect(layout.moves(on, 0)).toEqual([
      [0, 0],
      [0, -1],
    ]);
    expect(blockLayout(h, { slide: 'lift' }).legal(on, [0, -1])).toBe(false);
  });

  it('turns a block where it lies', () => {
    const on = layout.apply(blocks, [0, 6]);
    expect(layout.turned(on, 0, turnBlock(bar))).toBe(0);
    expect(layout.turned(blocks, 0, bar)).toBe(-1);
  });

  it('keeps further rules', () => {
    const top = blockLayout(h, { slide: 'lift', allows: (_, cells) => cells.every((c) => c < 3) });
    expect(top.spots(blocks, 0)).toEqual([0]);
  });
});
