import { describe, expect, it } from 'vitest';
import { chance } from '../runtime/chance';
import {
  countLetters,
  dealLetters,
  drawLetters,
  letterBag,
  refillRack,
  swapLetters,
  withoutLetters,
} from './bag';
import { crossword, findPlays, type LaidTile, tieredWords } from './crossword';
import { wordList } from './words';

const seed = (i = 1) => chance(i.toString(16).padStart(64, '0'));
const sorted = (s: string) => [...s].sort().join('');
const words = wordList('cat cats cot dog act tea eat ate tea tar rat art star stare tear cart');

describe('letter bags', () => {
  it('deals every letter of a mix once', () => {
    const bag = letterBag({ a: 3, b: 2, c: 1 }, seed());
    expect(sorted(bag)).toBe('aaabbc');
    expect(drawLetters('abcdef', 'z', 2)).toEqual({ rack: 'zab', bag: 'cdef' });
    expect(refillRack('ab', 'z', 5)).toEqual({ rack: 'zab', bag: '' });
    expect(dealLetters('abcdef', 2, 2)).toEqual({ racks: ['ab', 'cd'], bag: 'ef' });
    expect(withoutLetters('hello', 'lo')).toBe('hel');
    expect(withoutLetters('hello', 'x')).toBeNull();
    expect(countLetters('banana')).toBe(3);
  });

  it('keeps a rack balanced', () => {
    const bag = letterBag('aaaaaaeeeeeiiiii' + 'ttttssssrrrrnnnnllll', seed(3));
    const { racks } = dealLetters(bag, 3, 8, { fewest: 3, most: 4, copies: 2 });
    for (const r of racks) {
      expect(countLetters(r)).toBeGreaterThanOrEqual(3);
      expect(countLetters(r)).toBeLessThanOrEqual(4);
      for (const l of r) expect(countLetters(r, l)).toBeLessThanOrEqual(2);
    }
    // An impossible mix still fills the rack.
    expect(drawLetters('aaaa', '', 3, { most: 1 }).rack).toBe('aaa');
  });

  it('swaps letters for fresh ones', () => {
    const d = swapLetters('xyz', 'abc', 'ab', seed())!;
    expect(d.rack).toBe('cxy');
    expect(sorted(d.bag)).toBe('abz');
    expect(swapLetters('xyz', 'abc', 'a', seed(), { count: 3 })!.rack).toBe('bcxyz');
    expect(swapLetters('', 'abc', 'a', seed())).toEqual({ rack: 'bca', bag: '' });
    expect(swapLetters('xyz', 'abc', 'q', seed())).toBeNull();
  });
});

