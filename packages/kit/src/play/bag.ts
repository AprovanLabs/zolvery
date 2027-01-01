// Bags of letter tiles that racks are drawn from. Bags and racks are strings,
// one character per tile. Nothing here changes its arguments.

import type { Random } from '../api';
import { spell, tilesFor } from './tiles';

/** A rack and the bag it draws from. */
export interface LetterDraw {
  rack: string;
  bag: string;
}

/** Keeps the mix of letters in a rack playable. */
export interface LetterBalance {
  /** Fewest vowels a full rack should hold. */
  fewest?: number;
  /** Most vowels a rack should hold. */
  most?: number;
  /** Most copies of one letter in a rack. */
  copies?: number;
  /** The letters counted as vowels. Defaults to `aeiou`. */
  vowels?: string;
}

/**
 * A shuffled bag of letters: `letterBag({ a: 9, b: 2 }, random)`. A string
 * such as `'aaab'` is shuffled as it is.
 */
export function letterBag(mix: Record<string, number> | string, random: Random): string {
  let all = '';
  if (typeof mix === 'string') all = mix;
  else for (const l of Object.keys(mix)) all += l.repeat(Math.max(0, Math.floor(mix[l])));
  return random.shuffle(all.split('')).join('');
}

/** How many letters of `rack` are among `letters`, vowels by default. */
export function countLetters(rack: string, letters = 'aeiou'): number {
  let n = 0;
  for (let i = 0; i < rack.length; i++) if (letters.includes(rack[i])) n++;
  return n;
}

/** `rack` without `letters`, or null when it doesn't hold them all. */
export function withoutLetters(rack: string, letters: string): string | null {
  const used = tilesFor(rack, letters);
  if (!used) return null;
  let out = '';
  for (let i = 0; i < rack.length; i++) if (!used.includes(i)) out += rack[i];
  return out;
}

/** The place in `bag` of the next letter for `rack`, with `left` still to draw. */
function nextLetter(bag: string, rack: string, left: number, b: LetterBalance): number {
  const vowels = b.vowels ?? 'aeiou';
  const have = countLetters(rack, vowels);
  const need = (b.fewest ?? 0) - have >= left;
  const full = have >= (b.most ?? Infinity);
  const copies = b.copies ?? Infinity;
  let fallback = 0;
  let best = -1;
  for (let i = 0; i < bag.length; i++) {
    const l = bag[i];
    const vowel = vowels.includes(l);
    const fits = need ? vowel : !(full && vowel);
    const spare = copies === Infinity || countLetters(rack, l) < copies;
    if (fits && spare) return i;
    const rank = (fits ? 2 : 0) + (spare ? 1 : 0);
    if (rank > best) {
      best = rank;
      fallback = i;
    }
  }
  return fallback;
}

/**
 * Adds up to `count` letters from the front of `bag` to the end of `rack`.
 * With `balance`, letters that would spoil the mix wait in the bag.
 */
export function drawLetters(
  bag: string,
  rack: string,
  count: number,
  balance?: LetterBalance,
): LetterDraw {
  const n = Math.max(0, Math.min(count, bag.length));
  if (!balance) return { rack: rack + bag.slice(0, n), bag: bag.slice(n) };
  let r = rack;
  let b = bag;
  for (let left = n; left > 0; left--) {
    const i = nextLetter(b, r, left, balance);
    r += b[i];
    b = b.slice(0, i) + b.slice(i + 1);
  }
  return { rack: r, bag: b };
}

/** Draws letters until `rack` holds `size`, or the bag is empty. */
export const refillRack = (bag: string, rack: string, size: number, balance?: LetterBalance) =>
  drawLetters(bag, rack, size - rack.length, balance);

/** Deals `count` racks of `each` letters from one bag. */
export function dealLetters(
  bag: string,
  count: number,
  each: number,
  balance?: LetterBalance,
): { racks: string[]; bag: string } {
  const racks: string[] = [];
  let b = bag;
  for (let k = 0; k < count; k++) {
    const d = drawLetters(b, '', each, balance);
    racks.push(d.rack);
    b = d.bag;
  }
  return { racks, bag: b };
}

/**
 * Trades `letters` of `rack` for `count` fresh ones, as many by default, and
 * shuffles the old ones back into the bag. Fresh letters come first, so a
 * trade avoids handing the same ones back. Null when the rack lacks `letters`.
 */
export function swapLetters(
  bag: string,
  rack: string,
  letters: string,
  random: Random,
  o: { count?: number; balance?: LetterBalance } = {},
): LetterDraw | null {
  const used = tilesFor(rack, letters);
  if (!used) return null;
  const count = o.count ?? letters.length;
  const kept = withoutLetters(rack, letters)!;
  const d = drawLetters(bag, kept, count, o.balance);
  const back = letterBag(d.bag + spell(rack, used), random);
  return drawLetters(back, d.rack, count - (d.rack.length - kept.length), o.balance);
}
