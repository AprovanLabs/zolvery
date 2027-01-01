import { describe, expect, it } from 'vitest';
import { puzzleBank, type SheetFill, type Strength } from 'zolvery';
import { chance } from 'zolvery/runtime';
import { play } from 'zolvery/test';
import { answers, finder, judge, NAMES, nearest, read, write } from './case';
import { caseFor, FIRST_BANK, NEW_FROM } from './daily';
import { game } from './game';
import { ground, KINDS, PARKS, packPark, walk } from './parks';
import bank from './puzzles.txt';
import { sentence } from './words';

// Linden Walk: 0 1 2 over 3 4 5, joined around the edge.
const CASE = '3 abcd 0 011020 0a1 1w2 3a2';
const fills = (cells: number[]) => cells.map((v, i): SheetFill => [i, v]);

describe('who found biscuit', () => {
  it('has connected parks with distinct places', () => {
    expect(PARKS.length).toBeGreaterThanOrEqual(24);
    PARKS.forEach((_, id) => {
      const g = ground(id);
      const kinds = g.places.map((p) => p.kind);
      expect(new Set(kinds).size).toBe(kinds.length);
      expect(kinds.every((k) => KINDS[k])).toBe(true);
      expect(g.places.length).toBeLessThanOrEqual(9);
      expect(g.far.every((row) => row.every((d) => d < 10))).toBe(true);
      expect(g.places.some((p) => p.bench)).toBe(true);
    });
    expect(new Set(NAMES.map((n) => n[0])).size).toBe(NAMES.length);
    expect(NAMES.some((n) => /^[UZ]/.test(n))).toBe(false);
  });

  it.each<Strength>(['easy', 'medium', 'hard'])('has one answer to %s cases', (level) => {
    const puzzles = puzzleBank(bank);
    for (let i = 0; i < puzzles.count(level); i += 20) {
      const text = puzzles.get(level, i);
      const c = read(text);
      expect(write(c)).toBe(text);
      const found = answers(c);
      expect(found).toHaveLength(1);
      expect(found[0][finder(c, found[0])]).toBe(nearest(c));
      c.said.forEach((t, k) => {
        expect(judge(c, t, found[0])).toBe('met');
        expect(sentence(c, k)).toMatch(/^[A-Z].*\.$/);
        expect(sentence(c, k)).not.toMatch(/undefined|clue/i);
      });
    }
  });

  it.each<Strength>(['easy', 'medium', 'hard'])('adds %s cases in generated parks', (level) => {
    const puzzles = puzzleBank(bank);
    const first = FIRST_BANK[level];
    expect(puzzles.count(level)).toBe(first * 2);
    const layouts = new Set<string>();
    for (let i = 0; i < puzzles.count(level); i++) {
      const c = read(puzzles.get(level, i));
      expect(typeof c.park).toBe(i < first ? 'number' : 'string');
      if (i < first) continue;
      const g = ground(c.park);
      expect(g.places.some((p) => p.bench)).toBe(true);
      expect(g.exits).toContain(1);
      expect(g.name.length).toBeLessThanOrEqual(16);
      layouts.add(JSON.stringify([g.places.map((p) => [p.row, p.col]), g.paths]));
    }
    expect(layouts.size).toBeGreaterThan(30);
  });

  it('keeps earlier days on their first cases and then runs the new ones', async () => {
    const puzzles = puzzleBank(bank);
    const random = chance('ab'.repeat(32));
    const on = (day: string) => caseFor(puzzles, 'medium', random, day);
    const old = puzzleBank(bank.split('\n\n')[1].split('\n').slice(0, 400).join('\n'));
    expect(on('2027-01-01')).toBe('11 cflqr 1 1002011 0e35 1j2 2l 2r4 3t0');
    const days: string[] = [];
    for (const y of [2025, 2026, 2027, 2028, 2029])
      [31, y === 2028 ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31].forEach((len, m) => {
        const two = (n: number) => String(n).padStart(2, '0');
        for (let d = 1; d <= len; d++) days.push(`${y}-${two(m + 1)}-${two(d)}`);
      });
    const from = days.indexOf(NEW_FROM);
    const day = (k: number) => days[from + k];
    for (let k = -400; k < 0; k++) expect(on(day(k))).toBe(old.pick('medium', random, day(k)));
    expect(on(NEW_FROM)).toBe(puzzles.get('medium', 400));
    expect(on(day(400))).toBe(old.pick('medium', random, NEW_FROM));
    expect(new Set(Array.from({ length: 800 }, (_, k) => on(day(k)))).size).toBe(800);
    const m = await play(game, { daily: true, day: NEW_FROM });
    expect(write(m.state)).toBe(on(NEW_FROM));
    await m.autoplay();
    expect(m.result?.label).toBe('Solved');
  });

  it('reads a park written out in a case', () => {
    const own = CASE.replace('3', packPark(PARKS[3]));
    const c = read(own);
    expect(write(c)).toBe(own);
    expect(ground(c.park)).toEqual(ground(3));
    expect(answers(c)).toEqual(answers(read(CASE)));
    const bad = (map: string) => () => ground(`Bad_Park:${map}`);
    expect(bad('a-r-b/...../k-l-s')).toThrow(/path to the rest/);
    expect(bad('a-a-b/|...|/k-l-s')).toThrow(/place a/);
    expect(bad('a-r-b/|x..|/k-l-s')).toThrow(/stray x/);
    expect(bad('a-r/|../k-l')).toThrow(/three places wide/);
    expect(() => ground('9:a-r-b/|...|/k-l-s')).toThrow(/Write a park/);
  });

  it('measures walks and finds the nearest witness', () => {
    const g = ground(3);
    expect(g.far[0][5]).toBe(3);
    expect(walk(g, 0, 4)).toHaveLength(3);
    const c = read(CASE);
    expect(finder(c, [1, 4, 4, 2])).toBe(0);
    expect(judge(c, c.said[1], [1, 4, -1, 2])).toBe('open');
    expect(judge(c, c.said[1], [4, 1, 4, 2])).toBe('broken');
  });

  it('refuses bad cases', async () => {
    expect(() => read('hello')).toThrow(/Write a case/);
    expect(() => read('3 abcd 1 011020 0a1')).toThrow(/empty place/);
    expect(() => read('3 abcd 0 010120 0a1')).toThrow(/nearest/);
    expect(() => read('3 abcd 0 011020 0w0')).toThrow(/fit/);
    await expect(play(game, { content: '3 abcd 0 011020 0a1' })).rejects.toThrow(/exactly one/);
  });

  it('shares a daily case and hides the answer', async () => {
    const a = await play(game, { daily: true, day: '2027-01-02' });
    const b = await play(game, { daily: true, day: '2027-01-02', seed: 'x' });
    expect(write(a.state)).toBe(write(b.state));
    expect(await a.view(0)).not.toHaveProperty('solution');
  });

  it('checks, hints, and wins', async () => {
    const m = await play(game, { content: CASE, daily: true });
    await m.move(['fill', fills([2, 5, 5, 3])]);
    expect(m.result).toEqual({ winners: [0], label: 'Solved' });
    expect(await m.entries()).toMatchObject([{ board: 'today' }]);
    const h = await play(game, { content: CASE, daily: true });
    await h.move(['fill', [[0, 3]]]);
    await h.move(['check']);
    expect(h.state.wrong).toEqual([0]);
    await h.move(['hint']);
    expect(h.state.cells[0]).toBe(2);
    await h.move(['hint']);
    expect(h.state.cells.filter(Boolean)).toHaveLength(2);
    await h.autoplay();
    expect(h.result?.label).toBe('Solved with 3 hints');
  });
});
