import { describe, expect, it } from 'vitest';
import { puzzleBank, type Strength } from 'zolvery';
import { play } from 'zolvery/test';
import { game } from './game';
import {
  finished,
  flow,
  g,
  type Hill,
  help,
  parse,
  problem,
  type Scoop,
  search,
  shortest,
  write,
} from './hill';
import bank from './puzzles.txt';

// 3s 4  2f 5 5 5
// 3  5  5  5 5 5
// 2c 5  5  5 5 1
// 5 ...
const HILL: Hill = {
  heights: g.fill(5).map((v, i) => ({ 0: 3, 1: 4, 2: 2, 6: 3, 12: 2, 17: 1 })[i] ?? v),
  spring: 0,
  fields: [2],
  cottages: [12],
  scoops: 2,
};
const WAY: Scoop[] = [[1, 6]];
const TEXT = write(HILL);

describe('scoop and spill', () => {
  it('runs water level and downhill only', () => {
    expect(flow(HILL.heights, 0)).toEqual([0, 6, 12]);
    const h = g.fill(5);
    [h[0], h[1], h[2], h[8]] = [2, 2, 1, 2];
    expect(flow(h, 0)).toEqual([0, 1, 2]);
  });

  it('reads back what it writes', () => {
    expect(parse(write(HILL, WAY))).toEqual({ hill: HILL, answer: WAY });
    expect(() => parse('abc')).toThrow(/36 squares/);
    expect(() => parse(`${'1'.repeat(36)}:2`)).toThrow(/spring/);
    expect(() => parse(`aa${'1'.repeat(34)}:2`)).toThrow(/spring/);
    expect(() => parse(`a${'1'.repeat(35)}:2`)).toThrow(/field/);
  });

  it('refuses bad scoops', () => {
    const s = { ...HILL, steps: [] as Scoop[] };
    expect(problem(s, [1, 6])).toBe('');
    expect(problem(s, 'x')).toMatch(/Choose/);
    expect(problem(s, [1, 40])).toMatch(/Choose/);
    expect(problem(s, [1, 1])).toMatch(/another/);
    expect(problem(s, [0, 6])).toMatch(/spring/);
    expect(problem(s, [1, 2])).toMatch(/Fields/);
    expect(problem(s, [12, 6])).toMatch(/Cottages/);
    expect(problem(s, [17, 6])).toMatch(/low/);
    expect(problem(s, [1, 3])).toMatch(/high/);
    expect(problem({ ...s, steps: [WAY[0], WAY[0]] }, [1, 6])).toMatch(/No scoops/);
  });

  it('finds the answer and places spare earth', () => {
    expect(shortest(HILL)).toEqual(WAY);
    const open = { ...HILL, cottages: [] };
    const found = search(open, 1);
    const dig = found.list.find((a) => a.steps[0][0] === 1)!;
    expect(dig.needed).toBe(1);
    for (const a of found.list) expect(finished({ ...open, steps: a.steps })).toBe(true);
    expect(search(HILL, 2, 5, 0).cut).toBe(true);
  });

  it('helps in any order', () => {
    const solution: Scoop[] = [
      [1, 6],
      [7, 8],
    ];
    expect(help({ ...HILL, steps: [[7, 8]], solution })).toEqual([
      [7, 8],
      [1, 6],
    ]);
    expect(help({ ...HILL, steps: [[9, 10]], solution })).toEqual([[1, 6]]);
  });

  it('plays an uploaded hillside', async () => {
    const m = await play(game, { content: TEXT });
    expect(await m.refused(['step', [[0, [[0, 6]]]]])).toMatch(/spring/);
    await m.move(['step', [[0, WAY]]]);
    expect(m.result).toEqual({ winners: [0], label: 'Solved' });
    expect(await m.entries()).toMatchObject([{ board: 'today' }]);
    await expect(play(game, { content: write(HILL, [[3, 6]]) })).rejects.toThrow(/answer/);
    const done = write({ ...HILL, fields: [6], cottages: [] });
    await expect(play(game, { content: done })).rejects.toThrow(/solved already/);
  });

  it('keeps a bank of solvable hillsides', () => {
    const lines = bank.trim().split(/\n+/);
    expect(lines).toHaveLength(800);
    expect(new Set(lines.map((l) => l.slice(0, 36))).size).toBe(lines.length);
    for (const l of lines) {
      const { hill, answer } = parse(l);
      expect(answer).toHaveLength(hill.scoops);
      expect(finished({ ...hill, steps: [] })).toBe(false);
      expect(finished({ ...hill, steps: answer })).toBe(true);
    }
  });

  it.each<Strength>(['easy', 'medium', 'hard'])('needs every scoop on %s', (level) => {
    const puzzles = puzzleBank(bank);
    for (let i = 0; i < puzzles.count(level); i += 100) {
      const { hill } = parse(puzzles.get(level, i));
      expect(hill.scoops).toBe(level === 'hard' ? 3 : 2);
      const short = search(hill, hill.scoops - 1, 1, 3000);
      expect(short.list).toHaveLength(0);
    }
  });

  it('rotates the daily hillside', async () => {
    const a = await play(game, { daily: true, day: '2027-01-01' });
    const b = await play(game, { daily: true, day: '2027-01-01', seed: 'x' });
    const c = await play(game, { daily: true, day: '2027-01-02' });
    expect(a.state.heights).toEqual(b.state.heights);
    expect(c.state.heights).not.toEqual(a.state.heights);
    expect(await a.view(0)).not.toHaveProperty('solution');
    const hard = await play(game, { daily: false, settings: { level: 'hard' } });
    expect(hard.state.scoops).toBe(3);
    await a.move(['hint']);
    await a.autoplay();
    expect(a.result?.label).toBe('Solved with 1 hint');
    expect(await a.entries()).toEqual([]);
  });
});
