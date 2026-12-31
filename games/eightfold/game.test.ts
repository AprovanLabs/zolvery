import { describe, expect, it } from 'vitest';
import { onlySolution, puzzleBank, type SheetFill, type Strength } from 'zolvery';
import { play } from 'zolvery/test';
import { game } from './game';
import bank from './puzzles.txt';
import { clash, fitting, letters, next, read, search, spell, turn, write } from './square';

// G R I T
// R I D E
// A P E X
// M E A T
const LINES = ['grit', 'ride', 'apex', 'meat', 'gram', 'ripe', 'idea', 'text'];
const SQUARE = `grit@r1 ${LINES.slice(1).join(' ')} grim`;
const s = read(SQUARE);
const v = (w: string) => s.words.indexOf(w) + 1;
const WAY = LINES.map(v);
const fill = (line: number, w = LINES[line]): SheetFill => [line, v(w)];

describe('eightfold', () => {
  it('keeps a bank of distinct puzzles', () => {
    const lines = bank.trim().split(/\n+/);
    expect(lines).toHaveLength(800);
    expect(new Set(lines).size).toBe(lines.length);
  });

  it.each<[Strength, number, number]>([
    ['easy', 12, 2],
    ['medium', 12, 1],
    ['hard', 16, 1],
  ])('has one answer for %s puzzles', (level, size, given) => {
    const puzzles = puzzleBank(bank);
    for (let i = 0; i < puzzles.count(level); i += 20) {
      const p = read(turn(puzzles.get(level, i), 1));
      expect(p.words).toHaveLength(size);
      expect(p.given.filter(Boolean)).toHaveLength(given);
      const way = onlySolution(search(p))!;
      expect(new Set(way).size).toBe(8);
      const rows = way.slice(0, 4).map((x) => p.words[x - 1]);
      for (let c = 0; c < 4; c++) {
        expect(rows.map((r) => r[c]).join('')).toBe(p.words[way[4 + c] - 1]);
      }
    }
  });

  it('rotates the daily puzzle and sizes practice', async () => {
    const a = await play(game, { daily: true, day: '2026-12-30' });
    const b = await play(game, { daily: true, day: '2026-12-30', seed: 'x' });
    const c = await play(game, { daily: true, day: '2026-12-31' });
    expect(a.state.words).toEqual(b.state.words);
    expect(c.state.words).not.toEqual(a.state.words);
    const hard = await play(game, { daily: false, settings: { level: 'hard' } });
    expect(hard.state.words).toHaveLength(16);
    expect(await hard.view(0)).not.toHaveProperty('solution');
  });

  it('reads, turns, and solves a square', () => {
    expect(onlySolution(search(s))).toEqual(WAY);
    expect(read(spell(s))).toEqual(s);
    expect(read(turn(SQUARE, 1)).given[4]).toBe(v('grit'));
    expect(turn(turn(SQUARE, 1), 1)).toBe(spell(s));
    expect(fitting(s, s.given, 4)).toEqual([v('gram'), v('grim')]);
    expect(clash(s, s.given, 4, v('ride'))).toBe(0);
    expect(letters(s, s.given, 5)).toEqual(['r', '', '', '']);
    expect(next({ ...s, cells: s.given, solution: WAY, wrong: [], hints: 0, level: null })).toBe(4);
  });

  it('rejects broken and ambiguous puzzles', async () => {
    expect(() => read('abc')).toThrow(/four-letter/);
    expect(() => read(LINES.join(' '))).toThrow(/four-letter/);
    expect(() => read(`${SQUARE} grim`)).toThrow(/four-letter/);
    expect(() => read(SQUARE.replace('ride', 'ride@c1'))).toThrow(/four-letter/);
    expect(() => read(SQUARE.replace('ride', 'ride@r1'))).toThrow(/four-letter/);
    await expect(play(game, { content: SQUARE.replace('text', 'zzzz') })).rejects.toThrow(
      /exactly one/,
    );
    // Two ways to finish the same square.
    await expect(play(game, { content: `${SQUARE} mead texd` })).rejects.toThrow(/exactly one/);
  });

  it('keeps the given word and ignores words outside the bank', async () => {
    const m = await play(game, { content: SQUARE });
    expect(await m.refused(['fill', [fill(0, 'grim')]])).toMatch(/part of the puzzle/);
    await m.move([
      'fill',
      [
        [1, 15],
        [1, v('grit')],
        [4, v('ride')],
      ],
    ]);
    expect(m.state.cells).toEqual(s.given);
  });

  it('moves words and lifts the ones that clash', () => {
    const cells = s.given.slice();
    write(cells, 4, v('grim'), s);
    write(cells, 2, v('apex'), s);
    expect(cells[4]).toBe(0);
    expect(cells[2]).toBe(v('apex'));
    write(cells, 3, v('apex'), s);
    expect(cells[2]).toBe(0);
    write(cells, 3, 0, s);
    expect(cells).toEqual(s.given);
  });

  it('wins once every letter is in place', async () => {
    const m = await play(game, { content: SQUARE });
    await m.move(['fill', [fill(1), fill(2)]]);
    expect(m.result).toBeFalsy();
    await m.move(['fill', [fill(3)]]);
    expect(m.state.cells).toEqual(WAY);
    expect(m.result).toEqual({ winners: [0], label: 'Solved' });
    expect(await m.entries()).toMatchObject([{ board: 'today' }]);
  });

  it('checks, hints, and lets the bot finish', async () => {
    const m = await play(game, { content: SQUARE });
    await m.move(['fill', [fill(4, 'grim')]]);
    await m.move(['check']);
    expect(m.state.wrong).toEqual([4]);
    await m.move(['hint']);
    expect(m.state.cells[4]).toBe(v('gram'));
    await m.autoplay();
    expect(m.result?.label).toBe('Solved with 2 hints');
  });
});
