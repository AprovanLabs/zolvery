// Word lists for word games. The rules load afresh on every move, so a packed
// list is searched in place and never split into thousands of strings.

export interface WordList {
  /** The length of the shortest word, or 0 for an empty list. */
  readonly shortest: number;
  /** The length of the longest word, or 0 for an empty list. */
  readonly longest: number;
  /** Whether `word` is in the list. */
  has(word: string): boolean;
  /** Whether any word starts with `start`. */
  begins(start: string): boolean;
  /** How many words have `length` letters. */
  count(length: number): number;
  /** The `i`th word of that length, in alphabetical order. */
  at(length: number, i: number): string;
  /** Every word of that length. Slow for thousands of words. */
  all(length: number): string[];
}

function pack(text: string): [string, number] {
  const words = text
    .toLowerCase()
    .split(/[\s,]+/)
    .filter(Boolean)
    .sort();
  let lo = Infinity;
  let hi = 0;
  const lines: string[] = [];
  for (let i = 0; i < words.length; i++) {
    const w = words[i];
    if (w === words[i - 1]) continue;
    const n = w.length;
    lines[n] = (lines[n] ?? '') + w;
    if (n < lo) lo = n;
    if (n > hi) hi = n;
  }
  if (!hi) return ['', 0];
  let out = '';
  for (let n = lo; n <= hi; n++) out += `${lines[n] ?? ''}\n`;
  return [out, lo];
}

/**
 * A list of words to look up: `const words = wordList(text)`. `text` holds
 * words in any order, split by spaces, commas, or new lines, and lookups are
 * in lower case. For thousands of words, pass `shortest` and pack the text:
 * one line per length from `shortest` up, each holding its sorted words run
 * together, like `wordList('catdog\nbearwolf\n', 3)`.
 */
export function wordList(text: string, shortest?: number): WordList {
  let body = text;
  let first = shortest ?? 0;
  // Where each length's line starts, and one more for the end.
  let spans: number[] | null = null;
  let ends: number[] = [];
  const load = () => {
    if (spans) return spans;
    if (shortest === undefined) [body, first] = pack(text);
    spans = [];
    ends = [];
    for (let from = 0; from < body.length; ) {
      let to = body.indexOf('\n', from);
      if (to < 0) to = body.length;
      spans.push(from);
      ends.push(to);
      from = to + 1;
    }
    while (ends.length && ends[ends.length - 1] === spans[ends.length - 1]) {
      spans.pop();
      ends.pop();
    }
    return spans;
  };
  const count = (n: number) => {
    const s = load();
    const k = n - first;
    return n > 0 && k >= 0 && k < s.length ? Math.floor((ends[k] - s[k]) / n) : 0;
  };
  const at = (n: number, i: number) => {
    const from = load()[n - first] + i * n;
    return body.slice(from, from + n);
  };
  /** The first word of length `n` that doesn't sort before `key`. */
  const seek = (n: number, key: string, cut: number) => {
    const from = load()[n - first];
    let lo = 0;
    let hi = count(n);
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      const p = from + mid * n;
      if (body.slice(p, p + cut) < key) lo = mid + 1;
      else hi = mid;
    }
    return lo;
  };
  const longest = () => (load().length ? first + load().length - 1 : 0);
  return {
    get shortest() {
      return load().length ? first : 0;
    },
    get longest() {
      return longest();
    },
    has(word) {
      if (typeof word !== 'string') return false;
      const n = word.length;
      const c = count(n);
      if (!c) return false;
      const i = seek(n, word, n);
      return i < c && at(n, i) === word;
    },
    begins(start) {
      const top = longest();
      for (let n = Math.max(first, start.length); n <= top; n++) {
        const c = count(n);
        if (!c) continue;
        const i = seek(n, start, start.length);
        if (i < c && at(n, i).startsWith(start)) return true;
      }
      return false;
    },
    count,
    at,
    all(n) {
      const out: string[] = [];
      for (let i = 0, c = count(n); i < c; i++) out.push(at(n, i));
      return out;
    },
  };
}
