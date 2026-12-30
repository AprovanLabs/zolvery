import type { Random } from 'zolvery';
import { DIRS, locateAll, type Span, shapeOf } from './search';
import list from './themes.txt';

export type Level = 'easy' | 'medium' | 'hard';

/** Grid size, number of words, and how many of the eight directions are used. */
export const LEVELS: Record<Level, { size: number; words: number; dirs: number }> = {
  easy: { size: 8, words: 6, dirs: 4 },
  medium: { size: 10, words: 8, dirs: 8 },
  hard: { size: 12, words: 12, dirs: 8 },
};

export interface Puzzle {
  theme: string;
  size: number;
  grid: string;
  words: string[];
  spans: Span[];
}

// Letters roughly as often as English uses them.
const FILL =
  'eeeeeeeeeeeetttttttttaaaaaaaaoooooooiiiiiiinnnnnnnsssssshhhhhrrrrrrddddllllcccuuummmwwffggyyppbvkjxqz';
// Strings the filler letters must not spell.
const RUDE = [
  'fuck',
  'shit',
  'cunt',
  'cock',
  'dick',
  'piss',
  'twat',
  'slut',
  'whore',
  'rape',
  'nazi',
  'fag',
  'kkk',
  'cum',
  'tit',
  'ass',
  'sex',
  'nig',
  'kike',
  'spic',
  'porn',
  'anal',
  'jizz',
  'wank',
];

export function themes(): { theme: string; words: string[] }[] {
  return list
    .trim()
    .split('\n')
    .map((line) => {
      const [theme, words] = line.split(': ');
      return { theme, words: words.split(' ') };
    });
}

const back = (w: string) => w.split('').reverse().join('');
/** Whether one word hides inside the other, read either way. */
const overlaps = (a: string, b: string) =>
  a.includes(b) || b.includes(a) || back(a).includes(b) || back(b).includes(a);

function choose(pool: string[], count: number, size: number, random: Random): string[] {
  const out: string[] = [];
  for (const w of random.shuffle(pool)) {
    if (out.length === count) break;
    if (w.length <= size && !out.some((o) => overlaps(o, w))) out.push(w);
  }
  return out.sort((a, b) => b.length - a.length);
}

function lay(words: string[], size: number, dirs: number, random: Random) {
  const cells = Array<string>(size * size).fill('');
  const spans: Span[] = [];
  for (const w of words) {
    let best: Span | null = null;
    let top = -1;
    for (let t = 0; t < 60 && (t < 10 || !best); t++) {
      const [dr, dc] = DIRS[random.int(0, dirs - 1)];
      const n = w.length - 1;
      // Start only where the whole word fits.
      const r = random.int(dr < 0 ? n : 0, size - 1 - (dr > 0 ? n : 0));
      const c = random.int(dc < 0 ? n : 0, size - 1 - (dc > 0 ? n : 0));
      const a = r * size + c;
      const step = dr * size + dc;
      let shared = 0;
      let k = 0;
      for (; k <= n; k++) {
        const at = cells[a + k * step];
        if (at === w[k]) shared++;
        else if (at) break;
      }
      if (k <= n) continue;
      // A crossing now and then keeps the grid lively.
      const score = (shared ? 2 : 0) + random.int(0, 4);
      if (score > top) {
        top = score;
        best = [a, a + n * step];
      }
    }
    if (!best) return null;
    shapeOf(size)
      .line(best[0], best[1])!
      .forEach((c, k) => {
        cells[c] = w[k];
      });
    spans.push(best);
  }
  return { cells, spans };
}

/** Replaces filler letters until no word repeats and nothing rude appears. */
function fill(cells: string[], words: string[], size: number, random: Random): string | null {
  const letter = () => FILL[random.int(0, FILL.length - 1)];
  const out = cells.map((c) => c || letter());
  const all = [...words, ...RUDE];
  for (let round = 0; round < 12; round++) {
    const grid = out.join('');
    let clean = true;
    const found = locateAll(grid, size, all);
    for (let i = 0; i < all.length; i++) {
      const hidden = i < words.length;
      if (found[i].length <= (hidden ? 1 : 0)) continue;
      let fixed = false;
      for (const [a, b] of found[i]) {
        const free = shapeOf(size)
          .line(a, b)!
          .filter((c) => !cells[c]);
        if (!free.length) continue;
        out[free[random.int(0, free.length - 1)]] = letter();
        fixed = true;
        clean = false;
      }
      if (hidden && !fixed) return null;
    }
    if (clean) return grid;
  }
  return null;
}

export function make(level: Level, random: Random): Puzzle {
  const { size, words: count, dirs } = LEVELS[level];
  const lines = list.trim().split('\n');
  const [theme, pool] = random.pick(lines).split(': ');
  for (let t = 0; t < 20; t++) {
    const words = choose(pool.split(' '), count, size, random);
    const laid = lay(words, size, dirs, random);
    const grid = laid && fill(laid.cells, words, size, random);
    if (laid && grid) return sorted({ theme, size, grid, words, spans: laid.spans });
  }
  throw new Error(`Couldn't hide the words for ${theme}`);
}

function sorted(p: Puzzle): Puzzle {
  const order = p.words.map((_, i) => i).sort((a, b) => (p.words[a] < p.words[b] ? -1 : 1));
  return { ...p, words: order.map((i) => p.words[i]), spans: order.map((i) => p.spans[i]) };
}

/** Checks a puzzle written by hand: `{ theme, grid: [rows], words }`. */
export function read(content: any): Puzzle {
  const bad = (why: string): never => {
    throw new Error(`A word search needs ${why}`);
  };
  if (typeof content !== 'object' || content === null) bad('a theme, a grid, and words');
  const { theme, grid, words } = content;
  if (typeof theme !== 'string' || !theme.trim() || theme.length > 40) bad('a short theme');
  const size = Array.isArray(grid) ? grid.length : 0;
  if (size < 5 || size > 14) bad('a grid of 5 to 14 rows');
  const rows = grid.map((r: unknown) => (typeof r === 'string' ? r.toLowerCase() : ''));
  if (!rows.every((r: string) => r.length === size && /^[a-z]+$/.test(r))) {
    bad(`rows of ${size} letters each`);
  }
  if (!Array.isArray(words) || !words.length || words.length > 20) bad('1 to 20 words');
  const text = rows.join('');
  const names: string[] = words.map((w: unknown) => (typeof w === 'string' ? w.toLowerCase() : ''));
  names.forEach((w, i) => {
    if (!/^[a-z]{3,}$/.test(w)) bad('words of three or more letters');
    if (names.indexOf(w) !== i) bad(`"${w}" only once`);
  });
  const spans = locateAll(text, size, names).map((at, i) => {
    if (at.length !== 1) bad(`"${names[i]}" in the grid exactly once`);
    return at[0];
  });
  return sorted({ theme: theme.trim(), size, grid: text, words: names, spans });
}
