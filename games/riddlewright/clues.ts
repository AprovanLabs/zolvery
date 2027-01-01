// The built-in clues, the content of a day, and how guesses score.
import { cleanText, dayNumber, type Entry, nearWord, textProblem, wordKey } from 'zolvery';
import bank from './clues.txt';
import lookalikes from './others.txt';
import { CLUE, type Prompt } from './words';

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
  const sets = [20, 21, 22, 23, 24].map((k) => contentAt(n + k));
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

/** What others see of a clue on the board. Only the sly half shows at first. */
export const entryOf = (s: Secret): Entry => ({
  lines: s.clue,
  caption: `${s.word.length} letters`,
  preview: s.clue[0],
  reveal: s.word[0].toUpperCase() + s.word.slice(1),
});

/** Reads a dealt entry, or null when it can't be played. */
export function readSecret(secret: unknown): Secret | null {
  if (!isObject(secret) || !isWord(secret.word) || !isClue(secret.clue)) return null;
  const { clue } = secret;
  const also = Array.isArray(secret.also) ? secret.also.filter(isWord).slice(0, 8) : [];
  return { word: secret.word, also, clue: [clue[0], clue[1]] };
}

// Real words one slip away from an answer in the bank.
const ALIKE = ` ${lookalikes.trim()} `;

/** Whether a guess is right. A slip that spells another known word stays wrong. */
export function isRight(guess: string, s: Pick<Secret, 'word' | 'also'>): boolean {
  const answers = [s.word, ...s.also];
  const key = wordKey(guess);
  if (answers.some((a) => a === guess || wordKey(a) === key)) return true;
  if (!answers.some((a) => nearWord(guess, a))) return false;
  return !ALIKE.includes(` ${guess} `) && !SOURCE.includes(`\n${guess}|`);
}

/** How one solver did on a clue. */
export type Outcome = 'early' | 'late' | 'missed';
export const RATINGS = ['Flat', 'Fine', 'Brilliant'];
/** Points for the solver. */
export const POINTS: Record<Outcome, number> = { early: 2, late: 1, missed: 0 };
const WORTH: Record<Outcome, number> = { missed: 0, early: 1, late: 3 };
/** What a clue earns from one solver, 0 to 5. */
export const worth = (o: Outcome, rating: number) => WORTH[o] + rating - 1;
