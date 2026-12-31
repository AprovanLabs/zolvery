// Substitution ciphers. A puzzle's text is a sentence, optionally after the
// number of letters to give away, as in "3|The cat supervises every chore."

export const ABC = 'abcdefghijklmnopqrstuvwxyz';

export interface Puzzle {
  /** The coded sentence. Letters are lowercase and punctuation stays. */
  code: string;
  /** The coded letters in use, in alphabetical order. Cell `i` holds the guess for `keys[i]`. */
  keys: string;
}

export interface Coded {
  puzzle: Puzzle;
  solution: number[];
  given: number[];
}

/** A letter as a cell value, 1 for A. */
export const numberOf = (l: string) => l.charCodeAt(0) - 96;
export const letterOf = (v: number) => (v ? ABC[v - 1] : '');
export const isLetter = (c: string) => c >= 'a' && c <= 'z';

/** The word pattern of a sentence, which a cipher keeps. */
export const shape = (text: string) => {
  const seen = new Map<string, string>();
  let out = '';
  for (const c of text.toLowerCase()) {
    if (!isLetter(c)) out += c;
    else {
      if (!seen.has(c)) seen.set(c, ABC[seen.size]);
      out += seen.get(c);
    }
  }
  return out;
};

/** How often each letter of a text appears, most frequent first. */
export function commonest(text: string): string[] {
  const n = new Map<string, number>();
  for (const c of text) if (isLetter(c)) n.set(c, (n.get(c) ?? 0) + 1);
  return [...n.keys()].sort((a, b) => n.get(b)! - n.get(a)! || (a < b ? -1 : 1));
}

/** A shuffled alphabet where no letter stands for itself, fixed by the text. */
function alphabet(text: string): string[] {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 16777619);
  const next = (n: number) => {
    h = Math.imul(h ^ (h >>> 15), 2246822507);
    h = Math.imul(h ^ (h >>> 13), 3266489909);
    h ^= h >>> 16;
    return (h >>> 0) % n;
  };
  const order = [...ABC];
  for (let i = 25; i > 0; i--) {
    const j = next(i + 1);
    [order[i], order[j]] = [order[j], order[i]];
  }
  // One cycle through every letter leaves none in place.
  const out: string[] = [];
  order.forEach((l, i) => {
    out[numberOf(l) - 1] = order[(i + 1) % 26];
  });
  return out;
}

export function encode(source: string): Coded {
  const m = /^(\d)\s*\|(.*)$/s.exec(source.trim());
  const give = m ? Number(m[1]) : 3;
  const text = (m ? m[2] : source).trim().replace(/\s+/g, ' ').replace(/[’‘]/g, "'").toLowerCase();
  if (!/^[a-z ,.;:!?'-]+$/.test(text)) {
    throw new Error('A cryptogram uses only letters, spaces, and simple punctuation');
  }
  if (text.length > 120) throw new Error('A cryptogram holds at most 120 characters');
  if (text.split(/[ -]/).some((w) => w.length > 14)) {
    throw new Error('Keep each word to 13 letters or fewer');
  }
  const common = commonest(text);
  if (common.length < 10) throw new Error('A cryptogram needs at least ten different letters');
  const to = alphabet(text);
  const swap = (c: string) => (isLetter(c) ? to[numberOf(c) - 1] : c);
  const keys = common.map(swap).sort().join('');
  const solution = keys.split('').map(() => 0);
  for (const l of common) solution[keys.indexOf(swap(l))] = numberOf(l);
  // The commonest letter stays hidden unless many are given.
  const open = new Set((give >= 4 ? common : common.slice(1)).slice(0, give).map(numberOf));
  return {
    puzzle: { code: [...text].map(swap).join(''), keys },
    solution,
    given: solution.map((v) => (open.has(v) ? v : 0)),
  };
}

/** Moves a letter from wherever else it was guessed. */
export function write(
  cells: number[],
  cell: number,
  value: number,
  s: Puzzle & { fixed?: number[] },
) {
  if (value) {
    const was = cells.indexOf(value);
    if (was >= 0 && was !== cell) {
      if (s.fixed?.includes(was)) return;
      cells[was] = 0;
    }
  }
  cells[cell] = value;
}
