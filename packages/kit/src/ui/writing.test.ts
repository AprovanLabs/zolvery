import { describe, expect, it } from 'vitest';
import { countWords, endLine, readText, textProblem, unendLine } from '../play/submissions';
import {
  boxOf,
  cleanOf,
  type Drafts,
  draftFor,
  faults,
  keepFor,
  liveFault,
  markOf,
  nextBlank,
  settle,
  starterAt,
  toggleMark,
  typedOf,
} from './writing';

describe('written entries', () => {
  it('counts words and keeps lines when asked', () => {
    const l = { fewest: 2, words: 6, lines: 2 };
    expect(countWords('  one\ntwo ')).toBe(2);
    expect(textProblem('one', l)).toBe('Use at least 2 words');
    expect(textProblem('a\nb\nc', l)).toBe('Use 2 lines or fewer');
    expect(readText(' one  two \r\n\n three ', l)).toBe('one two\nthree');
    expect(readText('one\ntwo')).toBe('one two');
  });

  it('puts punctuation after a fixed ending', () => {
    expect(endLine('I saw the?', 'moon').text).toBe('I saw the moon?');
    expect(endLine('I saw the moon!', 'moon')).toMatchObject({
      lead: 'I saw the',
      doubled: true,
      text: 'I saw the moon!',
    });
    expect(endLine('She said "hello."', 'moon').text).toBe('She said "hello moon."');
    expect(endLine('a half-', 'moon').text).toBe('a half-moon');
    for (const t of ['I saw the?', 'She said "hello."', 'Look at (', 'a half-'])
      expect(endLine(unendLine(endLine(t, 'moon').text, 'moon')!, 'moon').text).toBe(
        endLine(t, 'moon').text,
      );
  });

  it('settles and toggles marks', () => {
    const r = { limits: {}, ending: 'moon', marks: true };
    const b = boxOf('I saw the moon?', r);
    expect(b).toEqual({ t: 'I saw the', m: '?' });
    expect(typedOf(b)).toBe('I saw the?');
    expect(settle(b, 'moon')).toBe(b);
    expect(markOf(toggleMark(b, 'moon', '!'), 'moon')).toBe('!');
    expect(toggleMark(b, 'moon', '?').m).toBe('');
    expect(cleanOf([b], [r])).toEqual(['I saw the?']);
    expect(faults(['??'], [r])[0]).toMatchObject({ at: 0, unfinished: true });
  });

  it('holds back unfinished text while the writer is at it', () => {
    const r = {
      limits: { fewest: 2, words: 3 },
      check: (t: string) => (t.includes('cat') ? 'No cats' : null),
    };
    const say = (texts: string[], here: number) =>
      liveFault(
        texts,
        faults(texts, [r, r], () => 'Too alike', true),
        here,
      )?.why ?? null;
    expect(say(['one', ''], 0)).toBeNull();
    expect(say(['cat', ''], 0)).toBe('No cats');
    expect(say(['one', 'a b'], 0)).toBeNull();
    expect(say(['one', 'a b'], 1)).toBe('Use at least 2 words');
    expect(say(['a b c d', ''], 1)).toBe('Use 3 words or fewer');
    expect(say(['a b', 'a b'], 1)).toBe('Too alike');
    expect(faults(['cat'], [r])[0].why).toBe('Use at least 2 words');
  });

  it('finds boxes and keeps a few drafts', () => {
    expect(starterAt(['mine', ''], ['given'])).toBe(1);
    expect(starterAt(['', 'given'], ['given'])).toBe(1);
    expect(starterAt(['mine'], ['given'])).toBe(-1);
    expect(nextBlank(['', 'a', 'b'], 2)).toBe(0);
    expect(nextBlank(['a'], 0)).toBe(-1);
    let all: Drafts = [];
    for (let i = 0; i < 9; i++) all = keepFor(all, String(i), [{ t: `${i}`, m: '' }]);
    expect(all).toHaveLength(6);
    expect(draftFor(all, '8')?.[0].t).toBe('8');
    expect(draftFor(all, '0')).toBeUndefined();
  });
});
