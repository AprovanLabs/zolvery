// Word ladders: each rung changes one letter of the word before it.

export const SHORTEST = 3;
export const LONGEST = 5;
/** The most rungs a player may climb. */
export const MOST = 30;
/** The longest ladder a puzzle may ask for. */
export const DEEPEST = 10;

export interface Puzzle {
  from: string;
  to: string;
  /** Steps in the ladder the puzzle was made with. */
  par: number;
}

export interface Words {
  has(word: string): boolean;
  /** Words one letter away, common ones first. */
  near(word: string, all?: boolean): string[];
}

const ABC = 'abcdefghijklmnopqrstuvwxyz';

/**
 * Reads six lines of sorted words run together: common words of three, four,
 * and five letters, then rarer ones. The rules load afresh on every move, so
 * lookups read the text directly.
 */
export function dictionary(text: string): Words {
  const spans: number[] = [0];
  for (let k = 0; k < 6; k++) spans.push(text.indexOf('\n', spans[k]) + 1);
  const find = (word: string, k: number) => {
    const n = word.length;
    const from = spans[k];
    let lo = 0;
    let hi = (spans[k + 1] - 1 - from) / n - 1;
    while (lo <= hi) {
      const mid = (lo + hi) >> 1;
      const at = from + mid * n;
      const w = text.slice(at, at + n);
      if (w === word) return true;
      if (w < word) lo = mid + 1;
      else hi = mid - 1;
    }
    return false;
  };
  const fits = (n: number) => n >= SHORTEST && n <= LONGEST;
  const memo: Record<string, string[]> = {};
  const around = (word: string, k: number) => {
    const key = word + k;
    if (memo[key]) return memo[key];
    const out: string[] = [];
    for (let i = 0; i < word.length; i++) {
      const a = word.slice(0, i);
      const b = word.slice(i + 1);
      for (let c = 0; c < 26; c++) {
        if (ABC[c] === word[i]) continue;
        const w = a + ABC[c] + b;
        if (find(w, k)) out.push(w);
      }
    }
    memo[key] = out;
    return out;
  };
  return {
    has: (w) => fits(w.length) && (find(w, w.length - 3) || find(w, w.length)),
    near: (w, all) =>
      all ? around(w, w.length - 3).concat(around(w, w.length)) : around(w, w.length - 3),
  };
}

/** How many letters differ. */
export function apart(a: string, b: string): number {
  let d = 0;
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) d++;
  return d;
}

/**
 * The shortest way from `from` to `to`, without `from`, searching from both
 * ends. Null when there is none within `limit` words looked at.
 */
export function search(
  words: Words,
  from: string,
  to: string,
  { all = false, limit = 120, avoid = [] as readonly string[] } = {},
): string[] | null {
  if (from === to) return [];
  if (apart(from, to) === 1) return [to];
  const back: Record<string, string> = { [from]: '' };
  const fore: Record<string, string> = { [to]: '' };
  const skip: Record<string, true> = {};
  for (const w of avoid) skip[w] = true;
  let a = [from];
  let b = [to];
  let left = limit;
  const join = (w: string) => {
    const out: string[] = [];
    for (let x = w; x !== from; x = back[x]) out.unshift(x);
    for (let x = fore[w]; x; x = fore[x]) out.push(x);
    return out;
  };
  for (let depth = 0; depth < DEEPEST && a.length && b.length; depth++) {
    const forward = a.length <= b.length;
    const [side, mine, theirs] = forward ? [a, back, fore] : [b, fore, back];
    const next: string[] = [];
    for (const w of side) {
      if (--left < 0) return null;
      for (const x of words.near(w, all)) {
        if (theirs[x] !== undefined) {
          mine[x] = w;
          return join(x);
        }
        if (mine[x] === undefined && !skip[x]) {
          mine[x] = w;
          next.push(x);
        }
      }
    }
    if (forward) a = next;
    else b = next;
  }
  return null;
}

/** A way through common words when one is about as short. */
export function route(words: Words, from: string, to: string, avoid: readonly string[] = []) {
  const easy = search(words, from, to, { avoid });
  if (easy && easy.length <= apart(from, to) + 1) return easy;
  const any = search(words, from, to, { all: true, avoid, limit: 80 });
  if (easy && (!any || easy.length <= any.length + 1)) return easy;
  return any;
}

const SHAPE = 'A ladder is two words of the same length, like "cold warm", or every rung of it';

/** Reads "cold warm" or a whole ladder, "cold cord card ward warm". */
export function parse(words: Words, text: string): string[] {
  const list = text
    .toLowerCase()
    .split(/[\s,>-]+/)
    .filter(Boolean);
  const n = list[0]?.length ?? 0;
  if (list.length < 2 || list.length > DEEPEST + 1 || n < SHORTEST || n > LONGEST) {
    throw new Error(`${SHAPE}, with three to five letters`);
  }
  for (const w of list) {
    if (w.length !== n) throw new Error(SHAPE);
    if (!words.has(w)) throw new Error(`${w.toUpperCase()} isn't in the word list`);
  }
  if (new Set(list).size < list.length) throw new Error('A ladder uses each word once');
  if (list.length === 2) {
    const way = route(words, list[0], list[1]);
    if (!way) throw new Error(`No short ladder joins ${list[0]} and ${list[1]}. Give every rung`);
    return [list[0], ...way];
  }
  for (let i = 1; i < list.length; i++) {
    if (apart(list[i - 1], list[i]) !== 1) {
      throw new Error(`${list[i]} must change one letter of ${list[i - 1]}`);
    }
  }
  return list;
}

type Played = Puzzle & { steps: readonly string[] };

export const top = (s: Played) => (s.steps.length ? s.steps[s.steps.length - 1] : s.from);
export const done = (s: Played) => top(s) === s.to;

export function problem(words: Words, s: Played, step: string): string {
  const now = top(s);
  if (done(s)) return 'The ladder is finished';
  if (s.steps.length >= MOST) return 'That ladder is too long. Undo a few words';
  if (typeof step !== 'string' || step.length !== now.length || !/^[a-z]+$/.test(step)) {
    return `Enter a word of ${now.length} letters`;
  }
  const d = apart(now, step);
  if (d === 0) return 'Change one letter';
  if (d > 1) return `Change only one letter of ${now.toUpperCase()}`;
  if (step === s.from || s.steps.includes(step)) {
    return `${step.toUpperCase()} is already on the ladder`;
  }
  return words.has(step) ? '' : `${step.toUpperCase()} isn't in the word list`;
}

/** Adds a rung from where the player is, or goes back to the known ladder. */
export function help(words: Words, s: Played & { solution: string[] }): string[] {
  const now = top(s);
  const k = s.steps.length;
  if (apart(now, s.to) === 1 && k < MOST) return [...s.steps, s.to];
  const on = s.solution.indexOf(now);
  const rest = s.solution.slice(on + 1);
  if (on >= 0 && k + rest.length <= MOST && !rest.some((w) => s.steps.includes(w))) {
    return [...s.steps, rest[0]];
  }
  if (k > 0 && k < MOST - 1) {
    const way = search(words, now, s.to, { avoid: [s.from, ...s.steps], limit: 60 });
    if (way && way.length <= s.par + 1 && k + way.length <= MOST) return [...s.steps, way[0]];
  }
  let same = 0;
  while (same < k && s.steps[same] === s.solution[same]) same++;
  return s.solution.slice(0, same + 1);
}
