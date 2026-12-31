// Thin Crowd: one word in a crowd is secret, and each miss counts shared letters.

export const LENGTH = 5;
export const PICKS = 4;
export const FEWEST = 6;
export const MOST = 24;

/** A word and how many letters it shares with the secret. */
export interface Clue {
  word: string;
  shared: number;
}

export interface Puzzle {
  /** A free clue from outside the crowd. */
  clue: string;
  secret: string;
  /** Every word in the crowd, in alphabetical order. */
  words: string[];
}

/** How many letters two words share, wherever they sit. */
export function shared(a: string, b: string): number {
  let n = 0;
  for (let i = 0; i < a.length; i++) if (b.includes(a[i])) n++;
  return n;
}

const key = (w: string) => [...w].sort().join('');

/** Reads `clue secret word word …`. The secret joins the crowd. */
export function parse(text: unknown): Puzzle {
  const help = 'Write a clue, the secret, and the other words, like "crane ghost …"';
  if (typeof text !== 'string' || text.length > 400) throw new Error(help);
  const [clue, secret, ...rest] = text
    .trim()
    .toLowerCase()
    .split(/[\s,]+/);
  const all = [clue, secret, ...rest];
  if (!secret) throw new Error(help);
  const seen = new Set<string>();
  for (const w of all) {
    if (!/^[a-z]{5}$/.test(w)) throw new Error(`"${w.slice(0, 20)}" needs five letters`);
    if (new Set(w).size < LENGTH) throw new Error(`${w.toUpperCase()} repeats a letter`);
    if (seen.has(key(w)))
      throw new Error(`${w.toUpperCase()} has the same letters as another word`);
    seen.add(key(w));
  }
  const words = [secret, ...rest].sort();
  if (words.length < FEWEST || words.length > MOST) {
    throw new Error(`A crowd holds ${FEWEST} to ${MOST} words`);
  }
  return { clue, secret, words };
}

export const fits = (word: string, clues: readonly Clue[]) =>
  clues.every((c) => c.word !== word && shared(c.word, word) === c.shared);

/** The words that agree with every clue. */
export const left = (words: readonly string[], clues: readonly Clue[]) =>
  words.filter((w) => fits(w, clues));

/** The pick that leaves the fewest words on average, preferring one that could be right. */
export function best(words: readonly string[], clues: readonly Clue[]): string {
  const open = left(words, clues);
  let pick = open[0];
  let low = Infinity;
  for (const w of [...open, ...words.filter((x) => !open.includes(x))]) {
    if (clues.some((c) => c.word === w)) continue;
    const groups = [0, 0, 0, 0, 0, 0];
    for (const o of open) if (o !== w) groups[shared(w, o)]++;
    let cost = 0;
    for (const g of groups) cost += g * g;
    if (cost < low) {
      low = cost;
      pick = w;
    }
  }
  return pick;
}
