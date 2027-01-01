import { describe, expect, it } from 'vitest';
import { endLine } from 'zolvery';
import { cadenceOf } from 'zolvery/runtime';
import { play } from 'zolvery/test';
import { game } from './game';
import { indexFor, readRhymes, rhymeCount, rhymesAt, rhymesFor } from './rhymes';
import { advice, IDEAS, ideasFrom, lineProblem, nudge, poemProblem } from './verse';

const MONDAY = '2026-12-28';
const ENDS = ['moon', 'toast', 'spoon', 'ghost'];
const MINE = [
  'We sailed a bathtub to the',
  'and packed a single slice of',
  'My sister rowed us with a',
  'until we met a friendly.',
];
describe('checks', () => {
  it('refuses unfit lines', () => {
    expect(lineProblem('', 'moon')).toMatch(/before "moon"/);
    expect(lineProblem('...', 'moon')).toMatch(/before/);
    expect(lineProblem(4, 'moon')).toBeTruthy();
    expect(lineProblem('see www.example.com for the', 'moon')).toMatch(/links/);
    expect(lineProblem('follow @someone to the', 'moon')).toBeTruthy();
    expect(lineProblem("who stole my mother's finest", 'moon')).toBeNull();
    expect(lineProblem('call 555 123 4567 on the', 'moon')).toMatch(/numbers/);
    expect(lineProblem('what the shit', 'moon')).toMatch(/different/);
    expect(lineProblem('a'.repeat(61), 'moon')).toMatch(/60/);
    expect(lineProblem('Why??????', 'moon')).toMatch(/punctuation/);
  });

  it('refuses thin, repeated, and misshapen poems', () => {
    expect(poemProblem(MINE, ENDS)).toBeNull();
    expect(poemProblem(MINE.slice(1), ENDS)?.at).toBe(-1);
    expect(poemProblem('poem', ENDS)?.at).toBe(-1);
    expect(poemProblem([MINE[0], MINE[0], MINE[2], MINE[3]], ENDS)?.at).toBe(1);
    expect(poemProblem(['big', 'warm', 'old', 'pale'], ENDS)?.why).toMatch(/at least/);
    expect(
      poemProblem(['They told me to kill', ...MINE.slice(1)], ['yourself', 'b', 'c', 'd']),
    ).toBeTruthy();
  });
});

describe('advice', () => {
  const blank = ['', '', '', ''];
  it('guides from the first line to the last', () => {
    expect(advice(blank, ENDS, 'ABAB', 0)).toContain('"moon" rhymes with "spoon"');
    expect(advice([MINE[0], '', '', ''], ENDS, 'ABAB', 1)).toBe(
      '"toast" rhymes with "ghost". Build on it.',
    );
    expect(advice(MINE, ENDS, 'ABAB', 3)).toMatchObject({ tone: 'good' });
    expect(advice(['I found an', '', '', ''], ENDS, 'ABAB', 0)).toEqual({
      text: 'Try "a moon".',
      tone: 'hold',
    });
  });

  it('nudges gently', () => {
    expect(nudge(['I found a'], ['owl'], '', 0)).toBe('Try "an owl".');
    expect(nudge(['I found an'], ['unicorn'], '', 0)).toBe('Try "a unicorn".');
    expect(nudge(['I found a'], ['unicorn'], '', 0)).toBeNull();
    expect(nudge(['I saw the moon'], ['moon'], '', 0)).toMatch(/already/);
    expect(nudge(['x'.repeat(55)], ['moon'], '', 0)).toMatch(/5 characters/);
    expect(nudge(['toast for the'], ENDS, 'ABAB', 0)).toMatch(/early/);
    expect(
      nudge(['Over the hill', '', 'and far beyond the hills and the distant'], ENDS, 'ABAB', 2),
    ).toMatch(/longer/);
  });

  it('starts the ideas in a different place for each player', () => {
    expect(ideasFrom(IDEAS.length)).toEqual(IDEAS);
    expect(ideasFrom(3)[0]).toBe(IDEAS[3]);
    expect(new Set(ideasFrom(3)).size).toBe(IDEAS.length);
  });
});

/** Weeks in small runs, so no one test takes long. */
const RUNS = Array.from({ length: Math.ceil(rhymeCount / 8) }, (_, k) =>
  Array.from({ length: Math.min(8, rhymeCount - k * 8) }, (_, i) => k * 8 + i),
);

