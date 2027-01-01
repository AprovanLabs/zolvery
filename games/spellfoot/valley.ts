// Spellfoot: cross a valley of letters by tracing words from beside the walker.
import { ALL_DIRS, grid, routes, type WordList, wordList } from 'zolvery';

export const WIDE = 6;
export const TALL = 7;
export const SHORTEST = 4;
export const LONGEST = 6;
/** The most words one walk may take. */
export const LIMIT = 30;
/** The character for water in a valley's letters. */
export const POND = '~';

export const valley = grid(TALL, WIDE);
/** The squares touching each square, diagonals included. */
export const NEAR: number[][] = valley.cells.map((i) => valley.neighbors(i, ALL_DIRS));
export const TOP = valley.cells.slice(0, WIDE);

export interface Words {
  common: WordList;
  /** Every accepted word. */
  all: Lexicon;
  has(word: string): boolean;
}

/** Three lines of common words from four letters up, then three of rarer ones. */
export function dictionary(text: string): Words {
  let cut = 0;
  for (let k = SHORTEST; k <= LONGEST; k++) cut = text.indexOf('\n', cut) + 1;
  const common = wordList(text.slice(0, cut), SHORTEST);
  const rare = wordList(text.slice(cut), SHORTEST);
  const has = (w: string) => common.has(w) || rare.has(w);
  return { common, has, all: { has, begins: (w) => common.begins(w) || rare.begins(w) } };
}

export interface Valley {
  /** One letter per square from the top left, or `~` for a pond. */
  letters: string;
  start: number;
  /** Words in the shortest crossing. */
  par: number;
}

export type Path = number[];
type Walked = Pick<Valley, 'letters' | 'start'> & { steps: readonly Path[] };

export const isPond = (letters: string, i: number) => letters[i] === POND;
export const isTop = (i: number) => i < WIDE;
export const endOf = (p: readonly number[]) => p[p.length - 1];

/** Where the walker stands. */
export const walkerAt = (s: Walked) =>
  s.steps.length ? endOf(s.steps[s.steps.length - 1]) : s.start;

export const crossed = (s: Walked) => isTop(walkerAt(s));

export function spell(letters: string, path: readonly number[]): string {
  let w = '';
  for (const i of path) w += letters[i];
  return w;
}

export function problem(words: Words, s: Walked, path: Path): string {
  if (crossed(s)) return 'You have reached the top';
  if (s.steps.length >= LIMIT) return 'That walk is too long. Undo a few words';
  if (!Array.isArray(path) || path.length < SHORTEST) return 'Use at least four letters';
  if (path.length > LONGEST) return 'Use six letters at most';
  for (let k = 0; k < path.length; k++) {
    const i = path[k];
    if (!valley.isCell(i)) return 'There is no such square';
    if (isPond(s.letters, i)) return 'Ponds have no letters';
    if (path.indexOf(i) !== k) return 'Use each square once in a word';
    if (k === 0 && valley.distance(walkerAt(s), i) !== 1) {
      return 'Start on a letter beside your walker';
    }
    if (k > 0 && valley.distance(path[k - 1], i) !== 1) return 'Each letter must touch the last';
  }
  const w = spell(s.letters, path);
  return words.has(w) ? '' : `${w.toUpperCase()} isn't in the word list`;
}

/** What `find` needs of a word list. */
export type Lexicon = Pick<WordList, 'has' | 'begins'>;

/**
 * Finds every word that starts on `from`. `each` hears each path, and may
 * return true to stop. Looks at no more than `work.left` letters. With `to`,
 * finds only words that end there.
 */
export function find(
  list: Lexicon,
  letters: string,
  from: readonly number[],
  each: (path: Path, word: string) => boolean | void,
  work = { left: 1e9 },
  to = -1,
) {
  const path: Path = [];
  const used = new Array<boolean>(valley.size).fill(false);
  let stop = false;
  const go = (i: number, w: string) => {
    if (stop || used[i] || letters[i] === POND || work.left < 0) return;
    const n = w.length + 1;
    if (to >= 0 && valley.distance(i, to) > LONGEST - n) return;
    work.left--;
    const word = w + letters[i];
    const more = n < LONGEST && list.begins(word);
    const whole = n >= SHORTEST && (to < 0 || i === to) && list.has(word);
    if (!more && !whole) return;
    path.push(i);
    used[i] = true;
    if (whole && each(path.slice(), word) === true) stop = true;
    if (more) for (const j of NEAR[i]) go(j, word);
    used[i] = false;
    path.pop();
  };
  for (const i of from) go(i, '');
}

