// Questions for Fib Almanac and the checks on a fib.
import {
  cleanText,
  foldText,
  nearWord,
  sharesRoot,
  type TextLimits,
  textProblem,
  wordKey,
} from 'zolvery';

/** Questions in one match, and answers offered for each. */
export const ROUNDS = 3;
export const OPTIONS = 4;
/**
 * Questions a day's pool holds. A small pool makes players share questions
 * and stretches the supply. Ten is also the most examples a board may offer.
 */
export const POOL = { least: 8, most: 10, usual: 9 };

export const FIB: TextLimits = { longest: 60, shortest: 2, words: 10, noun: 'fib' };
export const MOST = { ask: 140, note: 150, topic: 24, id: 60 };

export interface Question {
  /** Names the question, so one match never shows it twice. */
  id: string;
  topic: string;
  ask: string;
  answer: string;
  /** Three made-up answers. */
  fibs: string[];
  /** A line of context shown after the guess. */
  note: string;
  /** Other words or phrases that give the truth away. */
  also?: string[];
}

/** A fib as it is shown: a capital first and no full stop, like every other answer. */
export function tidy(raw: string): string {
  const t = cleanText(raw).replace(/[\s.,;:]+$/, '');
  return t.charAt(0).toUpperCase() + t.slice(1);
}

const FILLER = new Set(
  'a an the of to in on at by for with from and or as is was were be been being it its their his her them they he she that this these those into onto over under up down out off about around through so than then very some any each every one all more most made make making used use using put keep kept get got had have has did do done could would should can will not no only just like way'.split(
    ' ',
  ),
);

const words = (t: string) => foldText(t).split(' ').filter(Boolean);
const alike = (a: string, b: string) => a === b || sharesRoot(a, b) || nearWord(a, b);
const has = (list: string[], w: string) => list.some((x) => alike(x, w));

/** The words that carry an answer's meaning, leaving out those the question already used. */
function gist(text: string, asked: string[]): string[] {
  const all = [...new Set(words(text))].filter((w) => !FILLER.has(w));
  const own = all.filter((w) => !has(asked, w));
  return own.length ? own : all;
}

/** Whether a fib says much the same as the truth. */
export function tooClose(fib: string, q: Pick<Question, 'ask' | 'answer' | 'also'>): boolean {
  if (nearWord(fib, q.answer)) return true;
  const said = words(fib);
  const key = wordKey(fib);
  const truth = wordKey(q.answer);
  if (truth.length >= 4 && key.includes(truth)) return true;
  for (const other of q.also ?? []) {
    const need = words(other);
    if (need.length && need.every((w) => has(said, w))) return true;
  }
  const asked = words(q.ask).filter((w) => !FILLER.has(w));
  const real = gist(q.answer, asked);
  if (!real.length) return false;
  const mine = gist(fib, asked);
  const shared = real.filter((w) => has(said, w)).length;
  if (!shared) return false;
  if (shared === real.length) return true;
  // "Chestnuts" for "Roasted chestnuts" still gives it away.
  if (mine.length && mine.every((w) => has(real, w))) return true;
  return real.length >= 3 && shared / real.length > 0.6;
}

/** Whether two fibs are near enough to look like the same answer. */
export function twin(a: string, b: string): boolean {
  if (nearWord(a, b)) return true;
  const x = gist(a, []);
  const y = gist(b, []);
  return x.length > 0 && x.length === y.length && x.every((w) => has(y, w));
}

/** Why a fib can't be entered for this question, or null. */
export function fibProblem(raw: unknown, q: Pick<Question, 'ask' | 'answer' | 'also'>) {
  const why = textProblem(raw, FIB);
  if (why) return why;
  const fib = tidy(raw as string);
  if (fib.length < 2) return 'Use at least 2 letters';
  if (tooClose(fib, q)) return "That's too close to the truth";
  if (nearWord(fib, q.ask)) return 'Write an answer to the question';
  return null;
}

const start = (t: string) => foldText(t).split(' ')[0];
const count = (t: string) => t.split(' ').length;
const SHAPES = ['to', 'a', 'an', 'the', 'because', 'for', 'in', 'by', 'with', 'from'];
const shape = (t: string) => {
  const w = start(t);
  return w === 'an' ? 'a' : SHAPES.includes(w) ? w : '';
};

