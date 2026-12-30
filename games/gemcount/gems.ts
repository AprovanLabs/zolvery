// Gemcount: trace words through touching letters to collect numbered gems.
import { type Dir, type HexShape, hexGrid, type WordList, wordList } from 'zolvery';

export const SHORTEST = 4;
export const LONGEST = 7;
export const MOST_GEMS = 12;

/** Rows of each board, top to bottom. The number of letters picks the board. */
const ROWS = [
  [3, 4, 5, 4, 3],
  [4, 5, 4, 5, 4],
  [5, 6, 5, 6, 5],
];

export interface Board {
  h: HexShape;
  near: number[][];
  size: number;
}

const boards: Record<number, Board> = {};

function build(rows: number[]): Board {
  const spots: Dir[] = [];
  rows.forEach((n, r) => {
    // Center each row. x = c + r / 2.
    const from = Math.ceil((-n + 1 - r) / 2);
    for (let k = 0; k < n; k++) spots.push([r, from + k]);
  });
  const h = hexGrid(spots);
  return { h, near: h.cells.map((i) => h.neighbors(i)), size: h.size };
}

export const SIZES = ROWS.map((r) => r.reduce((a, b) => a + b, 0));

export function boardOf(size: number): Board | null {
  if (boards[size]) return boards[size];
  const k = SIZES.indexOf(size);
  if (k < 0) return null;
  boards[size] = build(ROWS[k]);
  return boards[size];
}

export interface Words {
  common: WordList;
  has(word: string): boolean;
}

/** Four lines of common words from four letters up, then four of rarer ones. */
export function dictionary(text: string): Words {
  let cut = 0;
  for (let k = 0; k < 4; k++) cut = text.indexOf('\n', cut) + 1;
  const common = wordList(text.slice(0, cut), SHORTEST);
  const rare = wordList(text.slice(cut), SHORTEST);
  return { common, has: (w) => common.has(w) || rare.has(w) };
}

export interface Puzzle {
  letters: string;
  /** One character per cell: the length of word that collects its gem, or '.'. */
  gems: string;
  /** Words in the solution the puzzle was made with. */
  par: number;
}

export type Path = number[];
type Played = Puzzle & { steps: readonly Path[] };

export const gemAt = (gems: string, i: number) => (gems[i] === '.' ? 0 : gems.charCodeAt(i) - 48);

export function gemCells(gems: string): number[] {
  const out: number[] = [];
  for (let i = 0; i < gems.length; i++) if (gems[i] !== '.') out.push(i);
  return out;
}

export function spell(letters: string, path: readonly number[]): string {
  let w = '';
  for (const i of path) w += letters[i];
  return w;
}

/** The gems a path collects. */
export function caught(gems: string, path: readonly number[]): number[] {
  const out: number[] = [];
  for (const i of path) if (gemAt(gems, i) === path.length) out.push(i);
  return out;
}

/** Whether each cell's gem has been collected. */
export function collected(s: Played): boolean[] {
  const got = new Array<boolean>(s.gems.length).fill(false);
  for (const p of s.steps) for (const i of p) if (gemAt(s.gems, i) === p.length) got[i] = true;
  return got;
}

export function done(s: Played): boolean {
  const got = collected(s);
  for (let i = 0; i < got.length; i++) if (s.gems[i] !== '.' && !got[i]) return false;
  return true;
}

function bent(b: Board, path: unknown): string {
  if (!Array.isArray(path) || path.length < SHORTEST) return 'Use at least four letters';
  if (path.length > LONGEST) return 'Use seven letters at most';
  for (let k = 0; k < path.length; k++) {
    const i = path[k];
    if (!b.h.isCell(i)) return 'There is no such letter';
    if (path.indexOf(i) !== k) return 'Use each letter once in a word';
    if (k > 0 && b.h.distance(path[k - 1], i) !== 1) return 'Each letter must touch the last';
  }
  return '';
}

export function problem(words: Words, s: Played, path: Path): string {
  const why = bent(boardOf(s.letters.length)!, path);
  if (why) return why;
  const w = spell(s.letters, path);
  const up = w.toUpperCase();
  if (!words.has(w)) return `${up} isn't in the word list`;
  const got = collected(s);
  const hits = caught(s.gems, path);
  if (hits.some((i) => !got[i])) return '';
  if (hits.length) return `${up} only crosses gems you have`;
  const other = path.find((i) => s.gems[i] !== '.' && !got[i]);
  if (other !== undefined) {
    return `${up} has ${w.length} letters. That gem needs ${s.gems[other]}`;
  }
  return `${up} misses every gem`;
}

