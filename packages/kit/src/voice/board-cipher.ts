// Reads spoken guesses in a cipher: "7 is E", "X stands for T", "word 3 is house".
import {
  cantFill,
  cantSet,
  guessAt,
  isLettered,
  keyName,
  type MiniBoardCommand,
  type MiniCipherPlay,
} from '../mini/areas/board-play';
import { isBare, letterAt, onlyLetter, type SpokenLetter, spelledAt } from './board-letters';
import { numberAt, ordinalOf, plainWords, SOUNDS } from './words';

/** What a command in a cipher asks for. */
export type CipherReading =
  | { do: MiniBoardCommand[]; doubt?: true }
  /** A sign chosen, waiting for its letter. */
  | { key: number }
  /** A word chosen, waiting for what it says. */
  | { word: number }
  | { no: string };

export type CipherStep = { key: number } | { word: number };

const set = (t: string) => new Set(t.trim().split(/\s+/));

const LEAD =
  /^(?:(?:um+|uh+|er|erm|hmm+|ok|okay|alright|well|so|and|now|then|please|maybe|perhaps|probably|actually|i think|i guess|i believe|i reckon|i bet|i'd say|i would say|i'm guessing|i'm thinking|let's say|lets say|let's try|let's|lets|let me|i'll|i will|i want to|i wanna|try|guess that|that)\s+)+/;
const TRAIL = /(?:\s+(?:please|maybe|probably|perhaps|i think|i guess|instead|now|thanks))+$/;

const LINKS = [
  'stands for',
  'stand for',
  'standing for',
  'is equal to',
  'equal to',
  'equals',
  'equal',
  'equaling',
  'should be',
  'must be',
  'could be',
  'might be',
  'may be',
  'has to be',
  'is probably',
  'is maybe',
  'is actually',
  'is for',
  'is now',
  'is really',
  'will be',
  'would be',
  'decodes to',
  'decodes as',
  'translates to',
  'translates as',
  'maps to',
  'turns into',
  'corresponds to',
  'represents',
  'represent',
  'becomes',
  'become',
  'means',
  'mean',
  'makes',
  'spells',
  'reads',
  'says',
  'gets',
  'goes to',
  'is',
  'was',
  'be',
  'to',
  'as',
  'into',
  'with',
  'for',
  'in',
].map((l) => l.split(' '));
const WEAK = set('be to as into with for in');

const CHOOSES = set('choose pick select');
const SETS = set(
  'set make change turn map replace swap assign decode translate convert mark guess try',
);
const PUTS = set('put place write enter type fill insert use add assign');
const INTO = set('in into for on at under over as to inside');
const CLEARS = set('clear erase remove delete wipe unset unfill empty blank reset scratch');
const KEYWORDS = set(
  'number numbers code coded cipher coded letter letters sign symbol square box cell the all every each',
);

/** Words that are talk or commands when said alone. */
const TALK =
  set(`hint hints clue clues check undo clear reset restart help stop cancel back next done
finish quit yes yeah yep no nope okay ok sure what why who how huh hmm wow oops cool nice great
really pardon hello hey bye please maybe again never nothing wait sorry thanks thank hold
letter letters word words guess solve reveal verify confirm options`);

function wordsOf(heard: string): string[] {
  return plainWords(
    heard
      .toLowerCase()
      .replace(/->|→|=>|=/g, ' equals ')
      .replace(/(\d)([a-z])\b/g, '$1 $2')
      .replace(/\b([a-z])(\d)/g, '$1 $2')
      .replace(/\b(\d+)(?:'s|s)\b/g, '$1 is')
      .replace(/\b([a-z])['’]s\b/g, '$1 is'),
  )
    .split(' ')
    .filter(Boolean);
}

function trim(w: string[]): string[] {
  const t = w.join(' ');
  const cut = t.replace(LEAD, '').replace(TRAIL, '');
  return cut ? cut.split(' ') : w;
}

interface Key {
  k: number;
  end: number;
  name: string;
  doubt?: true;
}

function keyAt(p: MiniCipherPlay, w: readonly string[], i: number, loose = false): Key | null {
  let j = i;
  while (KEYWORDS.has(w[j]) && j < w.length - 1) j++;
  if (isLettered(p)) {
    const l = letterAt(w, j, loose);
    return l
      ? {
          k: p.keys.indexOf(l.letter),
          end: l.end,
          name: l.letter,
          ...(l.doubt ? { doubt: true } : {}),
        }
      : null;
  }
  let n = numberAt(w, j);
  if (!n && (j > i || loose) && Object.hasOwn(SOUNDS, w[j] ?? '') && SOUNDS[w[j]] !== '0')
    n = { n: Number(SOUNDS[w[j]]), end: j + 1 };
  return n ? { k: p.keys.indexOf(`${n.n}`), end: n.end, name: `${n.n}` } : null;
}

const missing = (p: MiniCipherPlay, key: Key) =>
  isLettered(p)
    ? `There's no ${keyName(key.name)} in the code`
    : `There's no number ${key.name} here`;

function linkAt(w: readonly string[], i: number): { end: number; weak: boolean } | null {
  for (const l of LINKS)
    if (l.every((x, k) => w[i + k] === x))
      return { end: i + l.length, weak: l.length === 1 && WEAK.has(l[0]) };
  return null;
}

interface Pair {
  key: Key;
  l: SpokenLetter;
  end: number;
}

/** "7 is E" or "7 E" from word `i`. */
function pairAt(p: MiniCipherPlay, w: readonly string[], i: number, led: boolean): Pair | null {
  const key = keyAt(p, w, i);
  if (!key) return null;
  const link = linkAt(w, key.end);
  const lettered = isLettered(p);
  const arrow = link && w[key.end] === 'to' && isBare(w[key.end - 1]) && isBare(w[link.end]);
  if (link && (!link.weak || led || !lettered || arrow)) {
    // "7 is an A".
    const at =
      (w[link.end] === 'an' || w[link.end] === 'a') && isBare(w[link.end + 1])
        ? link.end + 1
        : link.end;
    const l = letterAt(w, at, !link.weak || led);
    if (l) return { key, l, end: l.end };
  }
  // "7 E" and "X E".
  const l = letterAt(w, key.end);
  if (!l) return null;
  if (lettered && !(isBare(w[key.end - 1]) && (isBare(w[key.end]) || l.sure)) && !led) return null;
  return { key, l, end: l.end };
}

function pairs(p: MiniCipherPlay, list: Pair[]): CipherReading {
  const gone = list.find((x) => x.key.k < 0);
  if (gone) return { no: missing(p, gone.key) };
  const doubt = list.some((x) => x.l.doubt || x.key.doubt);
  return {
    do: [{ set: list.map((x): [number, string] => [x.key.k, x.l.letter]) }],
    ...(doubt ? { doubt: true } : {}),
  };
}

function readPairs(p: MiniCipherPlay, w: string[]): CipherReading | null {
  const led = SETS.has(w[0]);
  let i = led ? 1 : 0;
  if (led && w[i] === 'that') i++;
  const list: Pair[] = [];
  while (i < w.length) {
    const got = pairAt(p, w, i, led);
    if (!got) return null;
    list.push(got);
    i = got.end;
    if (i < w.length && (w[i] === 'and' || w[i] === 'then')) i++;
  }
  if (list.length > 1 && list.some((x) => x.l.doubt)) return null;
  return list.length ? pairs(p, list) : null;
}

/** "put E in 7", "E for 7", "E 7". */
function readPut(p: MiniCipherPlay, w: string[]): CipherReading | null {
  const led = PUTS.has(w[0]);
  const lettered = isLettered(p);
  if (lettered && !led) return null;
  let i = led ? 1 : 0;
  if (led && (w[i] === 'in' || w[i] === 'down') && w[i + 1] && letterAt(w, i + 1)) i++;
  const l = letterAt(w, i, led);
  if (!l) return null;
  let j = l.end;
  const linked = INTO.has(w[j]) || (w[j] === 'goes' && INTO.has(w[j + 1]));
  if (w[j] === 'goes') j++;
  if (linked) j++;
  else if (lettered) return null;
  const key = keyAt(p, w, j, linked);
  if (!key || key.end !== w.length) return null;
  return pairs(p, [{ key, l, end: key.end }]);
}

function readClear(p: MiniCipherPlay, w: string[]): CipherReading | null {
  let i = 1;
  if (w[0] === 'get' && w[1] === 'rid' && w[2] === 'of') i = 3;
  else if (w[0] === 'take' && (w[1] === 'out' || w[1] === 'off')) i = 2;
  else if (!CLEARS.has(w[0])) return null;
  while (['out', 'off', 'away', 'the', 'guess', 'for', 'from', 'on', 'at', 'in'].includes(w[i]))
    i++;
  if (w[i] === 'letter' && ['for', 'from', 'in', 'on', 'at'].includes(w[i + 1])) i += 2;
  const rest = w.slice(i);
  const key = keyAt(p, rest, 0);
  if (key && key.end === rest.length && (key.k >= 0 || !isLettered(p)))
    return key.k < 0 ? { no: missing(p, key) } : { do: [{ set: [[key.k, '']] }] };
  // "remove the E" names the letter guessed.
  const l = onlyLetter(rest);
  if (!l) return null;
  const held = p.now.indexOf(l.letter);
  if (held >= 0) return { do: [{ set: [[held, '']] }] };
  return key ? { no: missing(p, key) } : { no: `${l.letter.toUpperCase()} isn't used yet` };
}

/** A word said or spelled out. */
function textOf(w: readonly string[]): string | null {
  const s = spelledAt(w, 0);
  if (s && s.end === w.length) return s.text;
  if (w.length !== 1) return null;
  const t = w[0].replace(/'/g, '');
  return /^[a-z]{1,20}$/.test(t) ? t : null;
}

function wordAt(
  p: MiniCipherPlay,
  w: readonly string[],
  i: number,
): { n: number; end: number } | null {
  let j = w[i] === 'the' ? i + 1 : i;
  if (w[j] === 'word') {
    j += w[j + 1] === 'number' ? 2 : 1;
    const n = numberAt(w, j);
    if (n) return { n: n.n - 1, end: n.end };
    if (Object.hasOwn(SOUNDS, w[j] ?? '') && SOUNDS[w[j]] !== '0')
      return { n: Number(SOUNDS[w[j]]) - 1, end: j + 1 };
    return null;
  }
  const nth = w[j] === 'last' || w[j] === 'final' ? p.words.length : ordinalOf(w[j]);
  return nth !== null && w[j + 1] === 'word' ? { n: nth - 1, end: j + 2 } : null;
}

const one = (c: MiniBoardCommand, doubt = false): CipherReading => ({
  do: [c],
  ...(doubt ? { doubt: true } : {}),
});

/** The words `text` could fill, judged only by what the player sees. */
function fitting(p: MiniCipherPlay, text: string, among?: number[]): CipherReading | null {
  const seen = new Set<string>();
  const hits: number[] = [];
  (among ?? p.words.map((_, k) => k)).forEach((k) => {
    const id = p.words[k].join();
    if (seen.has(id) || cantFill(p, k, text, true)) return;
    seen.add(id);
    hits.push(k);
  });
  if (!hits.length) return null;
  // Words with more letters known are the likelier aim. That is on screen for all to see.
  const known = (k: number) => p.words[k].filter((x) => guessAt(p, x)).length;
  const top = Math.max(...hits.map(known));
  const best = hits.length > 3 ? hits.filter((k) => known(k) === top) : hits;
  if (best.length > 3) return { no: `${text.toUpperCase()} fits several words. Say which one` };
  return { do: best.map((k): MiniBoardCommand => ({ word: [k, text] })), doubt: true };
}

/** A coded word spelled out, or its numbers. */
function codedAt(p: MiniCipherPlay, w: readonly string[]): number | null {
  const keys: number[] = [];
  for (let i = 0; i < w.length; ) {
    if (isLettered(p)) {
      const l = letterAt(w, i);
      if (!l) return null;
      keys.push(p.keys.indexOf(l.letter));
      i = l.end;
    } else {
      const n = numberAt(w, i);
      if (!n) return null;
      keys.push(p.keys.indexOf(`${n.n}`));
      i = n.end;
    }
  }
  if (keys.length < 2) return null;
  const k = p.words.findIndex((x) => x.join() === keys.join());
  return k < 0 ? null : k;
}

function readWord(p: MiniCipherPlay, w: string[]): CipherReading | null {
  const led = PUTS.has(w[0]) || SETS.has(w[0]) || w[0] === 'spell';
  const i = led ? 1 : 0;
  const at = wordAt(p, w, i);
  if (at) {
    if (at.n < 0 || at.n >= p.words.length) return { no: `There is no word ${at.n + 1}` };
    if (at.end === w.length) return { word: at.n };
    const link = linkAt(w, at.end);
    const text = textOf(w.slice(link?.end ?? at.end));
    return text ? one({ word: [at.n, text] }) : null;
  }
  // "house for word 3".
  for (let j = i + 1; j < w.length; j++) {
    if (!INTO.has(w[j])) continue;
    const to = wordAt(p, w, j + 1);
    const text = to && to.end === w.length ? textOf(w.slice(i, j)) : null;
    if (text) return one({ word: [to!.n, text] });
  }
  // "x q z is the".
  for (let j = i + 2; j < w.length - 1; j++) {
    const link = linkAt(w, j);
    if (!link || link.weak) continue;
    const k = codedAt(p, w.slice(i, j));
    const text = k === null ? null : textOf(w.slice(link.end));
    if (text) return one({ word: [k!, text] });
  }
  // "the word is house", "the four letter word is house", "spell house".
  const t = w.join(' ');
  const m =
    /^(?:(?:the|a|that|this|one) )?(?:(\w+) letter )?word (?:is|was|could be|might be|must be|should be|spells) (.+)$/.exec(
      t,
    ) ?? /^(?:spell|write|enter|fill in|try the word|the answer is)() (.+)$/.exec(t);
  if (!m) return null;
  const text = textOf(m[2].split(' '));
  if (!text || text.length < 2) return null;
  const len = m[1] ? numberAt([m[1]], 0)?.n : undefined;
  if (len !== undefined && len !== text.length)
    return { no: `${text.toUpperCase()} has ${text.length} letters` };
  const r = fitting(p, text);
  if (!r) return { no: `${text.toUpperCase()} doesn't fit any open word` };
  // Named outright and fitting one word, it needs no question.
  return 'do' in r && r.do.length === 1 ? { do: r.do } : r;
}

/** Reads a guess in a cipher. `step` is a sign or word chosen before. */
export function readCipher(
  p: MiniCipherPlay,
  heard: string,
  step?: CipherStep,
): CipherReading | null {
  const raw = wordsOf(heard);
  if (!raw.length) return null;
  const w = trim(raw);

  if (step && 'key' in step) {
    let rest = w;
    if (rest.length > 1 && (PUTS.has(rest[0]) || SETS.has(rest[0]) || rest[0] === 'guess'))
      rest = rest.slice(1);
    if (rest.length > 1 && (rest[0] === 'it' || rest[0] === "it's" || rest[0] === "that's"))
      rest = rest.slice(1);
    const link = rest.length > 1 ? linkAt(rest, 0) : null;
    if (link && onlyLetter(rest.slice(link.end), true)) rest = rest.slice(link.end);
    const l = onlyLetter(rest, true) ?? onlyLetter(raw, true);
    if (l) return one({ set: [[step.key, l.letter]] }, !!l.doubt);
    if (rest.length === 1 && CLEARS.has(rest[0])) return one({ set: [[step.key, '']] });
  }
  if (step && 'word' in step) {
    const link = linkAt(w, w[0] === 'it' ? 1 : 0);
    const text = textOf(raw) ?? textOf(w.slice(link?.end ?? 0));
    if (text && !(TALK.has(text) && cantFill(p, step.word, text)))
      return one({ word: [step.word, text] });
  }

  const r = readClear(p, w) ?? readWord(p, w) ?? readPairs(p, w) ?? readPut(p, w);
  if (r) return r;

  // A sign alone.
  const led = CHOOSES.has(w[0]) || (w[0] === 'go' && w[1] === 'to');
  const from = !led ? 0 : w[0] === 'go' ? 2 : 1;
  const key = keyAt(p, w, from);
  if (key && key.end === w.length) {
    const plainKey =
      !isLettered(p) || led || from < key.end - 1 || isBare(w[from]) || !!letterAt(w, from)?.sure;
    if (plainKey) {
      if (key.k < 0) return { no: missing(p, key) };
      return p.fixed.includes(key.k) ? { no: cantSet(p, key.k, 'a') } : { key: key.k };
    }
  }
  return null;
}

/** A lone word that fits an open place, offered as a question. */
export function guessCipher(p: MiniCipherPlay, heard: string): CipherReading | null {
  const w = trim(wordsOf(heard));
  const led = w.length === 2 && (w[0] === 'try' || w[0] === 'guess');
  const text = textOf(led ? w.slice(1) : w);
  if (!text || text.length < 3 || TALK.has(text) || letterAt([text], 0, true)) return null;
  const r = fitting(p, text);
  return r && ('do' in r || led) ? r : null;
}
