// The checks on clues and the help given while one is written.
import {
  cleanText,
  countWords,
  type EntryAdvice,
  foldText,
  sameWord,
  sharesRoot,
  type TextLimits,
  textProblem,
  wordKey,
} from 'zolvery';

const FEWEST = 3;
export const CLUE: TextLimits = { longest: 80, fewest: FEWEST, words: 12, noun: 'clue' };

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

type Answer = Pick<Prompt, 'word' | 'also'>;

/** Why one half gives the answer away, or null. */
export function halfProblem(text: string, p: Answer) {
  const leak = giveaway(text, p);
  return leak && `"${leak}" gives away the answer`;
}

/** Why two sound halves don't go together, or null. */
export const pairProblem = ([sly, plain]: readonly string[]) =>
  sameWord(sly, plain) ? { at: 1, why: 'Make the two halves different' } : null;

/** Why a clue can't be sent, or null. */
export function clueProblem(raw: unknown, p: Answer): string | null {
  if (!Array.isArray(raw) || raw.length !== 2) return 'Write both halves of your clue';
  for (const half of raw) {
    const why = textProblem(half, CLUE) ?? halfProblem(cleanText(half), p);
    if (why) return why;
  }
  return pairProblem(raw)?.why ?? null;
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

/** Live help while a clue is written. The editor shows what blocks sending. */
export function advise(draft: readonly string[], p: Prompt): EntryAdvice {
  const [sly, plain] = draft.map(cleanText);
  const easy = tokens(sly).find((w) => p.obvious.some((o) => sameWord(w, o)));
  if (easy)
    return {
      text: `"${easy}" may be too easy. Save it for the plain half?`,
      tone: 'hold',
      at: 0,
    };
  if (countWords(sly) < FEWEST) return { text: 'Hint at it sideways, or ask for an idea.', at: 0 };
  if (countWords(plain) < FEWEST)
    return { text: 'Now say it plainly, so most people get it.', at: 1 };
  const before = meaty(sly);
  const after = meaty(plain);
  if (after.filter((w) => before.includes(w)).length >= 2)
    return { text: 'Both halves sound alike. Try a fresh angle.', tone: 'hold', at: 1 };
  return { text: 'Ready. Best when solvers need both halves.', tone: 'good' };
}
