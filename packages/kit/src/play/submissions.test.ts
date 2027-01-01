import { describe, expect, it } from 'vitest';
import { togetherResult } from './party';
import type { Ballot } from './roles';
import {
  cleanText,
  editDistance,
  entriesSeen,
  foldText,
  groupEntries,
  nearWord,
  readText,
  sameWord,
  sharesRoot,
  submitEntry,
  textProblem,
} from './submissions';

const of = <T>(...votes: T[]): Ballot<T>[] => votes.map((vote, seat) => ({ seat, vote }));

describe('submissions', () => {
  it('collects one entry per seat', () => {
    const e: Ballot<string>[] = [];
    expect(submitEntry(e, 0, 'a', [0, 2])).toBe(false);
    expect(() => submitEntry(e, 0, 'b', [0, 2])).toThrow(/already/);
    expect(() => submitEntry(e, 1, 'b', [0, 2])).toThrow(/submitting/);
    expect(submitEntry(e, 2, 'c', [0, 2])).toBe(true);
  });

  it('shows only what a viewer may see', () => {
    const e = of('a', 'b');
    expect(entriesSeen(e, 3, 1)).toEqual({
      ready: [true, true, false],
      entries: [null, 'b', null],
    });
    expect(entriesSeen(e, 2, 1, { shared: () => true }).entries).toEqual(['a', 'b']);
    expect(entriesSeen(e, 2, 1, { open: true }).entries).toEqual(['a', 'b']);
    expect(entriesSeen(e, 2, null, { open: true }).entries).toEqual([null, null]);
    expect(entriesSeen(e, 2, null, { open: true, watchers: true }).entries).toEqual(['a', 'b']);
  });

  it('groups matching entries', () => {
    expect(groupEntries(of('sun', 'Cat', 'cats'))).toEqual([
      { entry: 'Cat', seats: [1, 2] },
      { entry: 'sun', seats: [0] },
    ]);
    expect(groupEntries(of(1, 2, 1))[0].seats).toEqual([0, 2]);
    expect(groupEntries(of(1, 2), (a, b) => Math.abs(a - b) < 2)).toHaveLength(1);
  });

  it('ends cooperative games', () => {
    expect(togetherResult(2, 5, 4)).toEqual({
      winners: [0, 1],
      label: 'Won together with 5 points',
      coop: 'won',
    });
    expect(togetherResult(2, 3, 4)).toEqual({
      winners: [],
      label: '3 of 4 points needed',
      coop: 'lost',
    });
    expect(togetherResult(3, 1)).toEqual({ winners: [], label: '1 point', coop: 'done' });
  });
});

describe('written text', () => {
  const one = { words: 1, noun: 'clue', shortest: 2 };
  it('tidies and accepts ordinary text', () => {
    expect(cleanText('  don’t   stop ')).toBe("don't stop");
    expect(readText(' Café ', one)).toBe('Café');
    expect(textProblem('t-shirt', one)).toBeNull();
    expect(textProblem('A therapist, 2 glasses of grapes!')).toBeNull();
    expect(textProblem('scunthorpe', one)).toBeNull();
  });
  it('refuses the rest', () => {
    expect(textProblem(4, one)).toMatch(/one word/);
    expect(textProblem('  ', one)).toMatch(/one word/);
    expect(textProblem('two words', one)).toMatch(/just one/);
    expect(textProblem('r2d2', one)).toMatch(/letters/);
    expect(textProblem('<b>', one)).toMatch(/letters/);
    expect(textProblem('x', one)).toMatch(/at least 2/);
    expect(textProblem('x'.repeat(21), one)).toMatch(/20 characters/);
    expect(textProblem('x'.repeat(500), { longest: 900 })).toMatch(/200/);
    expect(textProblem('see example.com')).toMatch(/links/);
    expect(textProblem('call 555 123 4567')).toMatch(/numbers/);
    expect(textProblem('zero\u200bwidth')).toBeTruthy();
    expect(textProblem('fuuuck', one)).toMatch(/different clue/);
    expect(textProblem('what, shit!')).toMatch(/different answer/);
    expect(textProblem('bastard', one)).toMatch(/different clue/);
  });
});

describe('matching words', () => {
  it('ignores case, plurals, and spelling', () => {
    expect(foldText('Crème  Brûlée!')).toBe('creme brulee');
    for (const [a, b] of [
      ['Dog', 'dogs'],
      ['berry', 'berries'],
      ['box', 'boxes'],
      ['potato', 'potatoes'],
      ['shoe', 'shoes'],
      ['mouse', 'mice'],
      ['cookie', 'cookies'],
      ['colour', 'color'],
      ['ice cream', 'icecream'],
      ['the moon', 'Moon'],
    ])
      expect(sameWord(a, b), a).toBe(true);
    expect(sameWord('news', 'new')).toBe(false);
    expect(sameWord('cat', 'car')).toBe(false);
  });
  it('finds shared roots', () => {
    for (const [a, b] of [
      ['swim', 'swimmer'],
      ['run', 'running'],
      ['bake', 'baker'],
      ['sun', 'sunshine'],
      ['sun', 'sunny'],
      ['happy', 'happiness'],
      ['fire', 'fireplace'],
    ])
      expect(sharesRoot(a, b), b).toBe(true);
    expect(sharesRoot('cat', 'category')).toBe(false);
    expect(sharesRoot('tree', 'leaf')).toBe(false);
  });
  it('forgives small typos', () => {
    expect(editDistance('form', 'from')).toBe(1);
    expect(editDistance('abc', 'xyz', 1)).toBe(2);
    expect(nearWord('elephnat', 'elephant')).toBe(true);
    expect(nearWord('cta', 'cat')).toBe(false);
    expect(nearWord('apollo 11', 'apollo 12')).toBe(false);
  });
});
