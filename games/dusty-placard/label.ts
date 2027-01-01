// What a museum label may say, and the help shown while one is written.
import {
  cleanText,
  foldText,
  SCENE,
  type Scene,
  sameWord,
  type TextLimits,
  textProblem,
  wordKey,
} from 'zolvery';

export const MOST = 15;
export const FEWEST = 3;
export const LONGEST = 110;
export const LIMITS: TextLimits = { longest: LONGEST, words: MOST, noun: 'label' };

/** One day's object. */
export interface Exhibit {
  name: string;
  /** Other words that give the object away. */
  also: string[];
  scene: Scene;
  examples: string[];
}

export const countWords = (text: string) => {
  const t = cleanText(text);
  return t ? t.split(' ').length : 0;
};

const plural = (n: number) => `${n} ${n === 1 ? 'word' : 'words'}`;

/** Why a label can't go on display, or null when it can. */
export function labelProblem(raw: unknown, name: string): string | null {
  if (typeof raw === 'string' && raw.length <= LONGEST * 4) {
    const over = countWords(raw) - MOST;
    if (over > 0) return `Trim ${plural(over)}`;
  }
  const why = textProblem(raw, LIMITS);
  if (why) return why;
  const text = cleanText(raw as string);
  if (sameWord(text, name)) return "The curator doesn't know what it's called";
  if (countWords(text) < FEWEST) return `Use at least ${FEWEST} words`;
  return null;
}

/** A label as it goes on display, opening with a capital. */
export function tidy(raw: string): string {
  const t = cleanText(raw);
  const up = t.charAt(0).toUpperCase() + t.slice(1);
  return up.length > LONGEST ? t : up;
}

/** The word in a label that gives the object away, if any. */
export function giveaway(text: string, name: string, also: readonly string[]): string | null {
  const words = foldText(text).split(' ').filter(Boolean);
  // Runs of up to three words, so "tea pot" is "teapot".
  const seen = new Set<string>();
  for (let i = 0; i < words.length; i++)
    for (let n = 1; n <= 3 && i + n <= words.length; n++)
      seen.add(wordKey(words.slice(i, i + n).join(' ')));
  for (const term of [name, ...also]) {
    const want = wordKey(term);
    if (want && seen.has(want)) return term.toLowerCase();
  }
  return null;
}

/** Questions to get a stuck curator going. */
export const ANGLES = [
  'What ceremony was it used in?',
  'Which animal did they think it belonged to?',
  'What did royalty use it for?',
  'What does its shape remind you of?',
  'Who was forbidden to touch it?',
  'What would a giant use it for?',
  'What could go wrong if you used it?',
  'What was it worn as?',
  'Which god did it honor?',
  'What game was it a piece of?',
  'What crime was it evidence of?',
  'What sound did they think it made?',
  'Where was it dug up?',
  'What did it protect its owner from?',
  'What do scholars still argue about?',
  'Why was it a terrible gift?',
];

const CHATTY =
  /^(i think|i guess|maybe|this is|it is|its|its a|this was|it was|it looks like|looks like)\b/;

/** Advice for a label in progress. `warn` marks a nudge worth heeding. */
export function advice(
  text: string,
  name: string,
  also: readonly string[],
): { say: string; warn?: boolean } {
  const n = countWords(text);
  if (!n) return { say: 'What did a baffled curator think this was?' };
  const told = giveaway(text, name, also);
  if (told) return { say: `The curator has never heard of "${told}".`, warn: true };
  if (n < FEWEST) return { say: `${plural(FEWEST - n)} more to go.` };
  if (n === MOST) return { say: 'Not one more word fits on the placard.' };
  if (n >= MOST - 3) return { say: `Room for ${plural(MOST - n)} more.` };
  if (CHATTY.test(foldText(text))) return { say: 'Try opening like a museum: "Ceremonial…"' };
  return { say: 'Sounds scholarly. Ready to hang.' };
}

const SHAPE = 'Content is {"name": "...", "scene": {...}, "examples": ["..."]}';
const isText = (v: unknown, most: number): v is string =>
  typeof v === 'string' && v.trim().length > 0 && v.length <= most;

/** Reads a day's object and throws on anything else. */
export function readExhibit(content: unknown): Exhibit {
  if (!content || typeof content !== 'object' || Array.isArray(content)) throw new Error(SHAPE);
  const { name, also = [], scene, examples = [] } = content as Partial<Exhibit>;
  if (!isText(name, 40)) throw new Error(SHAPE);
  if (
    !scene ||
    typeof scene !== 'object' ||
    !(typeof scene.width === 'number' && scene.width >= 10 && scene.width <= SCENE.side) ||
    !(typeof scene.height === 'number' && scene.height >= 10 && scene.height <= SCENE.side) ||
    !Array.isArray(scene.shapes) ||
    !scene.shapes.length ||
    scene.shapes.length > SCENE.shapes ||
    !scene.shapes.every((h) => h && typeof h === 'object')
  )
    throw new Error('The object needs a scene to draw');
  if (!Array.isArray(also) || also.length > 8 || !also.every((a) => isText(a, 30)))
    throw new Error('also lists up to 8 other names');
  if (!Array.isArray(examples) || examples.length > 10) throw new Error('At most 10 examples');
  examples.forEach((e, i) => {
    const why = labelProblem(e, name);
    if (why) throw new Error(`Example ${i + 1}: ${why}`);
  });
  return { name, also, scene, examples };
}
