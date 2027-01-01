// An English dictionary that any game can use without shipping its own.
import type { Random } from '../api';
import { type TieredWords, tieredWords } from './crossword';
import { DICTIONARY } from './dictionary';
import type { WordList } from './words';

export interface SharedWords extends TieredWords {
  /**
   * A familiar word at random with `length` letters, from 3 to 7. `fits`
   * narrows the choice, as in `pick(5, random, (w) => !used.includes(w))`.
   */
  pick(length: number, random: Random, fits?: (word: string) => boolean): string;
  /**
   * Words that `letters` can spell, each letter used once, longest first.
   * Familiar words only unless `all` is set. Stops after `most`, 200 by default.
   */
  spelled(
    letters: string,
    o?: { shortest?: number; longest?: number; most?: number; all?: boolean },
  ): string[];
}

const folded = (list: WordList): WordList => ({
  ...list,
  has: (w) => typeof w === 'string' && list.has(w.toLowerCase()),
  begins: (w) => typeof w === 'string' && list.begins(w.toLowerCase()),
});

const tally = (s: string) => {
  const n = new Array<number>(26).fill(0);
  for (let i = 0; i < s.length; i++) {
    const k = s.charCodeAt(i) - 97;
    if (k >= 0 && k < 26) n[k]++;
  }
  return n;
};

let made: SharedWords | undefined;

/**
 * About 10,000 English words of 3 to 7 letters, in lower case: `const words = sharedWords()`.
 * `has` and `begins` accept any case and rarer words too. `common` holds the
 * familiar ones, which suit answers, hints, and computer players. Words of 6
 * and 7 letters are all familiar.
 */
export function sharedWords(): SharedWords {
  if (made) return made;
  const list = tieredWords(DICTIONARY.slice(DICTIONARY.indexOf('\n') + 1), 3, 5);
  const common = folded(list.common);
  made = {
    ...folded(list),
    common,
    pick(length, random, fits) {
      const n = Math.max(3, Math.min(7, Math.round(length) || 5));
      const count = common.count(n);
      const from = random.int(0, count - 1);
      if (fits)
        for (let i = 0; i < count; i++) {
          const w = common.at(n, (from + i) % count);
          if (fits(w)) return w;
        }
      return common.at(n, from);
    },
    spelled(letters, o = {}) {
      const have = tally(String(letters).toLowerCase());
      const from = o.all ? list : common;
      const most = o.most ?? 200;
      const out: string[] = [];
      const left = new Array<number>(26);
      const top = Math.min(7, letters.length, o.longest ?? 7);
      for (let n = top; n >= Math.max(3, o.shortest ?? 3); n--)
        for (let i = 0, c = from.count(n); i < c; i++) {
          const w = from.at(n, i);
          if (!have[w.charCodeAt(0) - 97]) continue;
          for (let k = 0; k < 26; k++) left[k] = have[k];
          let ok = true;
          for (let j = 0; j < n && ok; j++) ok = --left[w.charCodeAt(j) - 97] >= 0;
          if (!ok) continue;
          if (out.length >= most) return out;
          out.push(w);
        }
      return out;
    },
  };
  return made;
}