type Asked = Pick<Question, 'ask' | 'answer' | 'also'>;

/** Why a fib might stand out beside the truth, or null. */
function giveaway(fib: string, truth: string): string | null {
  const [mine, real] = [count(fib), count(truth)];
  const size = `${real} word${real > 1 ? 's' : ''}`;
  if (/[!?]/.test(fib)) return 'Drop the ! or ? to blend in with the truth.';
  if (/[A-Z]{4,}/.test(fib) && !/[A-Z]{4,}/.test(truth))
    return 'Capitals stand out. Try ordinary letters.';
  if (mine >= real + 5) return `A bit long. The truth takes ${size}.`;
  if (mine + 4 <= real) return `A bit short. The truth takes ${size}.`;
  const want = shape(truth);
  if (want !== shape(fib) && ['to', 'because', 'a'].includes(want))
    return `Try starting with "${truth.split(' ')[0]}", like the truth.`;
  if (/\d/.test(fib) !== /\d/.test(truth))
    return /\d/.test(fib)
      ? 'The truth has no digits. Yours may stand out.'
      : 'The truth uses digits. Try some too.';
  return null;
}

/** Live advice while a fib is written. `ok` is true when it can be sent. */
export function coach(raw: string, q: Asked) {
  const fib = tidy(raw);
  const none = { ok: false, bad: false, fresh: false, fits: false };
  if (!fib) return { ...none, say: 'Aim for something odd but believable.' };
  const why = fibProblem(raw, q);
  if (why) return { ...none, bad: true, say: `${why}.` };
  const tip = giveaway(fib, q.answer);
  return {
    ok: true,
    bad: false,
    fresh: true,
    fits: !tip,
    say: tip ?? 'Looks convincing. Would you fall for it?',
  };
}

const text = (v: unknown, max: number): v is string =>
  typeof v === 'string' && v.trim().length > 0 && v.length <= max;
const list = (v: unknown, least: number, most: number, max: number): v is string[] =>
  Array.isArray(v) && v.length >= least && v.length <= most && v.every((s) => text(s, max));

/** One question of the right shape. Throws on anything else. */
export function readQuestion(v: any): Question {
  if (
    !v ||
    !text(v.id, MOST.id) ||
    !text(v.topic, MOST.topic) ||
    !text(v.ask, MOST.ask) ||
    !text(v.note, MOST.note) ||
    !text(v.answer, FIB.longest!) ||
    !list(v.fibs, OPTIONS - 1, OPTIONS - 1, FIB.longest!) ||
    (v.also !== undefined && !list(v.also, 0, 8, 40))
  )
    throw new Error('A question needs id, topic, ask, answer, three fibs, and note');
  const q: Question = {
    id: v.id,
    topic: v.topic,
    ask: v.ask,
    answer: tidy(v.answer),
    fibs: v.fibs.map(tidy),
    note: v.note,
    ...(v.also?.length ? { also: v.also.slice() } : {}),
  };
  const all = [q.answer, ...q.fibs].map(wordKey);
  if (all.some((k) => !k) || new Set(all).size < all.length)
    throw new Error(`${q.id} needs four different answers`);
  return q;
}

/** A question whose fibs a player could have written. Too slow for every match. */
export function vetQuestion(v: unknown): Question {
  const q = readQuestion(v);
  const why = textProblem(q.answer, FIB);
  if (why) throw new Error(`${q.id}: the answer fails (${why})`);
  q.fibs.forEach((f, i) => {
    const bad = fibProblem(f, q) ?? (q.fibs.slice(0, i).some((o) => twin(o, f)) ? 'repeats' : null);
    if (bad) throw new Error(`${q.id}: the fib "${f}" fails (${bad})`);
  });
  return q;
}

export function readPool(v: unknown): Question[] {
  if (!Array.isArray(v) || v.length < POOL.least || v.length > POOL.most)
    throw new Error(`Give ${POOL.least} to ${POOL.most} questions`);
  const pool = v.map(readQuestion);
  if (new Set(pool.map((q) => q.id)).size < pool.length)
    throw new Error('Two questions share an id');
  return pool;
}
