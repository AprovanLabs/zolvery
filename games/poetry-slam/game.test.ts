import { describe, expect, it } from 'vitest';
import { playsLocally } from 'zolvery/runtime';
import { play } from 'zolvery/test';
import exceptions from './exceptions.txt';
import { game } from './game';
import { dayNumber, FALLBACK, promptAt, promptCount, promptFor, readPrompt } from './prompts';
import { estimate, lay, problem, syllables, textOf, words } from './syllables';

const POND = 'an old silent pond a frog jumps into the pond splash silence again';
const LINES = ['an old silent pond', 'a frog jumps into the pond', 'splash silence again'];

describe('syllables', () => {
  it('keeps a sorted list of exceptions', () => {
    expect(exceptions.endsWith('\n')).toBe(true);
    const all = exceptions.trim().split('\n');
    expect(all.filter((l) => !/^[a-z]+[1-9]$/.test(l))).toEqual([]);
    const names = all.map((l) => l.slice(0, -1));
    expect(names).toEqual([...new Set(names)].sort());
    for (const [i, w] of names.entries()) {
      expect(syllables(w)).toBe(Number(all[i].at(-1)));
      expect(estimate(w)).not.toBe(syllables(w));
    }
  });

  it('counts common words', () => {
    const known: Record<string, number> = {
      the: 1,
      rain: 1,
      smile: 1,
      fire: 1,
      hour: 1,
      walked: 1,
      called: 1,
      makes: 1,
      table: 2,
      candle: 2,
      water: 2,
      flower: 2,
      quiet: 2,
      poem: 2,
      being: 2,
      every: 2,
      something: 2,
      lonely: 2,
      wanted: 2,
      places: 2,
      ocean: 2,
      rhythm: 2,
      cancelled: 2,
      beautiful: 3,
      tomorrow: 3,
      everything: 3,
      memory: 3,
      happiness: 3,
      creation: 3,
      watermelon: 4,
      "don't": 1,
      "couldn't": 2,
      "it's": 1,
      "we're": 1,
      "rose's": 2,
      'well-known': 2,
      café: 2,
      '7': 2,
      '42': 3,
      '100': 3,
      '???': 1,
      月: 1,
      'Rain,': 1,
    };
    for (const [w, n] of Object.entries(known)) expect([w, syllables(w)]).toEqual([w, n]);
  });

  it('splits words on spaces and dashes', () => {
    expect(words('  rain—again  now ')).toEqual(['rain—', 'again', 'now']);
    expect(words('wait - what ...')).toEqual(['wait-', 'what...']);
    expect(words('" hello')).toEqual(['"hello']);
  });

  it('fills lines with whole words', () => {
    const h = lay(POND);
    expect(h.exact).toBe(true);
    expect(textOf(h)).toEqual(LINES);
    expect(problem(POND)).toBeNull();
    expect(problem('one two three four water')).toBe('Line 1 has 6 syllables and needs 5');
    expect(problem(`${POND} more`)).toMatch(/left after/);
    expect(problem('an old pond')).toMatch(/Finish/);
    expect(problem('')).toMatch(/Write/);
    expect(problem(17)).toMatch(/Write/);
    expect(problem('a'.repeat(30))).toMatch(/too long/);
    expect(problem('a '.repeat(150))).toMatch(/too long/);
    expect(problem(`${POND}\u202e`)).toMatch(/plain/);
  });
});

describe('prompts', () => {
  it('holds valid prompts with three examples each', () => {
    expect(promptCount).toBeGreaterThanOrEqual(50);
    const seen = new Set<string>();
    for (let i = 0; i < promptCount; i++) {
      const p = promptAt(i);
      expect(p.examples).toHaveLength(3);
      for (const e of p.examples) {
        expect(
          e.map((l) => words(l).reduce((n, w) => n + syllables(w), 0)),
          e.join(' / '),
        ).toEqual([5, 7, 5]);
      }
      expect(readPrompt(p)).toEqual(p);
      seen.add(p.prompt);
    }
    expect(seen.size).toBe(promptCount);
  });

  it('gives every day a prompt and repeats none early', () => {
    // Tests run without `Date` when a remix is published. 2028 is a leap year.
    const months = [31, 29, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
    const two = (n: number) => String(n).padStart(2, '0');
    const days = ['2027-12-30', '2027-12-31'];
    months.forEach((len, m) => {
      for (let d = 1; d <= len; d++) days.push(`2028-${two(m + 1)}-${two(d)}`);
    });
    const start = 21182; // 2027-12-30
    const seen = new Set<string>();
    days.forEach((day, i) => {
      expect(dayNumber(day)).toBe(start + i);
      if (i < promptCount) seen.add(promptFor(day).prompt);
    });
    expect(seen.size).toBe(promptCount);
  });

  it('reads uploaded content', () => {
    expect(readPrompt('Rain')).toEqual({ prompt: 'Rain', examples: [] });
    expect(readPrompt(null).prompt).toBe(FALLBACK);
    expect(readPrompt({ prompt: ' ', examples: [LINES.join(' / ')] })).toEqual({
      prompt: FALLBACK,
      examples: [LINES],
    });
    expect(() => readPrompt(5)).toThrow(/Content/);
    expect(() => readPrompt({ title: 'x' })).toThrow(/Content/);
    expect(() => readPrompt({ prompt: 'x', examples: ['too short'] })).toThrow(/Example 1/);
  });
});

describe('poetry slam', () => {
  it('enters one haiku a day with the examples', async () => {
    const m = await play(game, { day: '2026-12-30' });
    const today = promptFor('2026-12-30');
    expect(m.manifest.daily).toMatchObject({ attempts: 1, generated: true });
    expect(playsLocally(m.manifest)).toBe(true);
    expect(await m.view(0)).toEqual({ prompt: today.prompt, poem: null, examples: [] });

    expect(await m.refused(['submit', 'too short'])).toMatch(/Finish/);
    expect(await m.refused(['submit', today.examples[0].join(' ').toUpperCase()])).toMatch(
      /examples/,
    );
    await m.move(['submit', LINES.join('\n')]);
    expect(m.result).toEqual({ winners: [0], label: 'Haiku submitted' });
    expect(await m.refused(['submit', POND])).toMatch(/over/);
    expect(m.manifest.boards[0]).toMatchObject({
      period: 'day',
      format: 'verse',
      votes: { style: 'pick', batch: 2, perPlayer: 10, minimum: 2 },
    });
    expect(await m.entries()).toEqual([
      {
        board: 'haiku',
        seat: 0,
        kind: 'votes',
        entry: LINES,
        examples: today.examples,
        prompt: today.prompt,
      },
    ]);
  });

  it('uses uploaded content and keeps practice off the board', async () => {
    const m = await play(game, { content: 'Snow' });
    expect(m.state.prompt).toBe('Snow');
    await m.autoplay();
    expect((await m.entries())[0]).toMatchObject({ examples: [] });

    const seen = new Set<string>();
    for (const seed of ['a', 'b', 'c', 'd', 'e']) {
      const p = await play(game, { seed, daily: false });
      seen.add(p.state.prompt);
      await p.autoplay();
      expect(p.result?.label).toBe('Practice haiku finished');
      expect(await p.entries()).toEqual([]);
    }
    expect(seen.size).toBeGreaterThan(1);
  });
});