/** One word for each square the walker can reach from `at`. */
export function movesFrom(
  list: Lexicon,
  letters: string,
  at: number,
  work?: { left: number },
): Map<number, Path> {
  const out = new Map<number, Path>();
  find(
    list,
    letters,
    NEAR[at],
    (p) => {
      const to = endOf(p);
      const had = out.get(to);
      if (to !== at && (!had || p.length < had.length)) out.set(to, p);
    },
    work,
  );
  return out;
}

/** The shortest crossing from `from`, or null when none turns up within `limit` letters. */
export function search(
  list: Lexicon,
  letters: string,
  from: number,
  limit = 1e9,
  most = 8,
): Path[] | null {
  const work = { left: limit };
  const came = new Map<number, { from: number; path: Path }>();
  const seen = new Set([from]);
  // Words are found once for each square they start on.
  const by = new Map<number, Path[]>();
  const starting = (i: number) => {
    let got = by.get(i);
    if (!got) {
      const found: Path[] = [];
      find(
        list,
        letters,
        [i],
        (p) => {
          found.push(p);
        },
        work,
      );
      got = found;
      by.set(i, got);
    }
    return got;
  };
  let edge = [from];
  for (let d = 0; d < most && edge.length; d++) {
    const next: number[] = [];
    for (const at of edge) {
      for (const first of NEAR[at]) {
        for (const path of starting(first)) {
          const to = endOf(path);
          if (seen.has(to)) continue;
          seen.add(to);
          came.set(to, { from: at, path });
          if (isTop(to)) {
            const out: Path[] = [];
            for (let i = to; i !== from; ) {
              const c = came.get(i)!;
              out.unshift(c.path);
              i = c.from;
            }
            return out;
          }
          next.push(to);
        }
      }
    }
    // Higher squares first, so a search cut short still tends to arrive.
    edge = next.sort((a, b) => a - b);
  }
  return null;
}

/** How many words each square is from the top, given where each square leads. */
export function distances(leads: readonly (readonly number[])[]) {
  const back: number[][] = valley.fill(() => []);
  leads.forEach((to, i) => {
    for (const j of to) back[j].push(i);
  });
  return routes({ size: valley.size, neighbors: (i) => back[i] }, TOP).steps;
}

const HELP_WORK = 1200;

/** A word from `at` that ends on `to`, everyday ones first. */
function toward(words: Words, letters: string, at: number, to: number): Path | null {
  let got: Path | null = null;
  const take = (p: Path) => {
    got = p;
    return true;
  };
  const from = NEAR[at].slice().sort((a, b) => valley.distance(a, to) - valley.distance(b, to));
  find(words.common, letters, from, take, { left: HELP_WORK }, to);
  if (!got) find(words.all, letters, from, take, { left: HELP_WORK }, to);
  return got;
}

/**
 * Adds the next word toward the top. Off the known route it follows `guide`,
 * the next landing from each square, and otherwise returns to that route.
 */
export function help(
  words: Words,
  s: Walked & { solution: Path[] },
  guide: readonly number[] = [],
): Path[] {
  const { steps, solution } = s;
  const stops = [s.start, ...solution.slice(0, -1).map(endOf)];
  const at = walkerAt(s);
  const k = stops.indexOf(at);
  if (!crossed(s) && steps.length < LIMIT) {
    if (k >= 0) return [...steps, solution[k]];
    const to = guide[at] ?? -1;
    const on = to >= 0 ? toward(words, s.letters, at, to) : null;
    if (on) return [...steps, on];
  }
  // Go back to the latest square on the known route that still keeps par.
  let keep = Math.min(steps.length, solution.length - 1);
  while (
    (keep > 0 && stops.indexOf(endOf(steps[keep - 1])) < 0) ||
    stops.indexOf(endOf(steps[keep - 1])) < keep
  )
    keep--;
  const back = steps.slice(0, keep);
  return [...back, solution[stops.indexOf(walkerAt({ ...s, steps: back }))]];
}

/**
 * Every way to spell `word` from beside the walker, for players who type.
 * The highest landing comes first.
 */