/** Adds the known word that collects the most gems still out. */
export function help(s: Played & { solution: Path[] }): Path[] {
  const got = collected(s);
  let best: Path | null = null;
  let most = 0;
  for (const p of s.solution) {
    const n = caught(s.gems, p).filter((i) => !got[i]).length;
    if (n > most) {
      most = n;
      best = p;
    }
  }
  return best ? [...s.steps, best] : [...s.steps];
}

const CODE = '0123456789abcdefghijklmnopqrstuvwxyz';
export const encode = (p: readonly number[]) => p.map((i) => CODE[i]).join('');
export const decode = (t: string) => t.split('').map((c) => CODE.indexOf(c));

const SHAPE = `A puzzle is ${SIZES.join(', ')} letters, then a gem for each cell as 4 to 7 or a dot`;

/** Reads "<letters> <gems> [path...]", where each path writes its cells as 0-9 and a-z. */
export function parse(words: Words, text: string): { puzzle: Puzzle; paths: Path[] } {
  const [letters = '', gems = '', ...rest] = text.toLowerCase().split(/\s+/);
  const b = boardOf(letters.length);
  if (!b || !/^[a-z]+$/.test(letters) || gems.length !== b.size || !/^[.4-7]+$/.test(gems)) {
    throw new Error(SHAPE);
  }
  const count = gemCells(gems).length;
  if (!count || count > MOST_GEMS) throw new Error(`A puzzle has 1 to ${MOST_GEMS} gems`);
  const puzzle = { letters, gems, par: rest.length };
  if (rest.length > count) throw new Error('A solution has no more words than gems');
  const paths: Path[] = [];
  for (const t of rest) {
    const p = decode(t);
    const why = problem(words, { ...puzzle, steps: paths }, p);
    if (why) throw new Error(why);
    paths.push(p);
  }
  if (paths.length && !done({ ...puzzle, steps: paths })) {
    throw new Error('That solution leaves gems behind');
  }
  return { puzzle, paths };
}

/**
 * Finds common words that collect gems. Looks at no more than `limit` steps.
 * `each` hears every path found.
 */
export function find(
  list: WordList,
  letters: string,
  gems: string,
  each: (path: Path, word: string) => void,
  limit = 1e9,
  only?: number[],
) {
  const b = boardOf(letters.length)!;
  const targets = only ?? gemCells(gems);
  const lengths = new Set(targets.map((i) => gemAt(gems, i)));
  const top = Math.max(0, ...lengths);
  const path: Path = [];
  const used = new Array<boolean>(b.size).fill(false);
  let left = limit;
  const go = (i: number, w: string, mask: number) => {
    if (--left < 0) return;
    const word = w + letters[i];
    const n = word.length;
    if (n < top && !list.begins(word)) return;
    const g = gemAt(gems, i);
    const m = g && (!only || only.includes(i)) ? mask | (1 << g) : mask;
    path.push(i);
    used[i] = true;
    if (m & (1 << n) && list.has(word)) each(path.slice(), word);
    if (n < top) for (const j of b.near[i]) if (!used[j]) go(j, word, m);
    used[i] = false;
    path.pop();
  };
  for (const i of b.h.cells) go(i, '', 0);
}

/** A greedy solution for puzzles uploaded without one. */
export function search(words: Words, p: Puzzle): Path[] | null {
  const found: Path[] = [];
  find(words.common, p.letters, p.gems, (path) => found.push(path), 1500);
  const steps: Path[] = [];
  while (!done({ ...p, steps })) {
    const next = help({ ...p, steps, solution: found });
    if (next.length === steps.length) return null;
    steps.push(next[next.length - 1]);
  }
  return steps;
}

/**
 * The path that best spells `word`, for players who type. It favors paths
 * that collect gems and then the one already traced.
 */
export function trace(s: Played, word: string, held: readonly number[] = []): Path | null {
  const b = boardOf(s.letters.length)!;
  const got = collected(s);
  const open = gemCells(s.gems).filter((i) => !got[i]);
  let best: Path | null = null;
  let most = -1;
  let left = 4000;
  const path: Path = [];
  const score = () => {
    let v = 0;
    for (const i of path) {
      const g = gemAt(s.gems, i);
      if (!g || got[i]) continue;
      if (g === path.length) v += 100;
      else if (g > path.length) v += 20;
    }
    for (const g of open)
      if (gemAt(s.gems, g) > path.length && b.h.distance(g, path[path.length - 1]) === 1) v += 2;
    for (let k = 0; k < held.length && held[k] === path[k]; k++) v += 5;
    return v;
  };
  const go = (i: number) => {
    if (--left < 0 || s.letters[i] !== word[path.length] || path.includes(i)) return;
    path.push(i);
    if (path.length === word.length) {
      const v = score();
      if (v > most) {
        most = v;
        best = path.slice();
      }
    } else for (const j of b.near[i]) go(j);
    path.pop();
  };
  if (word.length && word.length <= LONGEST) for (const i of b.h.cells) go(i);
  return best;
}
