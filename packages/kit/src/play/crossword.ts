// Crosswords built from letter tiles on a board of any shape. A board is one
// string, a character per cell row by row: a letter, `.` for an open cell,
// or `#` for a cell off the board.

import type { Random } from '../api';
import { flood } from './flood';
import { type Dir, type GridShape, grid } from './grid';
import { budget } from './search';
import { tilesFor } from './tiles';
import { type WordList, wordList } from './words';

/** One letter on one cell. */
export type LaidTile = [cell: number, letter: string];

export type CrossWay = 'across' | 'down';

/** A word read off a board. */
export interface CrossWord {
  word: string;
  cells: number[];
  way: CrossWay;
}

/** What a word check needs. A `WordList` fits. */
export interface WordCheck {
  has(word: string): boolean;
  readonly shortest?: number;
  readonly longest?: number;
}

/** How a whole board reads. */
export interface CrossCheck {
  words: CrossWord[];
  /** Words that aren't accepted. */
  wrong: CrossWord[];
  /** Tiles that belong to no word. */
  loose: number[];
  /** Whether every tile joins every other. */
  joined: boolean;
  /** Why the board isn't a finished crossword, or null. */
  problem: string | null;
}

export interface CrossPlayOptions {
  /** The letters the tiles must come from. */
  rack?: string;
  /** `false` lets tiles go anywhere in one play. By default they share one line. */
  line?: boolean;
  /** Cells the first play on an empty board must cover one of. */
  cover?: readonly number[];
}

/** What laying some tiles would do. */
export interface CrossPlay {
  /** The board with the tiles laid. */
  board: string;
  tiles: LaidTile[];
  /** Every word the tiles make or lengthen, the longest first. */
  words: CrossWord[];
  /** Those of `words` that aren't accepted. */
  wrong: CrossWord[];
  /** Why the play isn't allowed, or null. */
  problem: string | null;
}

/** A board for crosswords. Made by `crossword`. */
export interface Crossword {
  readonly grid: GridShape;
  /** The board with no tiles. */
  readonly blank: string;
  /** Cells that can hold a tile. */
  readonly cells: readonly number[];
  /** Whether `cell` is part of the board. */
  open(cell: unknown): boolean;
  /** The letter on `cell`, or ''. */
  letter(board: string, cell: number): string;
  /** The next cell that way, or the one before with `n` of -1. -1 off the board. */
  next(cell: number, way: CrossWay, n?: number): number;
  /** The cells of `word` laid from `cell`, or null when it runs off the board. */
  span(cell: number, word: string, way: CrossWay): LaidTile[] | null;
  /** `board` with `tiles` laid. */
  lay(board: string, tiles: readonly LaidTile[]): string;
  /** Every run of two or more letters. */
  words(board: string): CrossWord[];
  /** Whether every tile joins every other. */
  joined(board: string): boolean;
  /** Judges a whole board, as for a crossword each player builds alone. */
  check(board: string, words?: WordCheck): CrossCheck;
  /**
   * Judges tiles added to a board, as for one turn on a shared board. Takes
   * `tiles` straight from a player. Tiles must touch those already there.
   */
  play(board: string, tiles: unknown, words?: WordCheck, o?: CrossPlayOptions): CrossPlay;
}

const WAYS: CrossWay[] = ['across', 'down'];
const DIRS: Record<CrossWay, Dir> = { across: [0, 1], down: [1, 0] };
const isLetter = (l: unknown): l is string => typeof l === 'string' && /^[a-z]$/.test(l);

function fault(w: string, words?: WordCheck): string | null {
  if (!words) return null;
  const up = w.toUpperCase();
  if (words.shortest && w.length < words.shortest)
    return `${up} is too short. Words need ${words.shortest} letters`;
  if (words.longest && w.length > words.longest)
    return `${up} is too long. Words have ${words.longest} letters at most`;
  return words.has(w) ? null : `${up} isn't in the word list`;
}

/**
 * A board for building crosswords. Create it once at the top of a file.
 * `shape` cuts it to any outline: rows of text where `#` or a space is off
 * the board, as in `crossword(['#..#', '....'])`, or a test for each cell.
 */
