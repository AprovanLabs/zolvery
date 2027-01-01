// The built-in themes, each with example pairs and opening halves, and the content a day may carry.
import { cleanText, dayNumber, textProblem } from 'zolvery';
import { LIMITS, type Pair, pairProblem, tidy } from './pair';
import bank from './pairs.txt';

export type Theme = {
  theme: string;
  /** Pairs that fill gaps on the ballot. */
  examples: Pair[];
  /** First halves offered to a writer who is stuck. */
  starters: string[];
};

export const MAX_EXAMPLES = 10;
export const MAX_STARTERS = 10;
const THEME_LIMITS = { longest: 40, words: 8, noun: 'theme' };

// Blocks are split by a blank line: "# Theme", then "a | b" examples and "> starter" lines.
const blocks = bank.trim().split('\n\n');
export const themeCount = blocks.length;

export function themeAt(i: number): Theme {
  const [head, ...lines] = blocks[((i % themeCount) + themeCount) % themeCount].split('\n');
  return {
    theme: head.slice(2),
    examples: lines.filter((l) => !l.startsWith('>')).map((l) => l.split(' | ') as Pair),
    starters: lines.filter((l) => l.startsWith('>')).map((l) => l.slice(2)),
  };
}

export const themeFor = (day: string) => themeAt(dayNumber(day));

const SHAPE =
  'Content is a theme, or {"theme": "...", "examples": [["a", "b"]], "starters": ["a"]}';

function example(v: unknown, i: number): Pair {
  const pair = typeof v === 'string' ? v.split('|') : v;
  const p = pairProblem(pair);
  if (p) throw new Error(`Example ${i + 1}: ${p.why}`);
  return (pair as string[]).map(tidy) as Pair;
}

/** Reads generated or uploaded content. Missing examples and starters come from the bank. */
export function readTheme(content: unknown, day: string): Theme {
  if (content === null || content === undefined) return themeFor(day);
  const c = typeof content === 'string' ? { theme: content } : content;
  if (typeof c !== 'object' || Array.isArray(c)) throw new Error(SHAPE);
  if (Object.keys(c).some((k) => !['theme', 'examples', 'starters'].includes(k)))
    throw new Error(SHAPE);
  const { theme, examples = [], starters = [] } = c as Record<string, unknown>;
  if (typeof theme !== 'string' || !Array.isArray(examples) || !Array.isArray(starters))
    throw new Error(SHAPE);
  const why = textProblem(theme, THEME_LIMITS);
  if (why) throw new Error(`Theme: ${why}`);
  if (examples.length > MAX_EXAMPLES) throw new Error(`Add at most ${MAX_EXAMPLES} examples`);
  if (starters.length > MAX_STARTERS) throw new Error(`Add at most ${MAX_STARTERS} starters`);
  const name = cleanText(theme);
  const known = blocks.findIndex((b) => b.startsWith(`# ${name}\n`));
  const spare = themeAt(known >= 0 ? known : dayNumber(day));
  return {
    theme: name,
    examples: examples.length ? examples.map(example) : spare.examples,
    starters: starters.length
      ? starters.map((s, i) => {
          const t = typeof s === 'string' ? tidy(s) : s;
          const bad = textProblem(t, LIMITS);
          if (bad) throw new Error(`Starter ${i + 1}: ${bad}`);
          return t as string;
        })
      : known >= 0 || !examples.length
        ? spare.starters
        : [],
  };
}
