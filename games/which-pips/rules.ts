import {
  countOf,
  dayNumber,
  onlySolution,
  type PuzzleBank,
  type Result,
  refuse,
  type Strength,
} from 'zolvery';
import {
  clear,
  counted,
  FAMILIES,
  type Family,
  fitting,
  HOW,
  type How,
  RULES,
  type Rule,
  ruleOf,
  score,
  WHICH,
  type Which,
} from './grammar';

export const TESTS = 3;
export const TRIES = 3;
export const HINTS = 2;
export const MOST = 99;

export const WEEK: Strength[] = ['easy', 'easy', 'medium', 'medium', 'medium', 'hard', 'hard'];
const perWeek = (l: Strength) => WEEK.filter((x) => x === l).length;

/** The day's puzzle, harder as the week goes on. */
export function forDay(bank: PuzzleBank, day: string): string {
  const n = dayNumber(day) + 3; // 1970-01-01 was a Thursday.
  const week = Math.floor(n / 7);
  const at = n - week * 7;
  const level = WEEK[at];
  const i = week * perWeek(level) + WEEK.slice(0, at).filter((l) => l === level).length;
  const count = bank.count(level);
  return bank.get(level, ((i % count) + count) % count);
}

export const distinctDays = (bank: PuzzleBank) =>
  Math.min(...WEEK.map((l) => Math.floor((bank.count(l) * 7) / perWeek(l))));

export interface Puzzle {
  rule: string;
  shown: number[][];
  tests: number[][];
}

const FORM =
  'Write rows of five dice, then / and three more rows, such as 12345 23456 34561 / 45612 56123 61234 = add.even';

/** Reads `<examples> / <tests> = <rule>`. */
export function read(text: unknown): Puzzle {
  if (typeof text !== 'string' || text.length > 200) throw new Error(FORM);
  const [rows, id, extra] = text.split('=').map((x) => x.trim());
  const parts = rows.split('/').map((x) => x.trim().split(/\s+/));
  if (extra !== undefined || parts.length !== 2) throw new Error(FORM);
  const [a, b] = parts;
  if (
    a.length < 3 ||
    a.length > 6 ||
    b.length !== TESTS ||
    ![...a, ...b].every((r) => /^[1-6]{5}$/.test(r))
  )
    throw new Error(FORM);
  const rule = id === undefined ? undefined : ruleOf(id);
  if (!rule) throw new Error(`Name a rule after =, such as ${RULES[0].id}`);
  const dice = (r: string) => [...r].map(Number);
  return { rule: rule.id, shown: a.map(dice), tests: b.map(dice) };
}

/** Refuses a puzzle that more than one rule explains. */
export function checked(p: Puzzle): Puzzle {
  const rule = ruleOf(p.rule)!;
  if (![...p.shown, ...p.tests].every((d) => clear(rule.which, d)))
    throw new Error('This rule needs a single highest or lowest die in every row');
  const only = onlySolution(fitting(p.shown.map((dice) => ({ dice, score: score(rule, dice) }))));
  if (only !== rule) throw new Error('More than one rule fits these rows');
  return p;
}

export interface State extends Puzzle {
  /** Tests scored so far. */
  done: number;
  /** Wrong answers, each with the test it was given for. */
  misses: [number, number][];
  hints: number;
  /** What happened last. */
  last: '' | 'right' | 'miss' | 'hint';
}

export interface Scored {
  dice: number[];
  score: number;
}

export interface Seen {
  level: Strength;
  shown: Scored[];
  /** The tests reached so far. Scores are null until found. */
  tests: { dice: number[]; score: number | null }[];
  done: number;
  misses: number;
  /** Wrong answers for the current test. */
  tried: number[];
  hints: number;
  last: State['last'];
  family: Family | null;
  how: How | null;
  /** The dice that count in one example, after the second hint. */
  lit: { row: number; dice: boolean[] } | null;
  rule: string | null;
}

export const start = (p: Puzzle): State => ({ ...p, done: 0, misses: [], hints: 0, last: '' });
const over = (s: State) => s.done >= TESTS || s.misses.length >= TRIES;

export function guess(s: State, n: unknown) {
  if (over(s)) refuse('The puzzle is over');
  if (typeof n !== 'number' || !Number.isInteger(n) || n < 0 || n > MOST)
    refuse('Enter a score of one or two digits');
  if (n === score(ruleOf(s.rule)!, s.tests[s.done])) {
    s.done++;
    s.last = 'right';
  } else {
    s.misses.push([s.done, n]);
    s.last = 'miss';
  }
}

export function hint(s: State) {
  if (over(s)) refuse('The puzzle is over');
  if (s.hints >= HINTS) refuse('No hints left');
  s.hints++;
  s.last = 'hint';
}

/** The example a hint lights up: the first with at least two dice counted. */
function hintRow(rule: Rule, shown: readonly number[][]) {
  const at = shown.findIndex((d) => counted(rule.which, d).filter(Boolean).length >= 2);
  return Math.max(0, at);
}

export function see(s: State): Seen {
  const rule = ruleOf(s.rule)!;
  const end = over(s);
  const row = hintRow(rule, s.shown);
  return {
    level: rule.level,
    shown: s.shown.map((dice) => ({ dice, score: score(rule, dice) })),
    tests: s.tests
      .slice(0, end ? TESTS : s.done + 1)
      .map((dice, i) => ({ dice, score: end || i < s.done ? score(rule, dice) : null })),
    done: s.done,
    misses: s.misses.length,
    tried: s.misses.filter(([t]) => t === s.done).map(([, m]) => m),
    hints: s.hints,
    last: s.last,
    family: s.hints >= 1 ? rule.which.family : null,
    how: s.hints >= 2 ? rule.how : null,
    lit: s.hints >= 2 ? { row, dice: counted(rule.which, s.shown[row]) } : null,
    rule: end ? rule.id : null,
  };
}

export function outcome(s: State): Result | null {
  if (s.done >= TESTS) {
    const cost = [
      s.misses.length && countOf(s.misses.length, 'miss', 'misses'),
      s.hints && countOf(s.hints, 'hint'),
    ].filter(Boolean);
    return {
      winners: [0],
      label: cost.length ? `Solved with ${cost.join(' and ')}` : 'Solved without a miss',
    };
  }
  return s.misses.length >= TRIES ? { winners: [], label: `Scored ${s.done} of ${TESTS}` } : null;
}

/** Finds the rule from the examples alone. */
export const solve = (v: Seen) => score(fitting(v.shown, 1).list[0], v.tests[v.done].dice);

const ORDER: Strength[] = ['easy', 'medium', 'hard'];

/** The parts a rule of this difficulty may be built from. */
export function partsFor(level: Strength) {
  const rules = RULES.filter((r) => ORDER.indexOf(r.level) <= ORDER.indexOf(level));
  const hows = (Object.keys(HOW) as How[]).filter((h) => rules.some((r) => r.how === h));
  const families = (Object.keys(FAMILIES) as Family[])
    .map((family) => ({
      family,
      which: WHICH.filter((x) => x.family === family && rules.some((r) => r.which === x)),
    }))
    .filter((f) => f.which.length);
  return { hows, families };
}

export const partWords = (x: Which) => {
  const t = x.words.replace(/^the /, '');
  return t[0].toUpperCase() + t.slice(1);
};

export function hintWords(v: Seen): string {
  if (v.how) return `${HOW[v.how].hint} The lit dice count.`;
  return v.family ? FAMILIES[v.family].hint : '';
}