export function trace(s: Walked, word: string, most = 12): Path[] {
  const out: Path[] = [];
  if (!word.length || word.length > LONGEST) return out;
  const path: Path = [];
  let left = 3000;
  const go = (i: number) => {
    if (--left < 0 || s.letters[i] !== word[path.length] || path.includes(i)) return;
    path.push(i);
    if (path.length === word.length) out.push(path.slice());
    else for (const j of NEAR[i]) go(j);
    path.pop();
  };
  for (const i of NEAR[walkerAt(s)]) go(i);
  out.sort((a, b) => endOf(a) - endOf(b));
  // One path per landing is all a player needs to choose among.
  const seen = new Set<number>();
  return out
    .filter((p) => {
      const to = endOf(p);
      if (seen.has(to)) return false;
      seen.add(to);
      return true;
    })
    .slice(0, most);
}

const CODE = '0123456789abcdefghijklmnopqrstuvwxyzABCDEF';
export const encode = (p: readonly number[]) => p.map((i) => CODE[i]).join('');
export const decode = (t: string) => t.split('').map((c) => CODE.indexOf(c));

const SHAPE = `A valley is ${valley.size} letters with ~ for ponds, then the starting square, then an optional route`;

/** Writes a valley. A guide gives the next landing from each square, for hints. */
export function write(
  letters: string,
  start: number,
  route: readonly Path[],
  guide?: readonly number[],
) {
  const parts = [letters, encode([start]), ...route.map(encode)];
  if (guide)
    parts.push(
      POND +
        guide
          .slice(WIDE)
          .map((i) => (i < 0 ? '.' : CODE[i]))
          .join(''),
    );
  return parts.join(' ');
}

const readGuide = (t: string | undefined) =>
  t ? [...TOP.map(() => -1), ...decode(t.slice(1))] : [];

/** Reads "<letters> <start> [path...] [~guide]". Squares are written as 0-9, a-z, A-F. */
export function parse(
  words: Words,
  text: string,
): { valley: Valley; route: Path[]; guide: number[] } {
  const [raw = '', from = '', ...rest] = text.split(/\s+/);
  const letters = raw.toLowerCase();
  if (letters.length !== valley.size || !/^[a-z~]+$/.test(letters) || from.length !== 1) {
    throw new Error(SHAPE);
  }
  const start = decode(from)[0];
  if (!valley.isCell(start) || isTop(start) || isPond(letters, start)) {
    throw new Error('The walker starts on a letter below the top row');
  }
  const last = rest[rest.length - 1];
  const guide = last?.startsWith(POND) ? readGuide(rest.pop()) : [];
  if (guide.length && (guide.length !== valley.size || !rest.length)) throw new Error(SHAPE);
  if (rest.length > LIMIT) throw new Error(`A route has ${LIMIT} words at most`);
  const route: Path[] = [];
  for (const t of rest) {
    const p = decode(t);
    const why = problem(words, { letters, start, steps: route }, p);
    if (why) throw new Error(why);
    route.push(p);
  }
  if (route.length && !crossed({ letters, start, steps: route })) {
    throw new Error('That route stops short of the top row');
  }
  return { valley: { letters, start, par: route.length }, route, guide };
}

/** Reads valleys and remembers their routes, looking them up again for the bot. */
export function solver(words: Words, bank: string) {
  const known = new WeakMap<Valley, Path[]>();
  const guess = (v: Valley) => search(words.common, v.letters, v.start, 6000, 8);
  const read = (text: string): Valley => {
    const { valley: v, route } = parse(words, text);
    const found = route.length ? route : guess(v);
    if (!found) throw new Error('No everyday words cross that valley. Add a route');
    v.par = found.length;
    known.set(v, found);
    return v;
  };
  /** What the bank holds after a valley's letters and start. */
  const stored = (v: Pick<Valley, 'letters' | 'start'>) => {
    const key = `${write(v.letters, v.start, [])} `;
    const at = bank.startsWith(key) ? 0 : bank.indexOf(`\n${key}`) + 1;
    if (at <= 0 && !bank.startsWith(key)) return null;
    const end = bank.indexOf('\n', at);
    return bank.slice(at + key.length, end < 0 ? undefined : end).split(' ');
  };
  const solve = (v: Valley): Path[] | null => {
    const had = known.get(v);
    if (had) return had;
    const got = stored(v);
    return got ? got.filter((t) => !t.startsWith(POND)).map(decode) : guess(v);
  };
  const hint = (s: Walked & { solution: Path[] }) =>
    help(words, s, readGuide(stored(s)?.find((t) => t.startsWith(POND))));
  return { read, solve, hint };
}
