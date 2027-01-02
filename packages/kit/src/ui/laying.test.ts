import { describe, expect, it } from 'vitest';
import { crossword } from '../play/crossword';
import { carryOver, emptyLaying, type Laying, laidTiles, layer } from './laying';

const cw = crossword(6);
const at = (r: number, c: number) => cw.grid.at(r, c);
const board = cw.lay(cw.blank, cw.span(at(2, 1), 'cat', 'across')!);
const line = layer(cw, true);
const start = emptyLaying(board, 'rdogs');

describe('laying crossword tiles', () => {
  it('aims across a word and lays tiles in a line', () => {
    let s = line.press(start, at(1, 2))!;
    expect(s.way).toBe('down');
    s = line.pick(s, 0);
    // The next tile skips the letter already there.
    expect(line.next(s)).toBe(at(3, 2));
    s = line.pick(s, 1);
    expect(laidTiles(s)).toEqual([
      [at(1, 2), 'r'],
      [at(3, 2), 'd'],
    ]);
    expect(line.turns(s)).toBe(false);
    expect(line.press(s, at(5, 5))).toBeNull();
    s = line.back(s);
    expect(line.next(s)).toBe(at(3, 2));
    s = line.press(s, at(1, 2))!;
    expect(s.laid).toEqual([]);
  });

  it('turns the way', () => {
    let s = line.press(start, at(4, 0))!;
    expect(s.way).toBe('across');
    s = line.press(s, at(4, 0))!;
    expect(s.way).toBe('down');
    s = line.pick(s, 0);
    s = line.turn(s);
    expect(line.next(s)).toBe(at(4, 1));
  });

  it('holds a tile picked before its square', () => {
    let s = line.pick(start, 2);
    expect(s.held).toBe(2);
    expect(line.pick(s, 2).held).toBe(-1);
    s = line.press(s, at(3, 1))!;
    expect(laidTiles(s)).toEqual([[at(3, 1), 'o']]);
    expect(s.held).toBe(-1);
  });

  it('types whole words through letters already there', () => {
    let s: Laying = line.press(start, at(2, 2))!;
    expect(s.way).toBe('down');
    for (const l of 'ads') s = line.type(s, l)!;
    expect(laidTiles(s)).toEqual([
      [at(3, 2), 'd'],
      [at(4, 2), 's'],
    ]);
    expect(line.type(s, 'z')).toBeNull();
  });

  it('moves a laid tile', () => {
    let s = line.put(start, 0, at(0, 0))!;
    s = line.put(s, 0, at(5, 5))!;
    expect(laidTiles(s)).toEqual([[at(5, 5), 'r']]);
  });

  it('lays freely and keeps tiles when the rack grows', () => {
    const free = layer(cw, false);
    let s = emptyLaying(cw.blank, 'cat');
    s = free.put(s, 0, 0)!;
    s = free.put(s, 1, 7)!;
    expect(s.laid).toHaveLength(2);
    const grown = carryOver(cw, s, cw.blank, 'catx');
    expect(laidTiles(grown)).toEqual(laidTiles(s));
    expect(laidTiles(carryOver(cw, s, cw.blank, 'xa'))).toEqual([[7, 'a']]);
    expect(laidTiles(free.load(s, [[3, 't']]))).toEqual([[3, 't']]);
  });
});
