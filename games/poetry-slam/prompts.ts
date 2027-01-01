// The built-in prompts, and the content a day may carry.
import list from './prompts.txt';
import { lay, problem, textOf } from './syllables';

export interface Prompt {
  prompt: string;
  /** Each example is three lines. */
  examples: string[][];
}

export const FALLBACK = 'Write a haiku.';
export const MAX_PROMPT = 80;
export const MAX_EXAMPLES = 10;

// Blocks are separated by a blank line: a prompt, then examples with " / " between lines.
const blocks = list.trim().split('\n\n');
export const promptCount = blocks.length;

export function promptAt(i: number): Prompt {
  const [prompt, ...examples] = blocks[i].split('\n');
  return { prompt, examples: examples.map((e) => e.split(' / ')) };
}

/** Days since 1970-01-01 for a `YYYY-MM-DD` day. */
export function dayNumber(day: string): number {
  const [y, m, d] = day.split('-').map(Number);
  const year = m <= 2 ? y - 1 : y;
  const era = Math.floor(year / 400);
  const yoe = year - era * 400;
  const doy = Math.floor((153 * ((m + 9) % 12) + 2) / 5) + d - 1;
  const doe = yoe * 365 + Math.floor(yoe / 4) - Math.floor(yoe / 100) + doy;
  return era * 146097 + doe - 719468;
}

/** Every prompt comes up once before any repeats. */
export const promptFor = (day: string) => promptAt(dayNumber(day) % promptCount);

const SHAPE = 'Content is a prompt, or {"prompt": "...", "examples": ["five / seven / five"]}';

function example(value: unknown, i: number): string[] {
  let text: string | null = null;
  if (typeof value === 'string') text = value.replace(/\s+\/\s+/g, '\n');
  else if (Array.isArray(value) && value.every((l) => typeof l === 'string'))
    text = value.join('\n');
  if (text === null) throw new Error(`Example ${i + 1} must be text`);
  const why = problem(text);
  if (why) throw new Error(`Example ${i + 1}: ${why}`);
  return textOf(lay(text));
}

/** Reads generated or uploaded content. */
export function readPrompt(content: unknown): Prompt {
  if (content === null || content === undefined) return { prompt: FALLBACK, examples: [] };
  const c = typeof content === 'string' ? { prompt: content } : content;
  if (typeof c !== 'object' || Array.isArray(c)) throw new Error(SHAPE);
  const { prompt = '', examples = [] } = c as { prompt?: unknown; examples?: unknown };
  if (typeof prompt !== 'string' || !Array.isArray(examples)) throw new Error(SHAPE);
  if (Object.keys(c).some((k) => k !== 'prompt' && k !== 'examples')) throw new Error(SHAPE);
  const clean = prompt.replace(/\s+/g, ' ').trim();
  if (clean.length > MAX_PROMPT) throw new Error(`Keep the prompt under ${MAX_PROMPT} characters`);
  if (examples.length > MAX_EXAMPLES) throw new Error(`Add at most ${MAX_EXAMPLES} examples`);
  return { prompt: clean || FALLBACK, examples: examples.map(example) };
}
