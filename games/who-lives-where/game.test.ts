import { describe, expect, it } from 'vitest';
import { onlySolution, puzzleBank, type SheetFill, type Strength } from 'zolvery';
import { play } from 'zolvery/test';
import { game } from './game';
import bank from './puzzles.txt';
import {
  EVERYDAY,
  forDay,
  homesOf,
  judge,
  place,
  read,
  search,
  WEEKEND,
  weekday,
  write,
} from './street';
import { THEMES } from './themes';
import { sentence } from './words';

const CAST = 'lane ada,ben,eli,jo cat,dog,fish,mouse';
const STREET = `${CAST} 0>1 1>2 2>3 0=4 1=5 2=6`;
const RIGHT = [1, 2, 3, 4, 5, 6, 7, 8];
const fills = (cells: number[]) => cells.map((v, i): SheetFill => [i, v]);

describe('who lives where', () => {
  it('keeps a bank of distinct streets with varied clues', () => {
    const lines = bank.trim().split(/\n+/);
    expect(lines).toHaveLength(800);
    expect(new Set(lines).size).toBe(800);
    const kinds = new Set<string>();
    for (const l of lines) {
      const s = read(l);
      const here = new Set(s.clues.map((c) => c.kind));
      expect(here.size).toBeGreaterThanOrEqual(4);
      for (const k of here) kinds.add(k);
    }
    expect(kinds.size).toBe(EVERYDAY.length + WEEKEND.length);
  });

  it.each<Strength>(['easy', 'medium', 'hard'])('has one answer on %s streets', (level) => {
    const puzzles = puzzleBank(bank);
    for (let i = 0; i < puzzles.count(level); i += 25) {
      const text = puzzles.get(level, i);
      const s = read(text);
      expect(write(s)).toBe(text);
      const at = homesOf(onlySolution(search(s))!);
      s.clues.forEach((c, k) => {
        expect(judge(s.n, c, at)).toBe('met');
        expect(sentence(s, k)).toMatch(/^[A-Z][^{}]+\.$/);
      });
      expect(s.n).toBe(level === 'hard' ? 5 : 4);
      expect(s.clues.some((c) => WEEKEND.includes(c.kind))).toBe(level === 'hard');
    }
  });

  it('gives each name in a theme its own first letter', () => {
    for (const t of THEMES) {
      const firsts = [...t.people, ...t.things].map((w) => w[0].toLowerCase());
      expect(new Set(firsts).size).toBe(firsts.length);
      expect(firsts).not.toContain('u');
      expect(firsts).not.toContain('z');
    }
  });

  it('follows the week without repeating', () => {
    const puzzles = puzzleBank(bank);
    expect(weekday('2026-12-28')).toBe(0);
    expect(weekday('2027-01-03')).toBe(6);
    const seen = new Set<string>();
    const two = (k: number) => String(k).padStart(2, '0');
    const lengths = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
    let days = 0;
    for (const y of [2026, 2027]) {
      lengths.forEach((len, m) => {
        for (let d = 1; d <= len && days < 700; d++, days++) {
          seen.add(forDay(puzzles, `${y}-${two(m + 1)}-${two(d)}`));
        }
      });
    }
    expect(seen.size).toBe(700);
  });

  it('shares one daily street and hides the answer', async () => {
    const a = await play(game, { daily: true, day: '2027-01-02' });
    const b = await play(game, { daily: true, day: '2027-01-02', seed: 'x' });
    expect(write(a.state)).toBe(write(b.state));
    expect(a.state.n).toBe(5);
    const c = await play(game, { daily: true, day: '2027-01-04' });
    expect(c.state.n).toBe(4);
    expect(await a.view(0)).not.toHaveProperty('solution');
  });

  it('refuses bad streets', async () => {
    expect(() => read('abc')).toThrow(/Write a street/);
    expect(() => read('lane ada,ben cat,dog 0=2')).toThrow(/four or five/);
    expect(() => read(STREET.replace('jo', 'zed'))).toThrow(/no zed/);
    expect(() => read(STREET.replace('jo', 'ada'))).toThrow(/twice/);
    expect(() => read(`${CAST} 0=1`)).toThrow(/doesn't fit/);
    expect(() => read(`${CAST} 0x1`)).toThrow(/Write a street/);
    await expect(play(game, { content: `${CAST} 0=4` })).rejects.toThrow(/exactly one/);
  });

  it('moves and swaps within a row', async () => {
    const cells = [1, 2, 0, 0, 5, 0, 0, 0];
    place(cells, 1, 1);
    expect(cells.slice(0, 4)).toEqual([2, 1, 0, 0]);
    place(cells, 2, 2);
    expect(cells.slice(0, 4)).toEqual([0, 1, 2, 0]);
    place(cells, 0, 6);
    expect(cells[0]).toBe(0);
    const s = read(STREET);
    const at = homesOf(cells);
    expect(judge(4, s.clues[0], at)).toBe('met');
    expect(judge(4, s.clues[1], at)).toBe('open');
    expect(judge(4, s.clues[3], at)).toBe('broken');
    const m = await play(game, { content: STREET });
    expect(await m.refused(['fill', [[9, 1]]])).toMatch(/no such cell/);
  });

  it('checks, hints, and wins', async () => {
    const m = await play(game, { content: STREET, daily: true });
    await m.move(['fill', fills(RIGHT)]);
    expect(m.result).toEqual({ winners: [0], label: 'Solved' });
    expect(await m.entries()).toMatchObject([{ board: 'today' }]);

    const helped = await play(game, { content: STREET, daily: true });
    await helped.move(['fill', [[0, 2]]]);
    await helped.move(['check']);
    expect(helped.state.wrong).toEqual([0]);
    await helped.move(['hint']);
    expect(helped.state.cells[0]).toBe(1);
    await helped.move(['hint']);
    expect(helped.state.cells.filter(Boolean)).toHaveLength(2);
    await helped.autoplay();
    expect(helped.result?.label).toBe('Solved with 3 hints');
    expect(await helped.entries()).toEqual([]);
  });
});
