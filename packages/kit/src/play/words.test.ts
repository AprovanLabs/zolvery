import { describe, expect, it } from 'vitest';
import { wordList } from './words';

describe('wordList', () => {
  it('reads loose and packed lists alike', () => {
    for (const w of [
      wordList('Wolf, cat\ndog  bear\ncat'),
      wordList('catdog\nbearwolf\n', 3),
      wordList('catdog\nbearwolf', 3),
    ]) {
      expect([w.shortest, w.longest]).toEqual([3, 4]);
      expect(w.has('cat') && w.has('wolf')).toBe(true);
      expect(w.has('cow') || w.has('atd') || w.has('ox') || w.has('')).toBe(false);
      expect(w.begins('be') && w.begins('dog')).toBe(true);
      expect(w.begins('x') || w.begins('wolves')).toBe(false);
      expect(w.count(3)).toBe(2);
      expect(w.count(9)).toBe(0);
      expect(w.at(4, 1)).toBe('wolf');
      expect(w.all(4)).toEqual(['bear', 'wolf']);
    }
  });

  it('handles gaps and empty lists', () => {
    const w = wordList('ox horse');
    expect(w.count(3)).toBe(0);
    expect(w.has('cat')).toBe(false);
    expect(w.begins('hor')).toBe(true);
    const none = wordList(' ');
    expect([none.shortest, none.longest, none.has('a'), none.begins('a')]).toEqual([
      0,
      0,
      false,
      false,
    ]);
  });
});