export function crossword(shape: readonly string[]): Crossword;
export function crossword(
  rows: number,
  cols?: number,
  open?: (row: number, col: number) => boolean,
): Crossword;
export function crossword(
  rows: number | readonly string[],
  cols?: number,
  open?: (row: number, col: number) => boolean,
): Crossword {
  const g = typeof rows === 'number' ? grid(rows, cols ?? rows) : grid(rows.length, rows[0].length);
  let blank = '';
  const cells: number[] = [];
  for (const i of g.cells) {
    const r = g.row(i);
    const c = g.col(i);
    const on =
      typeof rows === 'number' ? !open || open(r, c) : !['#', ' ', undefined].includes(rows[r][c]);
    blank += on ? '.' : '#';
    if (on) cells.push(i);
  }
  const isOpen = (i: unknown) => g.isCell(i) && blank[i] === '.';
  const letter = (b: string, i: number) => {
    const l = b[i];
    return l === undefined || l === '.' || l === '#' ? '' : l;
  };
  const next = (i: number, way: CrossWay, n = 1) => {
    const j = g.step(i, DIRS[way], n);
    return j >= 0 && blank[j] === '.' ? j : -1;
  };
  const run = (b: string, i: number, way: CrossWay): CrossWord => {
    let at = i;
    for (let j = next(at, way, -1); j >= 0 && letter(b, j); j = next(at, way, -1)) at = j;
    const out: number[] = [];
    let word = '';
    for (let j = at; j >= 0 && letter(b, j); j = next(j, way)) {
      out.push(j);
      word += b[j];
    }
    return { word, cells: out, way };
  };
  const lay = (b: string, tiles: readonly LaidTile[]) => {
    if (!tiles.length) return b;
    const out = b.split('');
    for (const [i, l] of tiles) out[i] = l;
    return out.join('');
  };
  const words = (b: string) => {
    const out: CrossWord[] = [];
    for (const way of WAYS)
      for (const i of cells) {
        if (!letter(b, i)) continue;
        const before = next(i, way, -1);
        if (before >= 0 && letter(b, before)) continue;
        const after = next(i, way);
        if (after >= 0 && letter(b, after)) out.push(run(b, i, way));
      }
    return out;
  };
  const joined = (b: string) => {
    const filled = cells.filter((i) => letter(b, i));
    return (
      !filled.length || flood(g, filled[0], (i) => !!letter(b, i)).length === filled.length - 1
    );
  };

  return {
    grid: g,
    blank,
    cells,
    open: isOpen,
    letter,
    next,
    span(i, word, way) {
      const out: LaidTile[] = [];
      let at = isOpen(i) ? i : -1;
      for (let k = 0; k < word.length; k++, at = next(at, way)) {
        if (at < 0) return null;
        out.push([at, word[k]]);
      }
      return out;
    },
    lay,
    words,
    joined,
    check(b, list) {
      const all = words(b);
      const wrong = all.filter((w) => fault(w.word, list));
      const used = new Set<number>();
      for (const w of all) for (const i of w.cells) used.add(i);
      const loose = cells.filter((i) => letter(b, i) && !used.has(i));
      const whole = joined(b);
      const problem = !all.length
        ? 'Make a word'
        : loose.length
          ? 'Join every letter to a word'
          : wrong.length
            ? fault(wrong[0].word, list)
            : whole
              ? null
              : 'Join every word into one crossword';
      return { words: all, wrong, loose, joined: whole, problem };
    },
    play(b, given, list, o = {}) {
      const no = (problem: string): CrossPlay => ({
        board: b,
        tiles: [],
        words: [],
        wrong: [],
        problem,
      });
      if (!Array.isArray(given) || !given.length) return no('Place a letter');
      if (given.length > (o.rack?.length ?? cells.length))
        return no("You don't have those letters");
      const tiles: LaidTile[] = [];
      const seen = new Set<number>();
      let spent = '';
      for (const t of given) {
        if (!Array.isArray(t) || !isOpen(t[0]) || !isLetter(t[1]))
          return no('Place letters on the board');
        if (letter(b, t[0]) || seen.has(t[0])) return no('That square is taken');
        seen.add(t[0]);
        tiles.push([t[0], t[1]]);
        spent += t[1];
      }
      if (o.rack !== undefined && !tilesFor(o.rack, spent))
        return no("You don't have those letters");
      tiles.sort((x, y) => x[0] - y[0]);
      const after = lay(b, tiles);

      const made: CrossWord[] = [];
      const keys = new Set<string>();
      for (const way of WAYS)
        for (const [i] of tiles) {
          const w = run(after, i, way);
          const key = `${way}${w.cells[0]}`;
          if (w.cells.length < 2 || keys.has(key)) continue;
          keys.add(key);
          made.push(w);
        }
      const fresh = (w: CrossWord) => w.cells.filter((i) => seen.has(i)).length;
      made.sort((x, y) => fresh(y) - fresh(x) || y.word.length - x.word.length);
      const wrong = made.filter((w) => fault(w.word, list));
      const empty = !cells.some((i) => letter(b, i));

      let problem: string | null = null;
      const first = tiles[0][0];
      const lined =
        tiles.every(([i]) => g.row(i) === g.row(first)) ||
        tiles.every(([i]) => g.col(i) === g.col(first));
      if (o.line !== false && !lined) problem = 'Place letters in one row or column';
      else if (!made.length) problem = 'Make a word';
      else if (o.line !== false && fresh(made[0]) < tiles.length)
        problem = 'Leave no gaps between letters';
      else if (tiles.some(([i]) => !made.some((w) => w.cells.includes(i))))
        problem = 'Join every letter to a word';
      else if (!empty && !made.some((w) => fresh(w) < w.cells.length))
        problem = 'Connect to a word on the board';
      else if (!empty && o.line === false && !joined(after))
        problem = 'Connect to a word on the board';
      else if (empty && o.cover && !o.cover.some((i) => seen.has(i)))
        problem = 'Cover a starting square';
      else if (empty && o.line === false && !joined(after))
        problem = 'Join every word into one crossword';
      else if (wrong.length) problem = fault(wrong[0].word, list);
      return { board: after, tiles, words: made, wrong, problem };
    },
  };
}

