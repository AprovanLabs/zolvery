// The built-in prompts and the content a day may carry.
import { cleanText, dayNumber, foldText, type Random, textProblem } from 'zolvery';
import { LONGEST_TILE, noteProblem, noteText, type Piece, piecesOf, TILES } from './note';
import list from './notes.txt';

export type Day = {
  prompt: string;
  tiles: string[];
  /** Whole notes written with these tiles. */
  examples: string[];
};

const MOST_EXAMPLES = 10;
/** January 1, 2027 opens with the first prompt. */
const FIRST_DAY = 20819;

// Blocks are split by a blank line: a prompt, its tiles, then one note a line.
const blocks = list.trim().split('\n\n');
export const dayCount = blocks.length;

export function dayAt(i: number): Day {
  const [prompt, tiles, ...examples] = blocks[i].split('\n');
  return { prompt, tiles: tiles.split(', '), examples };
}

export const indexFor = (day: string) =>
  (((dayNumber(day) - FIRST_DAY) % dayCount) + dayCount) % dayCount;

/** Every prompt comes up once before any repeats. */
export const dayFor = (day: string) => dayAt(indexFor(day));

const SHAPE = 'Content is {"prompt": "...", "tiles": ["...", ...], "examples": ["..."]}';
const TILE = /^[\p{L}][\p{L}\p{M}]*(?:[' -][\p{L}\p{M}]+)*$/u;

/** Reads built-in or uploaded content. */
export function readDay(content: unknown): Day {
  if (!content || typeof content !== 'object' || Array.isArray(content)) throw new Error(SHAPE);
  const c = content as Record<string, unknown>;
  if (Object.keys(c).some((k) => !['prompt', 'tiles', 'examples'].includes(k)))
    throw new Error(SHAPE);
  const { prompt, tiles, examples = [] } = c;
  const bad = textProblem(prompt, { longest: 60, words: 12, noun: 'prompt' });
  if (bad) throw new Error(`Prompt: ${bad}`);
  if (!Array.isArray(tiles) || tiles.length !== TILES) throw new Error(`Give ${TILES} tiles`);
  const words = tiles.map((t, i) => {
    const w = typeof t === 'string' && t.length <= 64 ? cleanText(t) : '';
    if (!TILE.test(w) || textProblem(w, { longest: LONGEST_TILE, words: 3, digits: false }))
      throw new Error(`Tile ${i + 1} needs one to three words in ${LONGEST_TILE} letters`);
    return w;
  });
  if (new Set(words.map((w) => w.toLowerCase())).size !== TILES)
    throw new Error(`Give ${TILES} different tiles`);
  if (!Array.isArray(examples) || examples.length > MOST_EXAMPLES)
    throw new Error(`Give at most ${MOST_EXAMPLES} examples`);
  const notes = examples.map((x, i) => {
    const pieces = typeof x === 'string' && x.length <= 400 ? piecesOf(x, words) : null;
    if (!pieces) throw new Error(`Example ${i + 1} uses words that aren't tiles`);
    const why = noteProblem(pieces, words);
    if (why) throw new Error(`Example ${i + 1}: ${why}`);
    return noteText(pieces, words);
  });
  if (new Set(notes.map(foldText)).size !== notes.length)
    throw new Error('Give different examples');
  return { prompt: cleanText(prompt as string), tiles: words, examples: notes };
}

/** A note for a computer to put up: one written for these tiles, or any three that pass. */
export function anyNote(
  prompt: string,
  tiles: string[],
  content: unknown,
  random: Random,
): Piece[] {
  const given = content ? readDay(content) : null;
  let known = given && given.tiles.join() === tiles.join() ? given.examples : [];
  if (!known.length) {
    const i = blocks.findIndex((b) => b.startsWith(`${prompt}\n${tiles.join(', ')}\n`));
    if (i >= 0) known = dayAt(i).examples;
  }
  if (known.length) return piecesOf(random.pick(known), tiles)!;
  const order = random.shuffle(tiles.map((_, i) => i));
  for (let k = 0; k < TILES; k++) {
    const note = [0, 1, 2].map((j): Piece => [order[(k + j) % TILES], '']);
    if (!noteProblem(note, tiles)) return note;
  }
  return [
    [0, ''],
    [1, ''],
    [2, ''],
  ];
}
