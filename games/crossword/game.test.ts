import { describe, expect, it } from 'vitest';
import { playsLocally } from 'zolvery/runtime';
import { play } from 'zolvery/test';
import { advance, type Edit, entryAt, layout, skip, spell } from './crossword';
import { game } from './game';
import { banked, clues, count, forDay, recall, rowsAt } from './puzzles';

const content = {
  grid: ['#ab', 'cde', 'fgh'],
  across: ['one', 'two', 'three'],
  down: ['four', 'five', 'six'],
};
const start = () => play(game, { content });
const all = (solution: string): Edit[] =>
  [...solution].flatMap((c, i): Edit[] => (c === '#' ? [] : [[i, c]]));

describe('crossword', () => {
  it('has a clue for every word in every puzzle', () => {
    const known = clues();
    expect(count()).toBe(180);
    const seen = new Set<string>();
    for (let i = 0; i < count(); i++) {
      const s = rowsAt(i).join('');
      expect(s).toMatch(/^[a-z#]{25}$/);
      seen.add(s);
      const { entries } = layout(s, 5, 5);
      const words = entries.map((e) => spell(s, e));
      expect(new Set(words).size).toBe(words.length);
      for (const w of words) {
        expect(w.length).toBeGreaterThanOrEqual(3);
        expect(known.has(w), w).toBe(true);
      }
      // Every letter is crossed.
      expect(words.join('').length).toBe(2 * s.replace(/#/g, '').length);
    }
    expect(seen.size).toBe(count());
  });

  it('rotates through puzzles by day', async () => {
    expect(forDay('2026-12-31').i).toBe((forDay('2026-12-30').i + 1) % count());
    const a = await play(game, { day: '2026-12-30', seed: 'x' });
    const b = await play(game, { day: '2026-12-30', seed: 'y' });
    expect(b.state.solution).toBe(a.state.solution);
    expect(playsLocally(a.manifest)).toBe(true);
    const p = banked(7);
    expect(recall(p.grid.join('').replace(/[a-z]/g, '.'), [...p.across, ...p.down])).toBe(
      p.grid.join(''),
    );
  });

  it('numbers entries in reading order', () => {
    const { numbers, entries } = layout('#abcdefgh', 3, 3);
    expect(numbers).toEqual([0, 1, 2, 3, 0, 0, 4, 0, 0]);
    expect(entries.map((e) => e.number)).toEqual([1, 3, 4, 1, 2, 3]);
    expect(entries[5].cells).toEqual([3, 6]);
    expect(entryAt(entries, 1, true)).toBe(3);
  });

  it('moves the cursor along', () => {
    const { entries } = layout('#abcdefgh', 3, 3);
    expect(advance(entries, '#a.......', { at: 1, down: false })).toEqual({ at: 2, down: false });
    expect(advance(entries, '#ab......', { at: 2, down: false })).toEqual({ at: 3, down: false });
    expect(advance(entries, '#..cd....', { at: 3, down: false })).toEqual({ at: 5, down: false });
    expect(advance(entries, '#...de...', { at: 5, down: false })).toEqual({ at: 3, down: false });
    expect(skip(entries, '#........', { at: 1, down: false }, -1)).toEqual({ at: 3, down: true });
  });

  it('rejects broken puzzles', async () => {
    await expect(play(game, { content: 'x' })).rejects.toThrow(/grid and clues/);
    await expect(play(game, { content: { ...content, grid: ['abc'] } })).rejects.toThrow(/rows/);
    await expect(
      play(game, { content: { ...content, grid: ['abc', 'de', 'fgh'] } }),
    ).rejects.toThrow(/same length/);
    await expect(
      play(game, { content: { ...content, grid: ['a#b', '##c', '###'] } }),
    ).rejects.toThrow(/every letter/);
    await expect(play(game, { content: { ...content, down: [] } })).rejects.toThrow(/3 down/);
  });

  it('refuses bad edits', async () => {
    const m = await start();
    expect(await m.refused(['fill', []])).toMatch(/Choose/);
    expect(await m.refused(['fill', [[0, 'a']]])).toMatch(/no such cell/);
    expect(await m.refused(['fill', [[1, 'ab']]])).toMatch(/A to Z/);
    expect(await m.refused(['fill', [[1, '#']]])).toMatch(/A to Z/);
    expect(await m.refused(['check'])).toMatch(/first/);
    expect(await m.refused(['reveal', 9])).toMatch(/no such cell/);
  });

  it('hides the solution and ranks a solve without hints', async () => {
    const m = await start();
    const v = await m.view(0);
    expect(v).not.toHaveProperty('solution');
    expect(v.grid).toBe('#........');
    expect(v.clues).toEqual([...content.across, ...content.down]);
    await m.move(['fill', [[1, 'A']]]);
    expect(m.state.grid[1]).toBe('a');
    await m.move(['fill', all(m.state.solution)]);
    expect(m.result).toEqual({ winners: [0], label: 'Solved' });
    expect(m.manifest.boards[0]).toMatchObject({ source: 'time', only: ['daily'] });
    expect(await m.entries()).toMatchObject([{ board: 'today', kind: 'time' }]);
  });

  it('marks mistakes, reveals letters, and leaves helped solves unranked', async () => {
    const m = await start();
    await m.move([
      'fill',
      [
        [1, 'a'],
        [2, 'z'],
      ],
    ]);
    await m.move(['check']);
    expect(m.state.wrong).toEqual([2]);
    await m.move(['reveal', 1]);
    expect(m.state.grid[2]).toBe('b');
    expect(m.state.wrong).toEqual([]);
    await m.autoplay();
    expect(m.result!.label).toBe('Solved with 2 hints');
    expect(await m.entries()).toEqual([]);
  });

  it('chooses clues and takes whole answers', async () => {
    const m = await start();
    expect(await m.refused(['answer', [6]])).toMatch(/Choose a clue/);
    expect(await m.refused(['answer', [0, 'abc']])).toMatch(/1 Across has 2 letters/);
    expect(await m.refused(['answer', [0, 'a1']])).toMatch(/A to Z/);
    await m.move(['answer', [5]]);
    expect((await m.view(0)).at).toBe(5);
    await m.move(['answer', [5, 'CF']]);
    expect(m.state.grid).toBe('#..c..f..');
    expect(m.state.at).toBe(0);
    await m.move(['answer', [4, 'beh']]);
    expect(m.state.at).toBe(0);
    await m.autoplay();
    expect(m.result).toEqual({ winners: [0], label: 'Solved' });
  });

  it('finishes a practice puzzle with the bot', async () => {
    const m = await play(game, { daily: false });
    await m.autoplay();
    expect(m.result!.winners).toEqual([0]);
    expect(await m.entries()).toEqual([]);
  });
});
