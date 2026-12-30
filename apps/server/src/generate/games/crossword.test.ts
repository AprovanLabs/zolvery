import { describe, expect, it } from 'vitest';
import type { Making } from 'zolvery/platform';
import { chance, deriveSeed, directRules } from 'zolvery/runtime';
import { layout, spell } from '../../../../../games/crossword/crossword';
import { game } from '../../../../../games/crossword/game';
import { banked, type Content, clues } from '../../../../../games/crossword/puzzles';
import { generatorProblem } from '../config';
import { screen } from '../prompt';
import generator, { build } from './crossword';

const known = clues();
const words = (s: string) => layout(s, 5, 5).entries.map((e) => spell(s, e));
const rand = async (n: string) => chance(await deriveSeed('test', n));

async function making(n: string, o: Partial<Making<Content>> = {}): Promise<Making<Content>> {
  return {
    day: '2027-01-04',
    random: await rand(n),
    recent: [],
    builtIn: banked(0),
    memo: new Map(),
    ask: async (_, { sample }) => sample,
    ...o,
  };
}

describe('crossword generator', () => {
  it('fits the game', async () => {
    expect(generatorProblem(generator, await directRules(game).call('describe', {}))).toBeNull();
  });

  it('builds new grids from known words and rests recent ones', async () => {
    const recent: Content[] = [];
    let repeats = 0;
    let total = 0;
    for (let i = 0; i < 12; i++) {
      const c = await generator.make(await making(String(i), { recent }));
      generator.check!(screen(c) as any, recent);
      const w = words(c.grid.join(''));
      const last = new Set(recent.slice(0, 5).flatMap((r) => words(r.grid.join(''))));
      for (const x of w) {
        expect(known.has(x)).toBe(true);
        if (last.has(x)) repeats++;
        total++;
      }
      recent.unshift(c);
    }
    expect(repeats / total).toBeLessThan(0.1);
  });

  it('anchors most grids on a chosen word', async () => {
    const liked = ['piano', 'stone', 'ocean', 'bread', 'tiger', 'solar'].filter((w) =>
      known.has(w),
    );
    let hits = 0;
    for (let i = 0; i < 8; i++) {
      const w = words(await build(await rand(`a${i}`), [], liked));
      if (w.some((x) => liked.includes(x))) hits++;
    }
    expect(hits).toBeGreaterThan(4);
  });

  it('repairs the same grid on a retry', async () => {
    const m = await making('r');
    const first = await generator.make(m);
    const prompts: string[] = [];
    const again = await generator.make({
      ...m,
      ask: async (p, { sample }) => {
        prompts.push(p);
        return sample;
      },
    });
    expect(again.grid).toEqual(first.grid);
    expect(prompts).toHaveLength(1);
    expect(prompts[0]).toContain(first.across[0]);
  });

  it('rejects missing, leaky, repeated, and stale clues', async () => {
    await expect(generator.make(await making('x', { ask: async () => ({}) }))).rejects.toThrow(
      /no clue/,
    );
    const c = await generator.make(await making('y'));
    const w = words(c.grid.join(''))[0];
    const withClue = (clue: string) => ({ ...c, across: [clue, ...c.across.slice(1)] });
    expect(() => generator.check!(withClue(`Something like ${w}`), [])).toThrow(/gives away/);
    expect(() => generator.check!(withClue(c.across[1]), [])).toThrow(/share/);
    expect(() => generator.check!(withClue(known.get(w)![0]), [])).toThrow(/used before/);
    expect(() => generator.check!(withClue('x'.repeat(90)), [])).toThrow(/characters/);
    expect(() => generator.check!(c, [c])).toThrow(/recently/);
    expect(() => generator.check!(banked(3), [])).toThrow(/built-in/);
  });

  it('grades a blind solve', async () => {
    const c = await generator.make(await making('q'));
    const q = generator.quiz!(c);
    const answers = words(c.grid.join(''));
    expect(q.prompt).toContain(`(${answers[0][0].toUpperCase()} _ _`);
    expect(() => q.grade({ answers: answers.slice(1) })).toThrow(/couldn't get/);
    expect(() => q.grade({ answers: ['nope', ...answers.slice(1)] })).not.toThrow();
    expect(generator.describe!(c)).toContain(answers[0].toUpperCase());
  });
});
