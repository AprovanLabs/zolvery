import { describe, expect, it } from 'vitest';
import { chance } from '../runtime/chance';
import { DICTIONARY } from './dictionary';
import { sharedWords } from './sharedwords';

describe('sharedWords', () => {
  const words = sharedWords();
  const random = () => chance('1'.padStart(64, '0'));

  it('knows familiar and rarer words in any case', () => {
    expect([words.shortest, words.longest]).toEqual([3, 7]);
    expect(words.has('apple')).toBe(true);
    expect(words.has('APPLE')).toBe(true);
    expect(words.begins('APP')).toBe(true);
    expect(words.has('zzzzz')).toBe(false);
    expect(words.count(5)).toBeGreaterThan(words.common.count(5));
    expect(words.count(7)).toBe(words.common.count(7));
    expect(words.count(7)).toBeGreaterThan(500);
  });

  it('picks familiar words', () => {
    const w = words.pick(5, random());
    expect(w).toHaveLength(5);
    expect(words.common.has(w)).toBe(true);
    expect(words.pick(4, random(), (x) => x.startsWith('b'))[0]).toBe('b');
    expect(words.pick(12, random())).toHaveLength(7);
  });

  it('finds words spelled from letters', () => {
    const found = words.spelled('APPLE');
    expect(found[0]).toBe('apple');
    expect(found).toContain('lap');
    expect(found).not.toContain('peel');
    expect(words.spelled('planet', { most: 3 })).toHaveLength(3);
    expect(words.spelled('planet', { shortest: 6 }).every((w) => w.length === 6)).toBe(true);
  });

  it('carries its license notice', () => {
    expect(DICTIONARY).toContain('Copyright 2000-2026 by Kevin Atkinson');
  });
});
