import { describe, expect, it } from 'vitest';
import { play } from 'zolvery/test';
import { game, hint, read, solve, valleys, words } from './game';
import bank from './puzzles.txt';
import {
  crossed,
  endOf,
  find,
  help,
  isTop,
  LIMIT,
  movesFrom,
  NEAR,
  parse,
  problem,
  search,
  spell,
  trace,
  valley,
  write,
} from './valley';

// ~~mp~~
// ~~a~~~
// ~~l~~~
// ~~epe~
// ~~pra~
// ~roh~~
// ~e~~~~
const LETTERS = '~~mp~~~~a~~~~~l~~~~~epe~~~pra~~roh~~~e~~~~';
const at = valley.at;
const START = at(6, 1);
const ROPE = [at(5, 1), at(5, 2), at(4, 2), at(3, 2)];
const LAMP = [at(2, 2), at(1, 2), at(0, 2), at(0, 3)];
const PEAR = [at(3, 3), at(3, 4), at(4, 4), at(4, 3)];
const HOPE = [at(5, 3), at(5, 2), at(4, 2), at(3, 2)];
const ROUTE = [ROPE, LAMP];
const SLOW = [ROPE, PEAR, HOPE, LAMP];
const TEXT = write(LETTERS, START, ROUTE);
const step = (...paths: number[][]): ['step', [number, number[][]][]] => ['step', [[0, paths]]];