/** A word list that knows which of its words are familiar. */
export interface TieredWords extends WordList {
  /** The familiar words, for computer players and hints. */
  readonly common: WordList;
}

/**
 * A packed word list in two tiers: one line per length of common words from
 * `shortest` up, then as many lines of rarer ones. `lengths` is how many
 * lines each tier has. `has` accepts both tiers, and `common` holds the first.
 * `count`, `at`, and `all` list common words before rare ones.
 */
export function tieredWords(text: string, shortest: number, lengths: number): TieredWords {
  let cut = 0;
  for (let k = 0; k < lengths && cut < text.length; k++) {
    const end = text.indexOf('\n', cut);
    cut = end < 0 ? text.length : end + 1;
  }
  const common = wordList(text.slice(0, cut), shortest);
  const rare = wordList(text.slice(cut), shortest);
  return {
    common,
    get shortest() {
      return common.shortest && rare.shortest
        ? Math.min(common.shortest, rare.shortest)
        : common.shortest || rare.shortest;
    },
    get longest() {
      return Math.max(common.longest, rare.longest);
    },
    has: (w) => common.has(w) || rare.has(w),
    begins: (w) => common.begins(w) || rare.begins(w),
    count: (n) => common.count(n) + rare.count(n),
    at(n, i) {
      const c = common.count(n);
      return i < c ? common.at(n, i) : rare.at(n, i - c);
    },
    all: (n) => common.all(n).concat(rare.all(n)),
  };
}

export interface FindPlaysOptions {
  /** Words accepted beside those searched, such as rarer ones. Defaults to the list searched. */
  accept?: WordCheck;
  /** How good a play is. Defaults to the number of letters in the words made. */
  score?(play: CrossPlay): number;
  /** How many plays to return, best first. Defaults to 20. */
  most?: number;
  /** Most work to do. Defaults to 20000, well inside a rules run. */
  nodes?: number;
  shortest?: number;
  longest?: number;
  /** Cells a first word on an empty board may cover. Defaults to the middle of the board. */
  cover?: readonly number[];
  /** Varies where the search starts, so a cut-short search doesn't favor early letters. */
  random?: Random;
}

