import { describe, expect, it } from 'vitest';
import { play } from 'zolvery/test';
import { game } from './game';
import { indexFor, readRhymes, rhymeCount, rhymesAt, rhymesFor } from './rhymes';
import {
  advice,
  compose,
  decompose,
  idea,
  ideaCount,
  lineProblem,
  lineText,
  nudge,
  poemProblem,
  settle,
  toggleMark,
  typedOf,
} from './verse';

const MONDAY = '2026-12-28';
const ENDS = ['moon', 'toast', 'spoon', 'ghost'];
const MINE = [
  'We sailed a bathtub to the',
  'and packed a single slice of',
  'My sister rowed us with a',
  'until we met a friendly.',
];
const line = (t: string, e = 'moon') => lineText(compose(t, e));

describe('lines', () => {
  it('puts the ending after the words', () => {
    expect(line('  I saw   the ')).toBe('I saw the moon');
    expect(line('Under a half-')).toBe('Under a half-moon');
    expect(line('And then --')).toBe('And then -- moon');
  });

  it('moves closing punctuation after the ending', () => {
    expect(line('Where is the?')).toBe('Where is the moon?');
    expect(line('Look at the !')).toBe('Look at the moon!');
    expect(line('She said, "Pass the."')).toBe('She said, "Pass the moon."');
    expect(line('She whispered "')).toBe('She whispered "moon');
    expect(line('She whispered “!”')).toBe('She whispered "moon!"');
    expect(line('Up there (the)')).toBe('Up there (the moon)');
    expect(line('and goodnight, dear."')).toBe('and goodnight, dear moon."');
    expect(line("Home of the wolves'")).toBe("Home of the wolves' moon");
  });

  it('keeps one ending when it was typed too', () => {
    expect(line('I saw the Moon.')).toBe('I saw the moon.');
    expect(line('She said "moon!"')).toBe('She said "moon!"');
    expect(line('A long honey')).toBe('A long honey moon');
    expect(line('Our honeymoon')).toBe('Our honeymoon moon');
    expect(line('moon')).toBe('moon moon');
  });

  it('reads a finished line back', () => {
    for (const t of ['I saw the?', 'Half-', 'She said "!"', 'Oh (dear)'])
      expect(line(decompose(line(t), 'moon')!)).toBe(line(t));
    expect(decompose('I saw the sun', 'moon')).toBeNull();
  });

  it('settles drafts and toggles marks', () => {
    const d = settle({ text: 'Where is the moon?', mark: '' }, 'moon');
    expect(d).toEqual({ text: 'Where is the', mark: '?' });
    expect(toggleMark(d, 'moon', '?').mark).toBe('');
    expect(toggleMark(d, 'moon', '!').mark).toBe('!');
    expect(toggleMark({ text: '"Oh dear', mark: '."' }, 'moon', '!').mark).toBe('!"');
    expect(typedOf({ text: ' ', mark: '.' })).toBe('');
    const open = settle({ text: 'She said "moon!"', mark: '' }, 'moon');
    expect(line(typedOf(open))).toBe('She said "moon!"');
  });
});

describe('checks', () => {
  it('refuses unfit lines', () => {
    expect(lineProblem('', 'moon')).toMatch(/before "moon"/);
    expect(lineProblem('...', 'moon')).toMatch(/before/);
    expect(lineProblem(4, 'moon')).toBeTruthy();
    expect(lineProblem('see www.example.com for the', 'moon')).toMatch(/links/);
    expect(lineProblem('follow @someone to the', 'moon')).toMatch(/handles/);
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
    expect(advice(MINE, ENDS, 'ABAB', 3)).toContain('All four');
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

  it('cycles through ideas', () => {
    expect(idea(ideaCount)).toBe(idea(0));
    expect(new Set(Array.from({ length: ideaCount }, (_, i) => idea(i))).size).toBe(ideaCount);
  });
});

describe('content', () => {
  it('has a year of valid sets with four examples each', () => {
    expect(rhymeCount).toBeGreaterThanOrEqual(52);
    const seen = new Set<string>();
    for (let i = 0; i < rhymeCount; i++) {
      const r = rhymesAt(i);
      expect(readRhymes(r)).toEqual(r);
      expect(r.examples.length).toBeGreaterThanOrEqual(4);
      expect(['ABAB', 'AABB', 'ABBA']).toContain(r.scheme);
      const key = [...r.endings].sort().join();
      expect(seen.has(key)).toBe(false);
      seen.add(key);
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
    expect(m.result?.label).toBe('Poem entered');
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
    expect(e.examples).toHaveLength(4);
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
    expect((await m.view(0)).examples).toHaveLength(4);
    expect(await m.entries()).toEqual([]);
  });

  it('finishes every week by itself', async () => {
    for (let i = 0; i < rhymeCount; i++) {
      const m = await play(game, { content: rhymesAt(i) });
      await m.autoplay();
      expect(await m.entries()).toHaveLength(1);
    }
    const m = await play(game, { day: MONDAY });
    const spare = (await m.bot())![1] as string[];
    const copy = spare.map((t, i) => line(t, ENDS[i]));
    const n = await play(game, { content: { endings: ENDS, examples: [copy] } });
    await n.autoplay();
  });
});