describe('spellfoot', () => {
  it('keeps a bank of valleys with par three or four', () => {
    const lines = bank.trim().split(/\n+/);
    expect(lines).toHaveLength(800);
    for (let i = 0; i < lines.length; i += 20) {
      const { valley: v, route, guide } = parse(words, lines[i]);
      expect(v.par === 3 || v.par === 4).toBe(true);
      expect(valley.row(v.start)).toBe(6);
      expect(write(v.letters, v.start, route, guide)).toBe(lines[i]);
    }
  });

  it('sets par at the fewest words of any kind', () => {
    for (const level of ['easy', 'medium', 'hard'] as const) {
      const { valley: v } = parse(words, valleys.get(level, 5));
      expect(search(words.all, v.letters, v.start, 1e9, v.par - 1)).toBeNull();
    }
  });

  it('gives every stop on a route three everyday ways out', () => {
    for (const level of ['easy', 'medium', 'hard'] as const) {
      const { valley: v, route } = parse(words, valleys.get(level, 7));
      for (const stop of [v.start, ...route.slice(0, -1).map(endOf)]) {
        const out = new Set<string>();
        find(words.common, v.letters, NEAR[stop], (_, w) => {
          out.add(w);
          return out.size >= 3;
        });
        expect(out.size).toBe(3);
      }
    }
  });

  it('checks each word', () => {
    const s = { letters: LETTERS, start: START, steps: [] };
    expect(problem(words, s, ROPE)).toBe('');
    expect(problem(words, s, ROPE.slice(0, 3))).toMatch(/four/);
    expect(problem(words, s, [1, 2, 3, 4, 5, 6, 7])).toMatch(/six/);
    expect(problem(words, s, [99, 1, 2, 3])).toMatch(/no such/);
    expect(problem(words, s, [at(6, 0), ...ROPE])).toMatch(/Ponds/);
    expect(problem(words, s, [at(5, 1), at(5, 2), at(5, 1), at(5, 2)])).toMatch(/once/);
    expect(problem(words, s, LAMP)).toMatch(/beside/);
    expect(problem(words, s, [at(5, 1), at(5, 3), at(4, 3), at(4, 2)])).toMatch(/touch/);
    expect(problem(words, s, [at(5, 2), at(5, 1), at(6, 1), at(5, 3)])).toMatch(/touch/);
    expect(problem(words, s, [at(5, 1), at(5, 2), at(5, 3), at(4, 3)])).toMatch(/word list/);
    expect(problem(words, { ...s, steps: ROUTE }, ROPE)).toMatch(/top/);
    expect(problem(words, { ...s, steps: Array(LIMIT).fill(ROPE) }, LAMP)).toMatch(/too long/);
  });

  it('reads valleys and finds their routes', async () => {
    expect(parse(words, TEXT).route).toEqual(ROUTE);
    const bare = read(write(LETTERS, START, []));
    expect(bare.par).toBe(2);
    expect(solve(bare)).toEqual(ROUTE);
    expect(solve({ ...bare })).toEqual(ROUTE);
    const known = read(valleys.get('hard', 3));
    expect(solve({ ...known })).toEqual(solve(known));
    const first = read(valleys.get('easy', 0));
    expect(solve({ ...first })).toEqual(solve(first));
    expect(() => read('abc')).toThrow(/valley/);
    expect(() => read(write(LETTERS, 0, []))).toThrow(/starts/);
    expect(() => read(write(LETTERS, START, [ROPE]))).toThrow(/short/);
    expect(() => read(write(`${'~'.repeat(41)}a`, 41, []))).toThrow(/Add a route/);
    expect(search(words.common, LETTERS, START, 1e6, 1)).toBeNull();
  });

  it('hints onward from wherever the walker is', () => {
    const s = { letters: LETTERS, start: START, solution: ROUTE };
    expect(help(words, { ...s, steps: [] })).toEqual([ROPE]);
    expect(help(words, { ...s, steps: [ROPE] })).toEqual(ROUTE);
    // Off the route, the guide leads on.
    const guide = valley.fill((i) => (i === endOf(PEAR) ? endOf(ROPE) : -1));
    expect(parse(words, write(LETTERS, START, ROUTE, guide)).guide).toEqual(guide);
    expect(() => parse(words, `${TEXT} ~12`)).toThrow(/valley/);
    const off = help(words, { ...s, steps: [ROPE, PEAR] }, guide);
    expect(off).toHaveLength(3);
    expect(endOf(off[2])).toBe(endOf(ROPE));
    // With no guide, or over par at the top, back to the route.
    expect(help(words, { ...s, steps: [ROPE, PEAR] })).toEqual(ROUTE);
    expect(help(words, { ...s, steps: SLOW }, guide)).toEqual(ROUTE);
  });

  it('leads a stray walker to the top', () => {
    const { valley: v, route, guide } = parse(words, valleys.get('medium', 11));
    const stray = [...movesFrom(words.common, v.letters, v.start)].find(
      ([to]) => to !== endOf(route[0]) && guide[to] >= 0,
    )![1];
    let steps = [stray];
    for (let k = 0; k < 10 && !crossed({ ...v, steps }); k++) {
      const next = hint({ ...v, steps, solution: route });
      expect(next).toHaveLength(steps.length + 1);
      expect(problem(words, { ...v, steps }, next[steps.length])).toBe('');
      steps = next;
    }
    expect(crossed({ ...v, steps })).toBe(true);
  });

  it('traces typed words with the highest landing first', () => {
    const s = { letters: LETTERS, start: START, steps: [] };
    expect(trace(s, 'rope')).toEqual([ROPE]);
    expect(trace(s, 'lamp')).toEqual([]);
    const open = { letters: 'ab'.repeat(21), start: at(6, 2), steps: [] };
    const ways = trace(open, 'abab');
    expect(ways.length).toBeGreaterThan(1);
    expect(spell(open.letters, ways[0])).toBe('abab');
    expect(endOf(ways[0])).toBeLessThan(endOf(ways[1]));
  });

  it('shares one daily valley and hides its route', async () => {
    const a = await play(game, { daily: true, day: '2027-01-01' });
    const b = await play(game, { daily: true, day: '2027-01-01', seed: 'x' });
    const c = await play(game, { daily: true, day: '2027-01-02' });
    expect(a.state.letters).toBe(b.state.letters);
    expect(c.state.letters).not.toBe(a.state.letters);
    expect(Object.keys(await a.view(0)).sort()).toEqual([
      'hints',
      'letters',
      'level',
      'par',
      'start',
      'steps',
    ]);
  });

  it('finishes on par and lets a longer walk wait', async () => {
    expect(crossed({ letters: LETTERS, start: START, steps: ROUTE })).toBe(true);
    expect(isTop(endOf(ROPE))).toBe(false);
    const m = await play(game, { content: TEXT });
    expect(await m.refused(step(LAMP))).toMatch(/beside/);
    await m.move(step(...ROUTE));
    expect(m.result).toEqual({ winners: [0], label: 'Crossed in 2 words, right on par' });
    expect(await m.entries()).toMatchObject([{ board: 'today', value: 2 }]);

    const slow = await play(game, { content: TEXT });
    await slow.move(step(...SLOW));
    expect(slow.result).toBeNull();
    await slow.move(['finish']);
    expect(slow.result?.label).toBe('Crossed in 4 words');
    expect(await slow.entries()).toMatchObject([{ board: 'today', value: 4 }]);

    const helped = await play(game, { content: TEXT });
    await helped.move(['hint']);
    await helped.autoplay();
    expect(helped.result?.label).toMatch(/1 hint/);
    expect(await helped.entries()).toHaveLength(0);
  });
});
