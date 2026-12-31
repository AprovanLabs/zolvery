import { describe, expect, it } from 'vitest';
import { onlySolution, puzzleBank, type Strength } from 'zolvery';
import { play } from 'zolvery/test';
import { game } from './game';
import { blocked, chart, pack, read, search, unpack } from './islands';
import bank from './puzzles.txt';

// 3 . 2
// . . .
// 1 . .
const SEA = '3.2...1..';

describe('island bridges', () => {
  it.each<[Strength, number]>([
    ['easy', 7],
    ['medium', 9],
    ['hard', 11],
  ])('has one answer for %s seas', (level, size) => {
    const puzzles = puzzleBank(bank);
    for (let i = 0; i < puzzles.count(level); i += 100) {
      const sea = unpack(puzzles.get(level, i));
      expect(sea.size).toBe(size);
      expect(pack(sea)).toBe(puzzles.get(level, i));
      expect(onlySolution(search(sea))).not.toBeNull();
    }
  });

  it('keeps bridges from crossing', () => {
    const c = chart(read('.1.1.1.1.'));
    expect(c.spans).toHaveLength(2);
    expect(blocked(c, [1, 0], 1)).toBe(true);
  });

  it('rejects broken seas', async () => {
    expect(() => read('12.......')).toThrow(/water between/);
    expect(() => read('1........')).toThrow(/two islands/);
    // Two separate pairs meet their counts but stay apart.
    await expect(play(game, { content: '1.1...1.1' })).rejects.toThrow(/exactly one/);
  });

  it('wins when every count is met', async () => {
    const m = await play(game, { content: SEA });
    expect(m.state.solution).toEqual([2, 1]);
    await m.refused(['fill', [[0, 3]]]);
    await m.move([
      'fill',
      [
        [0, 2],
        [1, 1],
      ],
    ]);
    expect(m.result).toEqual({ winners: [0], label: 'Solved' });
    expect(await m.entries()).toMatchObject([{ board: 'today' }]);
  });

  it('rotates daily seas and hints', async () => {
    const a = await play(game, { daily: true, day: '2026-12-30' });
    const b = await play(game, { daily: true, day: '2026-12-31' });
    expect(a.state.size).toBe(9);
    expect(a.state.at).not.toEqual(b.state.at);
    expect(await a.view(0)).not.toHaveProperty('solution');
    await a.move(['hint']);
    await a.autoplay();
    expect(a.result?.label).toBe('Solved with 1 hint');
  });
});
