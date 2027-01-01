// The built-in sets of endings and the content a week may carry.
import {
  cleanText,
  type Entry,
  endLine,
  foldText,
  textProblem,
  unendLine,
  weekNumber,
} from 'zolvery';
import list from './rhymes.txt';
import { LINES, poemProblem } from './verse';

export type Rhymes = {
  endings: string[];
  /** Which lines rhyme, such as "ABAB". Empty when unknown. */
  scheme: string;
  /** Whole poems, endings included. */
  examples: string[][];
};

export const MOST_EXAMPLES = 10;
/** The week of December 28, 2026 opens with the first set. */
const FIRST_WEEK = 2974;

// Blocks are split by a blank line: a scheme and four endings, then one poem a line.
const blocks = list.trim().split('\n\n');
export const rhymeCount = blocks.length;

export function rhymesAt(i: number): Rhymes {
  const [head, ...poems] = blocks[i].split('\n');
  const [scheme, ...endings] = head.split(' ');
  return { endings, scheme, examples: poems.map((p) => p.split(' / ')) };
}

export const indexFor = (day: string) =>
  (((weekNumber(day) - FIRST_WEEK) % rhymeCount) + rhymeCount) % rhymeCount;

/** Every set comes up once before any repeats. Any day of a week gives that week's set. */
export const rhymesFor = (day: string) => rhymesAt(indexFor(day));

const SHAPE =
  'Content is {"endings": ["a", "b", "c", "d"], "scheme": "ABAB", "examples": [["...", "...", "...", "..."]]}';

/** Reads built-in or uploaded content. */
export function readRhymes(content: unknown): Rhymes {
  if (!content || typeof content !== 'object' || Array.isArray(content)) throw new Error(SHAPE);
  const c = content as Record<string, unknown>;
  if (Object.keys(c).some((k) => !['endings', 'scheme', 'examples'].includes(k)))
    throw new Error(SHAPE);
  const { endings, scheme = '', examples = [] } = c;
  if (
    !Array.isArray(endings) ||
    endings.length !== LINES ||
    !endings.every((e) => typeof e === 'string' && !textProblem(e, { words: 1, longest: 16 }))
  )
    throw new Error('Give four endings of one word each');
  const ends = (endings as string[]).map(cleanText);
  if (new Set(ends.map(foldText)).size !== LINES) throw new Error('Give four different endings');
  if (typeof scheme !== 'string' || !/^([A-D]{4})?$/.test(scheme))
    throw new Error('A scheme is four letters, such as ABAB');
  if (!Array.isArray(examples) || examples.length > MOST_EXAMPLES)
    throw new Error(`Give at most ${MOST_EXAMPLES} examples`);
  return {
    endings: ends,
    scheme,
    examples: examples.map((x, n) => {
      const poem: unknown = typeof x === 'string' ? x.split(/\s+\/\s+|\n/) : x;
      const typed =
        Array.isArray(poem) && poem.length === LINES
          ? poem.map((l, i) => (typeof l === 'string' ? unendLine(l, ends[i]) : null))
          : null;
      if (!typed || typed.includes(null))
        throw new Error(`Each line of example ${n + 1} must finish with its ending`);
      const why = poemProblem(typed, ends);
      if (why) throw new Error(`Example ${n + 1}: ${why.why}`);
      return (typed as string[]).map((t, i) => endLine(t, ends[i]).text);
    }),
  };
}

export const entryOf = (lines: string[], endings: string[]): Entry => ({
  lines,
  bold: endings,
});

export const promptOf = ([a, b, c, d]: string[]) => `Lines ending in ${a}, ${b}, ${c}, and ${d}`;
