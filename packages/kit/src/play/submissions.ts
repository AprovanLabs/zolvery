// Rounds where everyone submits at once and the entries are revealed together,
// with checks for text players write and forgiving matching of words.
import type { Seat } from '../api';
import { refuse } from '../core';
import { awaitingVotes, type Ballot, castVote, hasVoted, privateVotes, votesBySeat } from './roles';
import { hasLink, hasPhone, unfit } from './screen';

// Submitting

/**
 * Adds a seat's entry to a list of `Ballot`s in place and returns whether
 * every seat in `from` has now submitted. Refuses a second entry and seats
 * outside `from`. Use `awaitingVotes(entries, from)` for `turn`.
 */
export function submitEntry<T>(
  entries: Ballot<T>[],
  seat: Seat,
  entry: T,
  from: readonly Seat[],
): boolean {
  if (!from.includes(seat)) refuse("You aren't submitting this time");
  if (hasVoted(entries, seat)) refuse('You have already submitted');
  castVote(entries, seat, entry);
  return awaitingVotes(entries, from).length === 0;
}

/**
 * Submits `fill(seat)` for every seat in `from` that hasn't, as in
 * `carryOn.play`. Returns the seats filled in.
 */
export function fillEntries<T>(
  entries: Ballot<T>[],
  from: readonly Seat[],
  fill: (seat: Seat) => T,
): Seat[] {
  const missing = awaitingVotes(entries, from);
  for (const seat of missing) castVote(entries, seat, fill(seat));
  return missing;
}

/** What one viewer may see of a round of entries. */
export interface EntriesSeen<T> {
  /** Whether each seat has submitted, by seat. */
  ready: boolean[];
  /** Each seat's entry by seat, or null where there is none or it stays hidden. */
  entries: (T | null)[];
}

export interface EntriesOpen {
  /** Shows every entry, as once all are in. Defaults to false. */
  open?: boolean;
  /** Seats whose entries this viewer may also see before then. */
  shared?: (seat: Seat) => boolean;
  /**
   * Lets spectators see open entries. Defaults to false, which keeps what
   * players write or draw among the seated players.
   */
  watchers?: boolean;
}

/** Who has submitted and the entries `me` may see, for `view`. */
export function entriesSeen<T>(
  entries: readonly Ballot<T>[],
  seats: number,
  me: Seat | null,
  { open = false, shared, watchers = false }: EntriesOpen = {},
): EntriesSeen<T> {
  const ready: boolean[] = [];
  for (let i = 0; i < seats; i++) ready.push(hasVoted(entries, i));
  const all = open && (me !== null || watchers);
  const seen = all ? entries : me === null ? [] : privateVotes(entries, me, shared);
  return { ready, entries: votesBySeat(seen, seats) };
}

/** Entries that count as the same. */
export interface EntryGroup<T> {
  /** The first entry of the group. */
  entry: T;
  /** Who submitted it, in seat order. */
  seats: Seat[];
}

/**
 * Gathers entries that match, largest group first. By default text matches
 * by `sameWord` and anything else by equality. Groups of one are the unique
 * entries, and larger groups are the duplicates.
 */
export function groupEntries<T>(
  entries: readonly Ballot<T>[],
  alike: (a: T, b: T) => boolean = (a, b) =>
    typeof a === 'string' && typeof b === 'string' ? sameWord(a, b) : a === b,
): EntryGroup<T>[] {
  const groups: { entry: T; seats: Seat[]; all: T[] }[] = [];
  for (const e of entries.slice().sort((a, b) => a.seat - b.seat)) {
    const g = groups.find((x) => x.all.some((v) => alike(v, e.vote)));
    if (g) {
      g.seats.push(e.seat);
      g.all.push(e.vote);
    } else groups.push({ entry: e.vote, seats: [e.seat], all: [e.vote] });
  }
  return groups
    .map(({ entry, seats }) => ({ entry, seats }))
    .sort((a, b) => b.seats.length - a.seats.length || a.seats[0] - b.seats[0]);
}