describe('content', () => {
  it('has a year of different sets', () => {
    expect(rhymeCount).toBeGreaterThanOrEqual(52);
    const seen = new Set<string>();
    for (let i = 0; i < rhymeCount; i++) {
      const key = [...rhymesAt(i).endings].sort().join();
      expect(seen.has(key)).toBe(false);
      seen.add(key);
    }
  });

  for (const run of RUNS)
    it(`has valid sets with eight examples each from week ${run[0] + 1}`, () => {
      for (const i of run) {
        const r = rhymesAt(i);
        expect(readRhymes(r)).toEqual(r);
        expect(r.examples.length).toBeGreaterThanOrEqual(8);
        expect(['ABAB', 'AABB', 'ABBA']).toContain(r.scheme);
      }
    });

  it('keeps one set all week and changes on Monday', () => {
    expect(indexFor(MONDAY)).toBe(0);
    expect(rhymesFor('2027-01-03')).toEqual(rhymesFor(MONDAY));
    expect(indexFor('2027-01-04')).toBe(1);
    expect(indexFor('2026-12-27')).toBe(rhymeCount - 1);
  });

  it('rejects bad content', () => {
    expect(() => readRhymes(null)).toThrow();
    expect(() => readRhymes({ endings: ['a', 'b'] })).toThrow();
    expect(() => readRhymes({ endings: ['a', 'a', 'b', 'c'] })).toThrow();
    expect(() => readRhymes({ endings: ENDS, scheme: 'XYZW' })).toThrow();
    expect(() => readRhymes({ endings: ENDS, examples: [MINE] })).toThrow();
    expect(readRhymes({ endings: ENDS }).examples).toEqual([]);
  });
});

describe('game', () => {
  it('enters a poem with its endings in bold', async () => {
    const m = await play(game, { day: MONDAY });
    expect((await m.view(0)).examples).toEqual([]);
    await m.move(['submit', MINE]);
    expect(m.result?.label).toBe('Poem finished');
    expect((await m.view(0)).examples).toEqual([]);
    const [e] = (await m.entries()) as any[];
    expect(e.entry).toEqual({
      lines: [
        'We sailed a bathtub to the moon',
        'and packed a single slice of toast',
        'My sister rowed us with a spoon',
        'until we met a friendly ghost.',
      ],
      bold: ENDS,
    });
    expect(e.prompt).toBe('Lines ending in moon, toast, spoon, and ghost');
    expect(e.examples).toHaveLength(8);
  });

  it('runs as one match a week', async () => {
    const m = await play(game, { day: MONDAY });
    expect(cadenceOf(m.manifest)).toBe('week');
  });

  it('gives everyone the same endings all week', async () => {
    const a = await play(game, { day: MONDAY, player: 'a' });
    const b = await play(game, { day: '2027-01-02', seed: 'other', player: 'b' });
    expect(b.state.endings).toEqual(a.state.endings);
  });

  it('refuses bad poems and copies of examples', async () => {
    const m = await play(game, { day: MONDAY });
    expect(await m.refused(['submit', ['', ...MINE.slice(1)]])).toMatch(/^Line 1/);
    expect(await m.refused(['submit', 7])).toBeTruthy();
    expect(await m.refused(['submit', rhymesAt(0).examples[0]])).toMatch(/example/);
  });

  it('practices on other endings and enters nothing', async () => {
    const m = await play(game, { day: MONDAY, daily: false });
    expect(m.state.endings).not.toEqual(ENDS);
    await m.move(['submit', MINE]);
    expect(m.result?.label).toBe('Practice poem finished');
    expect((await m.view(0)).examples).toHaveLength(8);
    expect(await m.entries()).toEqual([]);
  });

  for (const run of RUNS)
    it(`finishes every week by itself from week ${run[0] + 1}`, async () => {
      for (const i of run) {
        const m = await play(game, { content: rhymesAt(i) });
        await m.autoplay();
        expect(await m.entries()).toHaveLength(1);
      }
    });

  it('finishes by itself when an example matches the spare poem', async () => {
    const m = await play(game, { day: MONDAY });
    const spare = (await m.bot())![1] as string[];
    const copy = spare.map((t, i) => endLine(t, ENDS[i]).text);
    const n = await play(game, { content: { endings: ENDS, examples: [copy] } });
    await n.autoplay();
  });
});
