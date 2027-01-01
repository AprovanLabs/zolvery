// The checks on clues and the help given while one is written.
import {
  cleanText,
  foldText,
  sameWord,
  sharesRoot,
  type TextLimits,
  textProblem,
  wordKey,
} from 'zolvery';

export const FEWEST = 3;
export const MOST = 12;
export const CLUE: TextLimits = { longest: 80, words: MOST, noun: 'clue' };

/** A secret word dealt to a writer. */
export type Prompt = {
  word: string;
  /** Other answers that count. */
  also: string[];
  /** Words that give it away too easily in the sly half. */
  obvious: string[];
};

// Everyday words that only happen to begin or end a longer answer.
const PLAIN = new Set(
  'also been come does each even ever every from have here into just know like look made make many more most much must once only over same some such take than that them then there these they this very want well went were what when where which will with your'.split(
    ' ',
  ),
);

export const tokens = (text: string) =>
  foldText(text.replace(/'s\b/g, '')).split(' ').filter(Boolean);

/** The word in `text` that gives the answer away, or null. */
export function giveaway(text: string, p: Pick<Prompt, 'word' | 'also'>): string | null {
  const words = tokens(text);
  for (let i = 0; i < words.length; i++) {
    const w = words[i];
    if (sameWord(w, p.word) || p.also.some((a) => sameWord(w, a))) return w;
    if (!PLAIN.has(w) && sharesRoot(w, p.word)) return w;
    // "light house" and "k i t e".
    let run = w;
    for (let j = i + 1; j < words.length && run.length < p.word.length; j++) {
      run += words[j];
      if (run.length >= p.word.length - 1 && sameWord(run, p.word)) return p.word;
    }
  }
  return null;
}

export const wordCount = (text: string) => {
  const t = cleanText(text);
  return t ? t.split(' ').length : 0;
};

export const HALVES = ['sly half', 'plain half'];

/** Why one half can't be sent, or null. */
export function halfProblem(raw: unknown, i: number, p: Pick<Prompt, 'word' | 'also'>) {
  if (typeof raw === 'string' && !cleanText(raw)) return `Write the ${HALVES[i]}`;
  const why = textProblem(raw, CLUE);
  if (why) return why;
  const text = cleanText(raw as string);
  const leak = giveaway(text, p);
  if (leak) return `"${leak}" gives away the answer`;
  if (wordCount(text) < FEWEST) return `Use at least ${FEWEST} words in the ${HALVES[i]}`;
  return null;
}

/** Why a clue can't be sent, or null. */
export function clueProblem(raw: unknown, p: Pick<Prompt, 'word' | 'also'>): string | null {
  if (!Array.isArray(raw) || raw.length !== 2) return 'Write both halves of your clue';
  return (
    halfProblem(raw[0], 0, p) ??
    halfProblem(raw[1], 1, p) ??
    (sameWord(raw[0], raw[1]) ? 'Make the two halves different' : null)
  );
}

const meaty = (text: string) =>
  tokens(text)
    .filter((w) => w.length > 3 && !PLAIN.has(w))
    .map(wordKey);

export const ANGLES = [
  'Describe it as if it had a job.',
  'Say what it would complain about.',
  'Compare it to something it is nothing like.',
  'Tell what happens to it on a bad day.',
  'Describe it as an alien might.',
  'Say where it hides and who finds it.',
  'Give it a personality.',
  'Say what it is missing or waiting for.',
];

export interface Advice {
  text: string;
  /** `stop` blocks sending, `warn` only suggests. */
  kind: 'stop' | 'warn' | 'tip' | 'ready';
  /** The half it is about, or -1. */
  at: number;
}

/** Live help while a clue is written. */
export function advise(draft: readonly string[], p: Prompt, angle: number): Advice {
  const [sly, plain] = draft.map(cleanText);
  for (const [at, t] of [sly, plain].entries()) {
    if (!t) continue;
    const why = halfProblem(t, at, p);
    // Being short is only a problem once the writer moves on.
    const short = wordCount(t) < FEWEST && !giveaway(t, p) && !textProblem(t, CLUE);
    if (why && !(short && (at === 1 || !plain))) return { text: `${why}.`, kind: 'stop', at };
  }
  const easy = tokens(sly).find((w) => p.obvious.some((o) => sameWord(w, o)));
  if (easy)
    return {
      text: `"${easy}" may be too easy. Save it for the plain half?`,
      kind: 'warn',
      at: 0,
    };
  if (wordCount(sly) < FEWEST) return { text: ANGLES[angle % ANGLES.length], kind: 'tip', at: 0 };
  if (wordCount(plain) < FEWEST)
    return { text: 'Now say it plainly, so most people get it.', kind: 'tip', at: 1 };
  const why = clueProblem([sly, plain], p);
  if (why) return { text: `${why}.`, kind: 'stop', at: 1 };
  const before = meaty(sly);
  const after = meaty(plain);
  if (after.filter((w) => before.includes(w)).length >= 2)
    return { text: 'Both halves sound alike. Try a fresh angle.', kind: 'warn', at: 1 };
  return { text: 'Ready. Best when solvers need both halves.', kind: 'ready', at: -1 };
}
