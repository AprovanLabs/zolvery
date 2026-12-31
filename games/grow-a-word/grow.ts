// Puzzles for Long-Winded. A line holds the seed letters, the goal, and a few
// long sample words, then "|" and every accepted word. Those are sorted, and
// each starts with a capital that counts the letters it shares with the one
// before: "AgardenEer" is "garden gardener".

export const TURNS = 4;
export const SHORTEST = 6;
export const LONGEST = 14;

export interface Bed {
  seed: string;
  goal: number;
  samples: string[];
  /** Accepted words, packed. */
  packed: string;
}

export const total = (words: readonly string[]) => words.reduce((n, w) => n + w.length, 0);

export function parse(text: unknown): Bed {
  const bad = () => new Error('Write a puzzle like "ark 30 marketplace ...|Aembark..."');
  if (typeof text !== 'string' || text.length > 8000) throw bad();
  const [head, packed = ''] = text.trim().split('|');
  const [seed, g, ...samples] = head.split(' ');
  const goal = Number(g);
  if (!/^[a-z]{3,4}$/.test(seed ?? '') || !Number.isInteger(goal) || goal < 1) throw bad();
  if (!/^A[a-z]+([A-N][a-z]+)*$/.test(packed)) throw bad();
  const bed = { seed, goal, samples, packed };
  if (samples.some((w) => problem(seed, [], w) || !accepts(packed, w))) throw bad();
  return bed;
}

/** Whether `word` is among the packed words. */
export function accepts(packed: string, word: string): boolean {
  let prev = '';
  let i = 0;
  while (i < packed.length) {
    const keep = packed.charCodeAt(i) - 65;
    let j = i + 1;
    while (j < packed.length && packed.charCodeAt(j) > 90) j++;
    prev = prev.slice(0, keep) + packed.slice(i + 1, j);
    if (prev === word) return true;
    if (prev > word) return false;
    i = j;
  }
  return false;
}

/** Why a word can't be played, leaving aside whether it is a word. */
export function problem(seed: string, words: readonly string[], word: unknown): string | null {
  if (typeof word !== 'string' || !/^[a-z]+$/.test(word)) return 'Type a word';
  if (!word.includes(seed)) return `Keep ${seed.toUpperCase()} together in your word`;
  if (word.length < SHORTEST) return `Grow it to ${SHORTEST} letters or more`;
  if (word.length > LONGEST) return `Use ${LONGEST} letters at most`;
  if (words.includes(word)) return `You already grew ${word.toUpperCase()}`;
  return null;
}
