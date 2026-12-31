// Words for Close in Meaning and how far each is from the secret.
import { BASE, digit, NEAR, pair, SHORTEST, stems, unpair } from './codec';
import forms from './forms.txt';
import packed from './words.txt';

export const DAYS = 276;
export const MOST = 200;
export const HINTS = 5;
/** Guesses each hint adds to the score. */
export const HINT_COST = 10;

export type Puzzle = {
  word: string;
  /** The nearest words in order, two characters each. */
  near: string;
  /** A coarse distance for every word, one character each. */
  far: string;
  /** Places in `near` fit to give as hints. */
  hints: string;
};

interface Line {
  n: number;
  from: number;
  count: number;
  first: number;
}
let lines: Line[] | null = null;
let size = 0;
let odd: Record<string, string> | null = null;

function table(): Line[] {
  if (lines) return lines;
  lines = [];
  let from = 0;
  for (let n = SHORTEST; from < packed.length; n++) {
    const to = packed.indexOf('\n', from);
    if (to < 0) break;
    const count = (to - from) / n;
    lines.push({ n, from, count, first: size });
    size += count;
    from = to + 1;
  }
  return lines;
}

export const total = () => {
  table();
  return size;
};

/** The place of a word in the list, or -1. */
export function indexOf(w: string): number {
  const l = table()[w.length - SHORTEST];
  if (!l) return -1;
  let lo = 0;
  let hi = l.count - 1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    const at = l.from + mid * l.n;
    const m = packed.slice(at, at + l.n);
    if (m === w) return l.first + mid;
    if (m < w) lo = mid + 1;
    else hi = mid - 1;
  }
  return -1;
}

export function wordAt(i: number): string {
  for (const l of table())
    if (i < l.first + l.count) {
      const at = l.from + (i - l.first) * l.n;
      return packed.slice(at, at + l.n);
    }
  return '';
}

/** The listed word a guess stands for, so "ran" and "runs" count as "run". */
export function baseOf(w: string): string | null {
  if (indexOf(w) >= 0) return w;
  if (!odd) {
    odd = {};
    for (const f of forms.trim().split(' ')) {
      const [a, b] = f.split(':');
      odd[a] = b;
    }
  }
  if (Object.hasOwn(odd, w)) return odd[w];
  return stems(w).find((s) => indexOf(s) >= 0) ?? null;
}

/** 0 for the secret, 1 for its nearest neighbor, and so on. */
export function away(p: Puzzle, w: string): number {
  if (w === p.word) return 0;
  const i = indexOf(w);
  const n = p.near.length / 2;
  if (digit(p.far[i]) === 0) {
    const key = pair(i);
    for (let at = p.near.indexOf(key); at >= 0; at = p.near.indexOf(key, at + 1))
      if (at % 2 === 0) return at / 2 + 1;
  }
  const rest = total() - 1 - n;
  return n + 1 + Math.floor(((digit(p.far[i]) + 0.5) / BASE) * rest);
}

/** A word about halfway between `best` and the secret. */
export function hintFor(p: Puzzle, best: number, used: string[], aim?: number): string | null {
  const want = aim ?? Math.min(NEAR / 4, Math.floor(best / 2));
  let pick: string | null = null;
  let gap = Infinity;
  for (let k = 0; k < p.hints.length / 2; k++) {
    const r = unpair(p.hints, k);
    if (r + 1 >= best || r < 1) continue;
    const d = Math.abs(r - want);
    if (d >= gap) continue;
    const w = wordAt(unpair(p.near, r));
    if (used.includes(w)) continue;
    pick = w;
    gap = d;
  }
  return pick;
}

export type Band = 'found' | 'near' | 'warm' | 'cool' | 'far';
export const BANDS: Record<Band, string> = {
  found: 'Found',
  near: 'Near',
  warm: 'Warm',
  cool: 'Cool',
  far: 'Far',
};
export const band = (d: number): Band =>
  d === 0 ? 'found' : d <= 60 ? 'near' : d <= 400 ? 'warm' : d <= 1500 ? 'cool' : 'far';

/** How full a guess's bar is, from 0 to 1. */
export const fullness = (d: number) =>
  d === 0 ? 1 : Math.max(0.04, Math.min(0.97, 1 - Math.log(d + 1) / Math.log(7600)));

export function readPuzzle(v: any): Puzzle {
  const ok =
    !!v &&
    typeof v.word === 'string' &&
    indexOf(v.word) >= 0 &&
    typeof v.near === 'string' &&
    v.near.length % 2 === 0 &&
    v.near.length <= NEAR * 2 &&
    typeof v.far === 'string' &&
    v.far.length === total() &&
    typeof v.hints === 'string' &&
    v.hints.length % 2 === 0;
  if (!ok) throw new Error('Content is a puzzle with word, near, far, and hints');
  return v;
}