export interface FoundPlay extends CrossPlay {
  score: number;
}

interface Slot {
  cells: number[];
  way: CrossWay;
  /** Letters already there, or ''. */
  fixed: string[];
}

const ALL = (1 << 26) - 1;

/**
 * Finds the best plays that `rack` can make on `board`, for computer players
 * and hints. Each play lays one word in a line. Call it again on a play's
 * `board` to grow a whole crossword. Long words are searched first, and the
 * search stops after `nodes` of work.
 */
export function findPlays(
  cw: Crossword,
  board: string,
  rack: string,
  list: WordList,
  o: FindPlaysOptions = {},
): FoundPlay[] {
  const accept = o.accept ?? list;
  const low = Math.max(2, accept.shortest || 2);
  const high = accept.longest || 99;
  const from = Math.max(low, o.shortest ?? low, list.shortest);
  const to = Math.min(high, o.longest ?? high, list.longest);
  if (!rack || from > to) return [];
  const work = budget(o.nodes ?? 20000);
  const g = cw.grid;
  const empty = !cw.cells.some((i) => cw.letter(board, i));
  let cover: readonly number[] = o.cover ?? [];
  if (empty && !cover.length && cw.cells.length) {
    const mid = (i: number) =>
      Math.abs(g.row(i) - (g.rows - 1) / 2) + Math.abs(g.col(i) - (g.cols - 1) / 2);
    cover = [cw.cells.reduce((a, b) => (mid(b) < mid(a) ? b : a))];
  }

  const have = new Int8Array(26);
  for (let k = 0; k < rack.length; k++) have[rack.charCodeAt(k) - 97]++;

  // For each way a word may run, what a new letter on each cell may be and
  // the letters it crosses.
  const cross = (way: CrossWay) => {
    const other: CrossWay = way === 'across' ? 'down' : 'across';
    const mask = new Int32Array(g.size).fill(ALL);
    const pre: string[] = [];
    const post: string[] = [];
    for (const i of cw.cells) {
      if (cw.letter(board, i)) continue;
      let a = '';
      let z = '';
      for (let j = cw.next(i, other, -1); j >= 0 && cw.letter(board, j); j = cw.next(j, other, -1))
        a = board[j] + a;
      for (let j = cw.next(i, other); j >= 0 && cw.letter(board, j); j = cw.next(j, other))
        z += board[j];
      if (!a && !z) continue;
      pre[i] = a;
      post[i] = z;
      let m = 0;
      const n = a.length + z.length + 1;
      if (n >= low && n <= high)
        for (let k = 0; k < 26; k++) {
          if (!have[k]) continue;
          if (accept.has(a + String.fromCharCode(97 + k) + z)) m |= 1 << k;
        }
      mask[i] = m;
    }
    return { mask, pre, post, other };
  };
  const sides = { across: cross('across'), down: cross('down') };

  // Slots by length, then by the place and letter of one fixed letter.
  const anchored: Map<number, Slot[]>[] = [];
  const free: Slot[][] = [];
  const spare: number[] = [];
  for (let n = from; n <= to; n++) {
    anchored[n] = new Map();
    free[n] = [];
    spare[n] = -1;
  }
  for (const way of WAYS) {
    const { mask, pre } = sides[way];
    for (const start of cw.cells) {
      const before = cw.next(start, way, -1);
      if (before >= 0 && cw.letter(board, before)) continue;
      const cells: number[] = [];
      const fixed: string[] = [];
      let laid = 0;
      let touches = false;
      let anchor = -1;
      for (let i = start; i >= 0 && cells.length < to; i = cw.next(i, way)) {
        const l = cw.letter(board, i);
        if (l) {
          touches = true;
          if (anchor < 0) anchor = cells.length;
        } else {
          if (!mask[i] || ++laid > rack.length) break;
          if (pre[i] !== undefined || (empty && cover.includes(i))) touches = true;
        }
        cells.push(i);
        fixed.push(l);
        const n = cells.length;
        if (n < from || !laid || !touches) continue;
        const after = cw.next(i, way);
        if (after >= 0 && cw.letter(board, after)) continue;
        const slot = { cells: cells.slice(), way, fixed: fixed.slice() };
        spare[n] = Math.max(spare[n], n - laid);
        if (anchor < 0) free[n].push(slot);
        else {
          const key = anchor * 32 + fixed[anchor].charCodeAt(0) - 97;
          const same = anchored[n].get(key);
          if (same) same.push(slot);
          else anchored[n].set(key, [slot]);
        }
      }
    }
  }

  const score = o.score ?? ((p: CrossPlay) => p.words.reduce((t, w) => t + w.word.length, 0));
  const found: FoundPlay[] = [];
  const seen = new Set<string>();
  const most = o.most ?? 20;
  let floor = -Infinity;

  const tryWord = (w: string, s: Slot) => {
    const side = sides[s.way];
    let used = 0;
    let fits = true;
    for (; used < w.length; used++) {
      const l = w[used];
      const f = s.fixed[used];
      if (f) {
        if (f !== l) {
          fits = false;
          break;
        }
        continue;
      }
      const k = l.charCodeAt(0) - 97;
      if (!have[k] || !(side.mask[s.cells[used]] & (1 << k))) {
        fits = false;
        break;
      }
      have[k]--;
    }
    for (let k = 0; k < used; k++) if (!s.fixed[k]) have[w.charCodeAt(k) - 97]++;
    work.spend(1);
    if (!fits) return;
    work.spend(10);

    const tiles: LaidTile[] = [];
    const words: CrossWord[] = [{ word: w, cells: s.cells, way: s.way }];
    for (let k = 0; k < w.length; k++) {
      if (s.fixed[k]) continue;
      const i = s.cells[k];
      tiles.push([i, w[k]]);
      if (side.pre[i] === undefined) continue;
      const a = side.pre[i];
      const word = a + w[k] + side.post[i];
      const head = a ? cw.next(i, side.other, -a.length) : i;
      const cells: number[] = [];
      for (let m = 0; m < word.length; m++) cells.push(cw.next(head, side.other, m));
      words.push({ word, cells, way: side.other });
    }
    if (tiles.length === 1) {
      const key = `${tiles[0][0]}${tiles[0][1]}`;
      if (seen.has(key)) return;
      seen.add(key);
      if (words.length > 1 && words[1].word.length > w.length) words.reverse();
    }
    const play: CrossPlay = { board: cw.lay(board, tiles), tiles, words, wrong: [], problem: null };
    const v = score(play);
    if (v === -Infinity || (found.length >= most && v <= floor)) return;
    let at = found.length;
    while (at > 0 && found[at - 1].score < v) at--;
    found.splice(at, 0, { ...play, score: v });
    if (found.length > most) found.pop();
    if (found.length >= most) floor = found[most - 1].score;
  };

  // Each length gets a share, so short words are still found on a busy board.
  const lengths: number[] = [];
  for (let n = to; n >= from; n--) if (spare[n] >= 0 && list.count(n)) lengths.push(n);
  const need = new Int8Array(26);
  lengths.forEach((n, idx) => {
    const stop = work.spent + Math.ceil(work.left / Math.min(lengths.length - idx, 3));
    const count = list.count(n);
    const offset = o.random ? o.random.int(0, count - 1) : 0;
    const keys = anchored[n];
    const places: number[] = [];
    for (const key of keys.keys()) if (!places.includes(key >> 5)) places.push(key >> 5);
    const loose = free[n];
    const room = spare[n];
    for (let c = 0; c < count && work.spent < stop; c++) {
      const w = list.at(n, (c + offset) % count);
      if ((c & 7) === 0) work.spend();
      let miss = 0;
      let k = 0;
      for (; k < n; k++) {
        const x = w.charCodeAt(k) - 97;
        if (++need[x] > have[x] && ++miss > room) break;
      }
      for (let m = Math.min(k, n - 1); m >= 0; m--) need[w.charCodeAt(m) - 97] = 0;
      if (miss > room) continue;
      if (!miss)
        for (let m = 0; m < loose.length && work.spent < stop; m++)
          tryWord(w, loose[(m + c) % loose.length]);
      for (const p of places) {
        const some = keys.get(p * 32 + w.charCodeAt(p) - 97);
        if (some) for (const s of some) tryWord(w, s);
      }
    }
  });
  return found;
}
