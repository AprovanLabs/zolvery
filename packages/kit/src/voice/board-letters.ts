// Reads single letters out of speech, which often writes them as other words.

import { spokenLetter } from './answers';

const table = (rows: Record<string, string>) => {
  const out = new Map<string, string>();
  for (const [l, ws] of Object.entries(rows)) for (const w of ws.split(' ')) out.set(w, l);
  return out;
};

/** Words of the spelling alphabet. */
const NATO = new Set(
  `alpha alfa bravo charlie charley delta echo foxtrot golf hotel india juliet juliett juliette
  kilo lima mike november oscar papa quebec romeo sierra tango uniform victor whiskey whisky
  xray yankee zulu`.split(/\s+/),
);

/** More ways recognizers write the names of letters. */
const MORE = table({
  a: 'eigh',
  c: 'charley',
  e: 'eee',
  h: 'aych eich',
  j: 'juliette',
  k: 'kae',
  l: 'elle',
  q: 'que kew',
  r: 'arr',
  u: 'yu ewe',
  v: 've',
  w: 'dubya',
});
const known = new Map<string, string | null>();
/** The letter one word names, as free answers read it. */
function named(w: string): string | null {
  const more = MORE.get(w);
  if (more) return more;
  if (w.length < 2 || w.length > 9 || !/^[a-z]+$/.test(w)) return null;
  let l = known.get(w);
  if (l === undefined) {
    l = spokenLetter(w);
    if (known.size < 500) known.set(w, l);
  }
  return l;
}

/** Words that are often a misheard letter. Readings through these are asked about. */
const NEAR = table({
  a: 'hey ae',
  b: 'bay',
  c: 'she',
  d: 'the',
  e: 'he',
  f: 'if half',
  g: 'ji',
  h: 'age each itch edge',
  i: 'hi high',
  j: 'jae',
  k: 'okay ok kate cay',
  l: 'al hell',
  m: 'am him',
  n: 'in and an end ann',
  o: 'or',
  p: 'pi pie',
  q: 'cute',
  r: 'hour',
  s: 'as ass',
  t: 'te',
  u: 'ew hugh',
  v: 'we fee',
  x: 'axe ax eggs',
  y: 'white wide',
  z: 'thee',
});

/** A letter read from speech. */
export interface SpokenLetter {
  letter: string;
  /** The index after it. */
  end: number;
  /** Whether it was read from a word that only sounds alike. */
  doubt?: true;
  /** Whether it was spelled out beyond doubt, as in "bravo" or "b as in boy". */
  sure?: true;
}

const word = (w: string | undefined) => !!w && /^[a-z]+$/.test(w);

function plain(w: readonly string[], i: number, loose: boolean): SpokenLetter | null {
  const x = w[i];
  if (x === undefined) return null;
  if (x === 'double' && ['u', 'you', 'yu'].includes(w[i + 1])) return { letter: 'w', end: i + 2 };
  if (x === 'x' && w[i + 1] === 'ray') return { letter: 'x', end: i + 2, sure: true };
  if (x === 'fox' && w[i + 1] === 'trot') return { letter: 'f', end: i + 2, sure: true };
  if (/^[a-z]$/.test(x)) return { letter: x, end: i + 1 };
  const said = named(x);
  if (said) return { letter: said, end: i + 1, ...(NATO.has(x) ? { sure: true as const } : {}) };
  const near = loose ? NEAR.get(x) : undefined;
  return near ? { letter: near, end: i + 1, doubt: true } : null;
}

/** Where the example word starts in "as in boy", "like boy", or "for boy". */
function example(w: readonly string[], i: number, loose: boolean): number {
  if (w[i] === 'as' && (w[i + 1] === 'in' || w[i + 1] === 'an' || w[i + 1] === 'and'))
    return word(w[i + 2]) ? i + 2 : -1;
  if (w[i] === 'asin' && word(w[i + 1])) return i + 1;
  if (loose && (w[i] === 'like' || w[i] === 'for') && word(w[i + 1])) return i + 1;
  return -1;
}

/**
 * The letter that starts at word `i` of `w`, or null. `loose` also takes
 * words that only sound like a letter, marked `doubt`.
 */
export function letterAt(w: readonly string[], i: number, loose = false): SpokenLetter | null {
  let j = i;
  let led = false;
  if (w[j] === 'the' && w[j + 1] === 'letter') j++;
  if (['letter', 'capital', 'uppercase', 'lowercase'].includes(w[j]) && w[j + 1] !== undefined) {
    j++;
    led = true;
  }
  // "as in boy" alone.
  const alone = example(w, j, false);
  if (alone >= 0) return { letter: w[alone][0], end: alone + 1, sure: true };
  const got = plain(w, j, loose || led);
  if (!got) return null;
  const eg = example(w, got.end, loose);
  if (eg >= 0) {
    const first = w[eg][0];
    // The example settles a misheard letter.
    if (first === got.letter || w[got.end].startsWith('as') || (got.doubt && w[got.end] === 'like'))
      return { letter: first, end: eg + 1, sure: true };
  }
  return got;
}

/** The one letter `words` say and nothing else. */
export function onlyLetter(words: readonly string[], loose = false): SpokenLetter | null {
  const got = letterAt(words, 0, loose);
  return got && got.end === words.length ? got : null;
}

/** Whether a word is written as a single letter. */
export const isBare = (w: string | undefined) => !!w && /^[a-z]$/.test(w);

/** Letters spelled one by one from word `i`, at least two. */
export function spelledAt(w: readonly string[], i: number): { text: string; end: number } | null {
  let text = '';
  let j = i;
  let bare = 0;
  for (;;) {
    const got = plain(w, j, false);
    if (!got) break;
    if (isBare(w[j])) bare++;
    text += got.letter;
    j = got.end;
  }
  return text.length >= 2 && bare >= Math.min(2, text.length) ? { text, end: j } : null;
}
