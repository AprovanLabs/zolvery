import answerList from './answers.txt';
import wordList from './words.txt';

export const LENGTH = 5;
export const TRIES = 6;
const STRIDE = LENGTH + 1;

export type Mark = 'placed' | 'present' | 'absent';
export interface Guess {
  word: string;
  marks: Mark[];
}

// Both lists hold one sorted word per line. The rules are loaded afresh on
// every move, so lookups read the text directly.
export const answerCount = Math.floor(answerList.length / STRIDE);
export const answerAt = (i: number) => answerList.slice(i * STRIDE, i * STRIDE + LENGTH);

export function isWord(word: string): boolean {
  let lo = 0;
  let hi = Math.floor(wordList.length / STRIDE) - 1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    const at = wordList.slice(mid * STRIDE, mid * STRIDE + LENGTH);
    if (at === word) return true;
    if (at < word) lo = mid + 1;
    else hi = mid - 1;
  }
  return false;
}

/** Marks placed letters first, then present ones from left to right. */
export function mark(guess: string, secret: string): Mark[] {
  const marks: Mark[] = [];
  const spare: Record<string, number> = {};
  for (let i = 0; i < LENGTH; i++) {
    if (guess[i] === secret[i]) marks.push('placed');
    else {
      marks.push('absent');
      spare[secret[i]] = (spare[secret[i]] ?? 0) + 1;
    }
  }
  for (let i = 0; i < LENGTH; i++) {
    const l = guess[i];
    if (marks[i] !== 'placed' && spare[l] > 0) {
      marks[i] = 'present';
      spare[l]--;
    }
  }
  return marks;
}

const RANK: Record<Mark, number> = { absent: 1, present: 2, placed: 3 };

/** The best mark each letter has earned. */
export function letters(guesses: readonly Guess[]): Record<string, Mark> {
  const best: Record<string, Mark> = {};
  for (const g of guesses) {
    g.marks.forEach((m, i) => {
      const l = g.word[i];
      if (!best[l] || RANK[m] > RANK[best[l]]) best[l] = m;
    });
  }
  return best;
}

/** Whether `word` could be the secret after `g`. */
function fits(word: string, g: Guess): boolean {
  for (let i = 0; i < LENGTH; i++) {
    const l = g.word[i];
    const m = g.marks[i];
    if ((word[i] === l) !== (m === 'placed')) return false;
    if (m === 'present' && !word.includes(l)) return false;
  }
  const again = mark(g.word, word);
  for (let i = 0; i < LENGTH; i++) if (again[i] !== g.marks[i]) return false;
  return true;
}

/** A likely answer given the guesses so far. */
export function suggest(guesses: readonly Guess[], roll: number): string {
  if (!guesses.length) return answerAt(Math.floor(roll * answerCount));
  const left: string[] = [];
  for (let i = 0; i < answerCount; i++) {
    const w = answerAt(i);
    if (guesses.every((g) => fits(w, g))) left.push(w);
  }
  if (!left.length) {
    // The secret was chosen by hand from outside the usual answers.
    const tried = new Set(guesses.map((g) => g.word));
    const all = wordList.split('\n').filter((w) => w && !tried.has(w));
    return all.find((w) => guesses.every((g) => fits(w, g))) ?? all[0];
  }
  if (left.length <= 2) return left[Math.floor(roll * left.length)];
  const freq: Record<string, number> = {};
  for (const w of left) for (const l of new Set(w)) freq[l] = (freq[l] ?? 0) + 1;
  let best = left[0];
  let top = -1;
  for (const w of left) {
    let v = 0;
    for (const l of new Set(w)) v += freq[l];
    if (v > top) {
      top = v;
      best = w;
    }
  }
  return best;
}
