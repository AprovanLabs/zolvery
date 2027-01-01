// The built-in clues, and the checks on clues and guesses.
import {
  cleanText,
  dayNumber,
  type Entry,
  foldText,
  nearWord,
  sameWord,
  sharesRoot,
  type TextLimits,
  textProblem,
  wordKey,
} from 'zolvery';
import bank from './clues.txt';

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
/** Everything needed to play a clue. */
export type Secret = { word: string; also: string[]; clue: string[] };

// One clue a line: word|other answers|obvious words|sly half|plain half.
const SOURCE = `\n${bank.trim()}\n`;
let lines: string[] | null = null;
const all = () => (lines ??= SOURCE.trim().split('\n'));
export const bankSize = () => all().length;

const list = (s: string) => (s ? s.split(' ') : []);
function parse(line: string): Prompt & { clue: string[] } {
  const [word, also, obvious, sly, plain] = line.split('|');
  return { word, also: list(also), obvious: list(obvious), clue: [sly, plain] };
}
export const bankAt = (i: number) => parse(all()[((i % bankSize()) + bankSize()) % bankSize()]);

/** The built-in clue for a word, if there is one. */
export function houseClue(word: string) {
  const at = SOURCE.indexOf(`\n${word}|`);
  return at < 0 ? null : parse(SOURCE.slice(at + 1, SOURCE.indexOf('\n', at + 1)));
}

export const PER_DAY = 6;
export const EXAMPLES = 6;

export type Content = { words: Prompt[]; examples: Secret[] };

/** Each day moves on to fresh words. Its examples come from the far side of the bank. */
export function contentAt(n: number): Content {
  const from = n * PER_DAY;
  const words = Array.from({ length: PER_DAY }, (_, i) => {
    const { word, also, obvious } = bankAt(from + i);
    return { word, also, obvious };
  });
  const far = from + Math.floor(bankSize() / 2);
  const examples = Array.from({ length: EXAMPLES }, (_, i) => {
    const { word, also, clue } = bankAt(far + i);
    return { word, also, clue };
  });
  return { words, examples };
}
export const contentFor = (day: string) => contentAt(dayNumber(day));

/** A wider pool for practice, clear of the days around `day`. */
export function practiceFor(day: string): Content {
  const n = dayNumber(day);
  const sets = [6, 7, 8, 9, 10].map((k) => contentAt(n + k));
  return {
    words: sets.flatMap((c) => c.words),
    examples: sets.flatMap((c) => c.examples.slice(0, 2)),
  };
}

const isWord = (w: unknown): w is string => typeof w === 'string' && /^[a-z]{3,12}$/.test(w);
const isList = (v: unknown): v is string[] =>
  v === undefined || (Array.isArray(v) && v.length <= 8 && v.every(isWord));
const isObject = (v: unknown): v is Record<string, any> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);
const isClue = (v: unknown): v is string[] =>
  Array.isArray(v) &&
  v.length === 2 &&
  v.every((t) => typeof t === 'string' && t.trim() !== '' && t.length <= 120);

const SHAPE =
  'Content is {"words": [{"word": "anchor", "also": [], "obvious": ["ship"]}], "examples": [{"word": "kite", "clue": ["sly half", "plain half"]}]}';

/** Reads generated or uploaded content. */
export function readContent(c: unknown, day: string): Content {
  if (c === null || c === undefined) return contentFor(day);
  if (!isObject(c) || !Array.isArray(c.words) || !c.words.length || c.words.length > 60)
    throw new Error(SHAPE);
  const examples = c.examples ?? [];
  if (!Array.isArray(examples) || examples.length > 10) throw new Error(SHAPE);
  const words = c.words.map((w: any): Prompt => {
    if (!isObject(w) || !isWord(w.word) || !isList(w.also) || !isList(w.obvious))
      throw new Error(`Each word is 3 to 12 lowercase letters. ${SHAPE}`);
    return { word: w.word, also: w.also ?? [], obvious: w.obvious ?? [] };
  });
  const given = examples.map((e: any): Secret => {
    if (!isObject(e) || !isWord(e.word) || !isList(e.also) || !isClue(e.clue))
      throw new Error(SHAPE);
    for (const half of e.clue) {
      const why = textProblem(half, CLUE);
      if (why) throw new Error(`The example for ${e.word}: ${why}`);
    }
    return { word: e.word, also: e.also ?? [], clue: e.clue.map(cleanText) };
  });
  // Fill out a short list with built-in clues for other words.
  const taken = new Set([...words, ...given].map((w) => w.word));
  for (const e of contentFor(day).examples)
    if (given.length < EXAMPLES && !taken.has(e.word)) given.push(e);
  return { words, examples: given };
}

/** What others see of a clue on the board. */
export const entryOf = (s: Secret): Entry => ({
  lines: s.clue,
  caption: `${s.word.length} letters`,
  reveal: s.word,
});

/** Reads a dealt entry, or null when it can't be played. */
export function readSecret(secret: unknown, entry: unknown): Secret | null {
  if (!isObject(secret) || !isWord(secret.word)) return null;
  const clue = secret.clue ?? (isObject(entry) ? entry.lines : entry);
  if (!isClue(clue)) return null;
  const also = Array.isArray(secret.also) ? secret.also.filter(isWord).slice(0, 8) : [];
  return { word: secret.word, also, clue: [clue[0], clue[1]] };
}

// Real words one letter away from an answer in the bank.
const OTHERS = new Set(
  'money locket socket wicket clown drown brown frown demon melon trail quail email stomp cramp tramp guilt built cloth broth union paddle battle rattle nettle settle mutton groom bloom fiddle riddle handle camper danger ranger manger weaver willow billow ratio patio stink slink trunk coast roast toast chest racket packet mallet pallet'.split(
    ' ',
  ),
);

/** Whether a guess is right. A slip that spells another known word stays wrong. */
export function isRight(guess: string, s: Pick<Secret, 'word' | 'also'>): boolean {
  const answers = [s.word, ...s.also];
  const key = wordKey(guess);
  if (answers.some((a) => a === guess || wordKey(a) === key)) return true;
  if (!answers.some((a) => nearWord(guess, a))) return false;
  return !OTHERS.has(guess) && !SOURCE.includes(`\n${guess}|`);
}

// Everyday words that only happen to begin or end a longer answer.
const PLAIN = new Set(
  'also been come does each even ever every from have here into just know like look made make many more most much must once only over same some such take than that them then there these they this very want well went were what when where which will with your'.split(
    ' ',
  ),
);

const tokens = (text: string) => foldText(text.replace(/'s\b/g, '')).split(' ').filter(Boolean);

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

/** How one solver did on a clue. */
export type Outcome = 'early' | 'late' | 'missed';
export const RATINGS = ['Flat', 'Fine', 'Brilliant'];
/** Points for the solver. */
export const POINTS: Record<Outcome, number> = { early: 2, late: 1, missed: 0 };
const WORTH: Record<Outcome, number> = { missed: 0, early: 1, late: 3 };
/** What a clue earns from one solver, 0 to 5. */
export const worth = (o: Outcome, rating: number) => WORTH[o] + rating - 1;
