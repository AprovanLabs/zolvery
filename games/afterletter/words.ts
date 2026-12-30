import { dayNumber, type Random } from 'zolvery';
import racks from './racks.txt';
import list from './words.txt';

export const VOWELS = 'aeiou';
export const CONSONANTS = 'bcdfghlmnprst';
export const TURNS = 6;
export const SHORTEST = 3;
export const LONGEST = 7;
/** Points for a word, by length. */
export const POINTS = [0, 0, 0, 2, 4, 7, 11, 16];

export const isVowel = (l: string) => VOWELS.includes(l);

/** The letter a tile shows after it is used. */
export function after(l: string): string {
  const ring = isVowel(l) ? VOWELS : CONSONANTS;
  return ring[(ring.indexOf(l) + 1) % ring.length];
}

// The list holds one line per length, from three letters up, with sorted
// words run together. The rules load afresh on every move, so lookups read
// the text directly.
function span(n: number): [number, number] {
  let from = 0;
  for (let k = SHORTEST; k < n; k++) from = list.indexOf('\n', from) + 1;
  return [from, list.indexOf('\n', from)];
}

export function isWord(word: string): boolean {
  const n = word.length;
  if (n < SHORTEST || n > LONGEST) return false;
  const [from, to] = span(n);
  let lo = 0;
  let hi = (to - from) / n - 1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    const at = list.slice(from + mid * n, from + mid * n + n);
    if (at === word) return true;
    if (at < word) lo = mid + 1;
    else hi = mid - 1;
  }
  return false;
}

/** Tiles that spell `word`, or null when the letters aren't there. */
export function tilesFor(rack: string, word: string): number[] | null {
  const used: number[] = [];
  for (const l of word) {
    let i = rack.indexOf(l);
    while (i >= 0 && used.includes(i)) i = rack.indexOf(l, i + 1);
    if (i < 0) return null;
    used.push(i);
  }
  return used;
}

export const spell = (rack: string, tiles: readonly number[]) => tiles.map((i) => rack[i]).join('');

/** The rack after `tiles` are used. */
export function advance(rack: string, tiles: readonly number[]): string {
  let out = '';
  for (let i = 0; i < rack.length; i++) out += tiles.includes(i) ? after(rack[i]) : rack[i];
  return out;
}

/** Why `tiles` can't be played, or null when they can. */
export function problem(rack: string, tiles: unknown): string | null {
  if (!Array.isArray(tiles) || tiles.length < SHORTEST) return 'Use at least three letters';
  if (tiles.length > LONGEST) return 'Use seven letters at most';
  for (let k = 0; k < tiles.length; k++) {
    const i = tiles[k];
    if (!Number.isInteger(i) || i < 0 || i >= rack.length || tiles.indexOf(i) !== k)
      return 'Use each letter once';
  }
  const word = spell(rack, tiles);
  return isWord(word) ? null : `${word.toUpperCase()} isn't in the word list`;
}

export interface Turn {
  /** Empty when the turn was skipped. */
  word: string;
  tiles: number[];
}

export const points = (word: string) => POINTS[word.length] ?? 0;
export const total = (turns: readonly Turn[]) => turns.reduce((s, t) => s + points(t.word), 0);

// Each line holds ten letters, a two-digit goal, and six sample words,
// padded with dots. All were generated for this game.
const STRIDE = 60;
export const RACKS = Math.floor(racks.length / STRIDE);

export interface Deal {
  start: string;
  goal: number;
  sample: string[];
}

export function deal(i: number): Deal {
  const line = racks.slice(i * STRIDE, i * STRIDE + STRIDE - 1);
  return {
    start: line.slice(0, 10),
    goal: Number(line.slice(10, 12)),
    sample: line.slice(12).replace(/\.+$/, '').split(' '),
  };
}

/** Each day takes the next set of letters. */
export const forDay = (day: string) => deal(((dayNumber(day) % RACKS) + RACKS) % RACKS);
export const draw = (random: Random) => deal(random.int(0, RACKS - 1));