describe('crosswords', () => {
  const cw = crossword(7);
  const at = (r: number, c: number) => cw.grid.at(r, c);
  const cat = cw.lay(cw.blank, cw.span(at(3, 2), 'cat', 'across')!);

  it('cuts boards to any shape', () => {
    const odd = crossword(['#..', '...']);
    expect(odd.blank).toBe('#.....');
    expect(odd.open(0)).toBe(false);
    expect(odd.span(1, 'cat', 'across')).toBeNull();
    expect(odd.next(3, 'down', -1)).toBe(-1);
    expect(crossword(3, 3, (r, c) => r === c).cells).toEqual([0, 4, 8]);
  });

  it('reads and checks a whole board', () => {
    const b = cw.lay(cat, cw.span(at(3, 3), 'art', 'down')!);
    const c = cw.check(b, words);
    expect(c.words.map((w) => w.word)).toEqual(['cat', 'art']);
    expect(c.problem).toBeNull();
    expect(cw.check(cw.blank, words).problem).toMatch(/Make a word/);
    expect(cw.check(cw.lay(b, [[0, 'z']]), words).loose).toEqual([0]);
    const apart = cw.lay(b, cw.span(0, 'dog', 'across')!);
    expect(cw.check(apart, words)).toMatchObject({ joined: false });
    expect(cw.check(apart, words).problem).toMatch(/one crossword/);
    const bad = cw.lay(cw.blank, cw.span(0, 'zzz', 'across')!);
    expect(cw.check(bad, words).wrong[0].word).toBe('zzz');
  });

  it('judges one play', () => {
    const down: LaidTile[] = [
      [at(4, 3), 'r'],
      [at(5, 3), 't'],
    ];
    const p = cw.play(cat, down, words, { rack: 'rtx' });
    expect(p.problem).toBeNull();
    expect(p.words.map((w) => w.word)).toEqual(['art']);
    expect(cw.play(cat, [[at(3, 5), 's']], words).words[0].word).toBe('cats');
    expect(cw.play(cat, down, words, { rack: 'r' }).problem).toMatch(/don't have/);
    expect(cw.play(cat, [], words).problem).toBeTruthy();
    expect(cw.play(cat, 'nope', words).problem).toBeTruthy();
    expect(cw.play(cat, [[99, 'a']], words).problem).toBeTruthy();
    expect(cw.play(cat, [[0, 'AB']], words).problem).toBeTruthy();
    expect(cw.play(cat, [[at(3, 2), 'a']], words).problem).toMatch(/taken/);
    expect(
      cw.play(
        cat,
        [
          [0, 'a'],
          [8, 'b'],
        ],
        words,
      ).problem,
    ).toMatch(/one row/);
    expect(
      cw.play(
        cat,
        [
          [at(3, 1), 'a'],
          [at(3, 6), 'b'],
        ],
        words,
      ).problem,
    ).toMatch(/gaps/);
    expect(cw.play(cat, cw.span(0, 'dog', 'across'), words).problem).toMatch(/Connect/);
    expect(cw.play(cat, [[at(3, 5), 'x']], words).problem).toMatch(/CATX isn't/);
    expect(cw.play(cat, [[at(4, 2), 'x']], words).problem).toMatch(/too short/);
    const first = cw.span(0, 'dog', 'across');
    expect(cw.play(cw.blank, first, words, { cover: [24] }).problem).toMatch(/starting/);
    expect(cw.play(cw.blank, first, words, { cover: [1] }).problem).toBeNull();
  });

  it('allows free placement when asked', () => {
    const free: LaidTile[] = [
      [at(3, 5), 's'],
      [at(4, 3), 'r'],
      [at(5, 3), 't'],
    ];
    expect(cw.play(cat, free, words, { line: false }).problem).toBeNull();
  });

  it('reads two tiers of words', () => {
    const t = tieredWords('cat\nbear\nauk\n\n', 3, 2);
    expect(t.has('auk')).toBe(true);
    expect(t.common.has('auk')).toBe(false);
    expect(t.all(3)).toEqual(['cat', 'auk']);
    expect([t.shortest, t.longest, t.count(3)]).toEqual([3, 4, 2]);
    expect(t.begins('au')).toBe(true);
  });

  it('finds legal plays, best first', () => {
    const rack = 'aerstcd';
    const found = findPlays(cw, cat, rack, words, { most: 200 });
    expect(found.length).toBeGreaterThan(5);
    for (const [k, f] of found.entries()) {
      const p = cw.play(cat, f.tiles, words, { rack });
      expect(p.problem).toBeNull();
      expect(p.board).toBe(f.board);
      expect(p.words.map((w) => w.word).sort()).toEqual(f.words.map((w) => w.word).sort());
      if (k) expect(f.score).toBeLessThanOrEqual(found[k - 1].score);
    }
    // Every single-tile play is found.
    for (const i of cw.cells)
      for (const l of rack)
        if (!cw.play(cat, [[i, l]], words).problem)
          expect(
            found.some((f) => f.tiles.length === 1 && f.tiles[0][0] === i && f.tiles[0][1] === l),
          ).toBe(true);
  });

  it('grows a crossword from an empty board', () => {
    let board = cw.blank;
    let rack = 'catdogstare';
    for (let k = 0; k < 3; k++) {
      const [f] = findPlays(cw, board, rack, words, { random: seed(k + 1) });
      if (!f) break;
      board = f.board;
      rack = withoutLetters(rack, f.tiles.map(([, l]) => l).join(''))!;
    }
    const c = cw.check(board, words);
    expect(c.words.length).toBeGreaterThan(1);
    expect(c.problem).toBeNull();
    expect(findPlays(cw, cat, 'zzz', words)).toEqual([]);
  });
});