// Written text

export interface TextLimits {
  /** Most characters. Defaults to 20 for one word and 60 otherwise, at most 200. */
  longest?: number;
  /** Fewest characters. Defaults to 1. */
  shortest?: number;
  /** Most words. 1 takes a single word. Defaults to 12. */
  words?: number;
  /** Allows digits. Defaults to false for one word and true otherwise. */
  digits?: boolean;
  /** What the text is called in messages, such as "clue". Defaults to "answer". */
  noun?: string;
}

/** The most characters `readText` takes under these limits. */
export const longestText = (l: TextLimits = {}): number =>
  Math.min(200, l.longest ?? (l.words === 1 ? 20 : 60));

/** Tidies typed text: single spaces, plain apostrophes and hyphens. */
export const cleanText = (raw: string): string =>
  raw
    .normalize('NFKC')
    .replace(/[‘’ʼ]/g, "'")
    .replace(/[‐-―]/g, '-')
    .replace(/[“”]/g, '"')
    .replace(/\s+/g, ' ')
    .trim();

const WORD = /^[\p{L}\p{N}][\p{L}\p{M}\p{N}]*(?:['-][\p{L}\p{M}\p{N}]+)*$/u;
const PHRASE = /^[\p{L}\p{M}\p{N} '".,!?;:&()/+%$#-]+$/u;

/**
 * Why text a player wrote can't be shown to others, or null when it can.
 * Refuses links, phone numbers, hidden characters, and offensive words.
 */
export function textProblem(raw: unknown, l: TextLimits = {}): string | null {
  const noun = l.noun ?? 'answer';
  const one = l.words === 1;
  const most = longestText(l);
  const empty = one ? `Write one word for your ${noun}` : `Write your ${noun}`;
  if (typeof raw !== 'string') return empty;
  if (raw.length > most * 4) return `Keep your ${noun} to ${most} characters`;
  const text = cleanText(raw);
  if (!text) return empty;
  if (text.length > most) return `Keep your ${noun} to ${most} characters`;
  if (hasLink(text)) return 'Leave out links';
  if (hasPhone(text)) return 'Leave out long numbers';
  if (/[\u115f\u1160\u3164\uffa0]|\p{M}{3}/u.test(text)) return 'Use ordinary letters';
  const count = text.split(' ').length;
  if (one && count > 1) return 'Use just one word';
  if (count > (l.words ?? 12)) return `Use ${l.words ?? 12} words or fewer`;
  if (!(l.digits ?? !one) && /\p{N}/u.test(text)) return 'Use letters only';
  if (!(one ? WORD : PHRASE).test(text) || !/[\p{L}\p{N}]/u.test(text))
    return one ? 'Use letters only' : 'Use letters, numbers, and plain punctuation';
  if (text.length < (l.shortest ?? 1)) return `Use at least ${l.shortest} letters`;
  if (unfit(text)) return `Choose a different ${noun}`;
  return null;
}

/** Text from a move, tidied and checked. Refuses what `textProblem` rejects. */
export function readText(raw: unknown, l: TextLimits = {}): string {
  const problem = textProblem(raw, l);
  if (problem) refuse(problem);
  return cleanText(raw as string);
}

// Matching words

const FOLD: Record<string, string> = { ø: 'o', ł: 'l', đ: 'd', ß: 'ss', æ: 'ae', œ: 'oe', ı: 'i' };

/** Lowercase text without accents or punctuation, its words split by single spaces. */
export function foldText(text: string): string {
  let t = text.toLowerCase();
  if (/[^ -~]/.test(t)) {
    t = t.normalize('NFD').replace(/[\u0300-\u036f]/g, '');
    t = t.replace(/[øłđßæœı]/g, (c) => FOLD[c]);
    t = t.replace(/['’]/g, '').replace(/[^\p{L}\p{M}\p{N}]+/gu, ' ');
  } else t = t.replace(/'/g, '').replace(/[^a-z0-9]+/g, ' ');
  return t.trim();
}

const IRREGULAR: Record<string, string> = {
  men: 'man',
  women: 'woman',
  children: 'child',
  feet: 'foot',
  teeth: 'tooth',
  mice: 'mouse',
  geese: 'goose',
  oxen: 'ox',
  cacti: 'cactus',
  fungi: 'fungus',
  dice: 'die',
  knives: 'knife',
  wives: 'wife',
  lives: 'life',
  leaves: 'leaf',
  wolves: 'wolf',
  halves: 'half',
  shelves: 'shelf',
  loaves: 'loaf',
  thieves: 'thief',
  elves: 'elf',
  calves: 'calf',
  scarves: 'scarf',
  hooves: 'hoof',
  cookies: 'cookie',
  movies: 'movie',
  zombies: 'zombie',
  brownies: 'brownie',
  calories: 'calorie',
  smoothies: 'smoothie',
  hoodies: 'hoodie',
  rookies: 'rookie',
  selfies: 'selfie',
  goalies: 'goalie',
  hippies: 'hippie',
  genies: 'genie',
  quizzes: 'quiz',
  scarfs: 'scarf',
  hoofs: 'hoof',
  wharves: 'wharf',
  dwarves: 'dwarf',
  grey: 'gray',
  theatre: 'theater',
  centre: 'center',
  metre: 'meter',
  doughnut: 'donut',
  doughnuts: 'donut',
  pyjamas: 'pajama',
  plough: 'plow',
  aeroplane: 'airplane',
  jewellery: 'jewelry',
  tyre: 'tire',
  tyres: 'tire',
  moustache: 'mustache',
  omelette: 'omelet',
  yoghurt: 'yogurt',
  programme: 'program',
  catalogue: 'catalog',
  cosy: 'cozy',
  mould: 'mold',
  defence: 'defense',
  offence: 'offense',
  licence: 'license',
};
const WHOLE = new Set(
  'news series species lens atlas chaos gas bus plus yes this his has was does always perhaps sometimes whereas christmas tennis chess maths physics gymnastics athletics measles pants jeans shorts scissors glasses goggles clothes'.split(
    ' ',
  ),
);

/** The singular of one folded word. */
function singular(w: string): string {
  if (Object.hasOwn(IRREGULAR, w)) return IRREGULAR[w];
  if (w.length < 4 || w.charCodeAt(w.length - 1) !== 115 || WHOLE.has(w)) return w;
  if (/(ss|us|is)$/.test(w)) return w;
  if (w.length > 4 && w.endsWith('ies')) return `${w.slice(0, -3)}y`;
  if (w.length > 4 && /(ch|sh|x|z|ss)es$/.test(w)) return w.slice(0, -2);
  if (
    /^(potat|tomat|her|ech|tornad|volcan|vet|torped|domin|buffal|mang|carg|mosquit|hal|embarg)oes$/.test(
      w,
    )
  )
    return w.slice(0, -2);
  const one = w.slice(0, -1);
  return Object.hasOwn(IRREGULAR, one) ? IRREGULAR[one] : one;
}

const spelled = (w: string) =>
  w.length > 4
    ? w
        .replace(
          /(col|fav|hon|hum|flav|harb|lab|neighb|rum|arm|behavi|vap|od|sav|val|vig)our/g,
          '$1or',
        )
        .replace(/is(e|ed|ing|ation)$/, (m, e) => (w.length > 6 ? `iz${e}` : m))
        .replace(/(trav|canc|jew|mod|couns|marv|quarr|sign|fu|du)ell/g, '$1el')
    : w;

/**
 * Text reduced so that spellings of the same thing agree: case, accents,
 * spacing, a leading "the", plurals, and common British spellings are ignored.
 */
export function wordKey(text: string): string {
  let words = foldText(text).split(' ');
  if (words.length > 1 && (words[0] === 'the' || words[0] === 'a' || words[0] === 'an'))
    words = words.slice(1);
  return words.map((w) => spelled(singular(w))).join('');
}

/** Whether two texts are the same word or phrase, ignoring case, plurals, and spelling variants. */
export const sameWord = (a: string, b: string): boolean => wordKey(a) === wordKey(b);

/** The root of a word without common endings: "running" and "runner" give "run". */
export function wordRoot(text: string): string {
  let w = wordKey(text);
  const cut = (end: string, least = 3) => {
    if (!w.endsWith(end) || w.length - end.length < least) return false;
    w = w.slice(0, -end.length);
    return true;
  };
  if (cut('ingly') || cut('ing') || cut('ers') || cut('er') || cut('ed')) {
    if (/([b-df-hj-np-tv-z])\1$/.test(w) && !/(ll|ss|ff)$/.test(w)) w = w.slice(0, -1);
  } else if (cut('ness', 4) || cut('ful', 3) || cut('less', 4)) {
    if (w.endsWith('i')) w = `${w.slice(0, -1)}y`;
  } else if (w.endsWith('ily') && w.length > 5) w = `${w.slice(0, -3)}y`;
  else cut('ly', 4);
  if (w.length > 4 && /([b-df-hj-np-tv-z])\1y$/.test(w))
    w = w.slice(0, /(ll|ss|ff)y$/.test(w) ? -1 : -2);
  if (w.length > 3 && /[ey]$/.test(w)) w = w.slice(0, -1);
  if (w.length > 3 && w.endsWith('i')) w = w.slice(0, -1);
  return w;
}

/** Endings that make a compound of a three-letter word, as in "sunshine". */
const COMPOUND = new Set(
  'shine light flower set rise burn glasses man men woman house boat fish ball box cake cup pot bed room mate nap way work shop food'.split(
    ' ',
  ),
);

/**
 * Whether two words share a root, as "swim" and "swimmer" or "sun" and
 * "sunshine" do. Use it to keep a clue from giving away the answer.
 */
export function sharesRoot(a: string, b: string): boolean {
  const x = wordKey(a);
  const y = wordKey(b);
  if (!x || !y) return false;
  if (x === y) return true;
  const [short, long] = x.length <= y.length ? [x, y] : [y, x];
  if (short.length >= 4 && (long.startsWith(short) || long.endsWith(short))) return true;
  if (short.length === 3 && long.length >= 6 && long.startsWith(short)) {
    const rest = long.slice(3);
    if (rest === `${short[2]}y` || rest === `${short[2]}er` || COMPOUND.has(rest)) return true;
  }
  const r = wordRoot(x);
  return r.length >= 3 && r === wordRoot(y);
}
/** Edits between two texts, counting a swap of neighbors as one. Gives `max + 1` beyond `max`. */
export function editDistance(a: string, b: string, max = 3): number {
  if (Math.abs(a.length - b.length) > max) return max + 1;
  let before: number[] = [];
  let prev: number[] = [];
  for (let j = 0; j <= b.length; j++) prev.push(j);
  for (let i = 1; i <= a.length; i++) {
    const row = [i];
    let low = i;
    for (let j = 1; j <= b.length; j++) {
      let d = Math.min(prev[j] + 1, row[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1])
        d = Math.min(d, before[j - 2] + 1);
      row.push(d);
      if (d < low) low = d;
    }
    if (low > max) return max + 1;
    before = prev;
    prev = row;
  }
  return Math.min(prev[b.length], max + 1);
}

/**
 * Whether a guess is the answer, forgiving a small typo in longer words: one
 * slip from 5 letters and two from 10.
 */
export function nearWord(guess: string, answer: string): boolean {
  const g = wordKey(guess);
  const a = wordKey(answer);
  if (g === a) return true;
  if (/\d/.test(g + a) && g.replace(/\D/g, '') !== a.replace(/\D/g, '')) return false;
  const n = Math.min(g.length, a.length);
  const max = n < 5 ? 0 : n < 10 ? 1 : 2;
  return max > 0 && editDistance(g, a, max) <= max;
}
