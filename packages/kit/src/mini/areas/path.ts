// Helpers for words and paths laid on a board.
import type { Json } from '../../api';
import { isRefusal, refuse } from '../../core';
import type { CrossPlay, CrossWay, Crossword, LaidTile, WordCheck } from '../../play/crossword';
import type { Dir, GridShape } from '../../play/grid';
import type { MiniAnswer, MiniResolved } from '../answer';
import type { MiniA11y } from '../types';

/**
 * What a view tells voice control about words and paths laid on a board.
 * Plain data. The first part of the view is the board.
 */
export type MiniPathCue = {
  /** Cells on the board, numbered as the full game numbers them. */
  cells: number;
  /** Cells in a row, when the board is a grid whose rows and columns players name. */
  cols?: number;
};

export type MiniSide = 'up' | 'down' | 'left' | 'right';

/** Where the player said a word goes. Rows and columns count from 1. */
export type MiniWhere = {
  row?: number;
  col?: number;
  way?: CrossWay;
  side?: MiniSide;
  /** A word on the board that this one crosses or extends. */
  through?: string;
};

/** A spoken word as the `path` reader hands it over. */
export type MiniWordSaid = {
  /** The word heard, then others that sound like it. Empty for the held word. */
  words: string[];
  /** Whether the player introduced it on purpose, as in "spell stone". */
  sure?: boolean;
  where?: MiniWhere;
};

/** Most ways to lay one word that voice control offers at once. */
const OFFERED = 3;

const SIDES: Record<MiniSide, Dir> = { up: [-1, 0], down: [1, 0], left: [0, -1], right: [0, 1] };
const isSide = (v: unknown): v is MiniSide => typeof v === 'string' && Object.hasOwn(SIDES, v);
const isCount = (v: unknown, most: number): v is number =>
  Number.isInteger(v) && (v as number) >= 1 && (v as number) <= most;
const isWord = (v: unknown): v is string => typeof v === 'string' && /^[a-z]{1,24}$/.test(v);
const record = (v: unknown): Record<string, any> =>
  typeof v === 'object' && v !== null && !Array.isArray(v) ? v : {};
const up = (w: string) => w.toUpperCase();

/** "row 2, column 5" for cell `i` of a grid `cols` wide. */
export const miniPlace = (i: number, cols: number) =>
  `row ${Math.floor(i / cols) + 1}, column ${(i % cols) + 1}`;

/** Whether cell `i` lies in the row and column named. */
export function miniIsAt(i: number, cols: number, w: MiniWhere) {
  return (
    (w.row === undefined || Math.floor(i / cols) + 1 === w.row) &&
    (w.col === undefined || (i % cols) + 1 === w.col)
  );
}

/** Whether going from cell `a` to cell `b` heads that way. */
export function miniHeads(a: number, b: number, cols: number, side: MiniSide) {
  const [dr, dc] = SIDES[side];
  const r = Math.floor(b / cols) - Math.floor(a / cols);
  const c = (b % cols) - (a % cols);
  return dr * r + dc * c > 0;
}

function whereOf(v: unknown, rows: number, cols: number): MiniWhere | undefined {
  const o = record(v);
  const w: MiniWhere = {};
  if (isCount(o.row, rows)) w.row = o.row;
  if (isCount(o.col, cols)) w.col = o.col;
  if (o.way === 'across' || o.way === 'down') w.way = o.way;
  if (isSide(o.side)) w.side = o.side;
  if (isWord(o.through)) w.through = o.through;
  return Object.keys(w).length ? w : undefined;
}

/** The word held in a draft by `miniWordAnswer`, or ''. */
export const miniHeld = (draft: unknown): string => {
  const w = record(draft).word;
  return isWord(w) ? w : '';
};

export interface MiniWordOptions<T> {
  /** Names the answer, such as "Spell a word". */
  label: string;
  about?: MiniA11y['about'];
  hint?: string;
  min: number;
  max: number;
  /** Verbs of the game's own that lead into a word, such as "walk". */
  verbs?: string[];
  /** The size of the grid, when players may say where a word goes. */
  rows?: number;
  cols?: number;
  /** Which ways of placing a word are understood. */
  takes?: ('way' | 'side' | 'through')[];
  /** Words on the board that `through` may name. */
  on?: string[];
  /** Other names for a side, such as `{ finish: 'up' }`. */
  sides?: Record<string, MiniSide>;
  /**
   * With the view's `draft`, a word that fits more than three places is held
   * there until the player says where. Pass `ctx.draft`, or null before any.
   */
  hold?: { draft: unknown };
  /** Every way to lay `word`, in an order that doesn't judge them, or why there is none. */
  find(word: string): T[] | string;
  /** Whether one way lies where the player said. */
  fits?(found: T, where: MiniWhere): boolean;
  /** What one way does. `many` is true when the player chooses among several. */
  result(found: T, word: string, many: boolean): MiniResolved;
  /** A word that works now, for tests. */
  sample?: string;
}

/**
 * An answer that turns a spoken word into a path or placement. Nothing it
 * could find is listed before the player speaks.
 */
export function miniWordAnswer<T>(o: MiniWordOptions<T>): MiniAnswer {
  const rows = o.rows ?? 0;
  const cols = o.cols ?? 0;
  const held = o.hold ? miniHeld(o.hold.draft) : '';
  const data: Record<string, Json> = { is: 'word', min: o.min, max: o.max };
  if (o.verbs) data.verbs = o.verbs;
  if (cols) Object.assign(data, { rows, cols });
  if (o.takes) data.takes = o.takes;
  if (o.on?.length) data.on = o.on.slice(0, 60);
  if (o.sides) data.sides = o.sides;
  if (held) data.held = held;

  const resolve = (input: unknown) => {
    const said =
      typeof input === 'string' ? { words: [input.toLowerCase()], sure: true } : record(input);
    const where = cols ? whereOf(said.where, rows, cols) : undefined;
    let words: string[] = Array.isArray(said.words) ? said.words.filter(isWord).slice(0, 6) : [];
    if (!words.length && held && where) words = [held];
    if (!words.length) return null;
    const sure = said.sure === true || !!where;
    let why = '';
    for (const word of words) {
      let found: T[] | string;
      if (word.length < o.min) found = `${up(word)} is too short. Use at least ${o.min} letters`;
      else if (word.length > o.max) found = `${up(word)} is too long. Use ${o.max} letters at most`;
      else
        try {
          found = o.find(word);
        } catch (e) {
          if (!isRefusal(e)) throw e;
          found = e.message;
        }
      if (typeof found !== 'string' && !found.length) found = `${up(word)} doesn't fit here`;
      if (typeof found !== 'string' && where && o.fits) {
        found = found.filter((f) => o.fits!(f, where));
        if (!found.length) found = `${up(word)} fits elsewhere, but not there`;
      }
      if (typeof found === 'string') {
        why ||= found;
        continue;
      }
      // A sample plays the first way, so that trials move on.
      if (found.length > OFFERED && o.hold && !where && said.first !== true) {
        return {
          draft: { word },
          quick: true,
          a11y: { label: `Choose ${up(word)}`, icon: 'word' },
          news: `${up(word)} fits ${found.length} places. Say a row or column`,
        } satisfies MiniResolved;
      }
      const many = found.length > 1;
      const out = found.slice(0, OFFERED).map((f) => o.result(f, word, many));
      if (found.length > OFFERED) {
        const more = `${found.length - OFFERED} more places. Name a row and column`;
        for (const r of out) {
          const a = typeof r.a11y === 'string' ? { label: r.a11y } : (r.a11y ?? {});
          r.a11y = { ...a, about: [...(a.about ?? []).slice(0, 4), more] };
        }
      }
      return out;
    }
    // Words that only might have been meant for the game pass on.
    if (!sure && said.loose === true) return null;
    return refuse(why);
  };

  return {
    answer: {
      id: 'word',
      kind: 'custom',
      reader: 'path',
      data,
      open: 'always',
      a11y: { label: o.label, icon: 'word', ...(o.about ? { about: o.about } : {}) },
      hint: o.hint ?? 'Say a word, or spell it out',
      resolve,
      ...(o.sample ? { sample: { words: [o.sample], sure: true, first: true } } : {}),
    },
  };
}

/** One place a word can go on a crossword. */
export interface MiniCrossPlay extends CrossPlay {
  /** The cells of the word asked for, and which way it runs. */
  cells: number[];
  way: CrossWay;
}

/**
 * Every legal way to lay `word` on a crossword from `rack`, in reading order.
 * Nothing is ranked.
 */
export function miniCrossPlays(
  cw: Crossword,
  board: string,
  rack: string,
  word: string,
  words: WordCheck,
): MiniCrossPlay[] {
  const out: MiniCrossPlay[] = [];
  const seen = new Set<string>();
  const empty = !cw.cells.some((i) => cw.letter(board, i));
  for (const start of cw.cells)
    for (const way of ['across', 'down'] as CrossWay[]) {
      const before = cw.next(start, way, -1);
      if (before >= 0 && cw.letter(board, before)) continue;
      const span = cw.span(start, word, way);
      if (!span) continue;
      const after = cw.next(span[span.length - 1][0], way);
      if (after >= 0 && cw.letter(board, after)) continue;
      const tiles: LaidTile[] = [];
      let left = rack;
      let ok = true;
      let touches = empty;
      for (const [i, l] of span) {
        const had = cw.letter(board, i);
        if (had) {
          if (had !== l) {
            ok = false;
            break;
          }
          touches = true;
          continue;
        }
        const k = left.indexOf(l);
        if (k < 0) {
          ok = false;
          break;
        }
        left = left.slice(0, k) + left.slice(k + 1);
        tiles.push([i, l]);
        if (!touches) touches = cw.grid.neighbors(i).some((j) => !!cw.letter(board, j));
      }
      if (!ok || !touches || !tiles.length) continue;
      const key = tiles.join(';');
      if (seen.has(key)) continue;
      seen.add(key);
      const p = cw.play(board, tiles, words, { rack });
      if (!p.problem) out.push({ ...p, cells: span.map(([i]) => i), way });
    }
  return out;
}

/** An answer that names some letters of a rack, such as "swap K and V". */
export function miniLettersAnswer(o: {
  id: string;
  label: string;
  rack: string;
  /** Verbs that lead in, such as "swap". */
  verbs: string[];
  hint?: string;
  a11y?: MiniA11y;
  result(letters: string): MiniResolved;
}): MiniAnswer {
  return {
    answer: {
      id: o.id,
      kind: 'custom',
      reader: 'path',
      data: { is: 'letters', rack: o.rack, verbs: o.verbs },
      open: 'always',
      a11y: { label: o.label, icon: 'swap', ...o.a11y },
      hint: o.hint ?? 'Say the letters, or "all"',
      resolve: (input: unknown) => {
        if (!isWord(input)) return null;
        let left = o.rack;
        for (const l of input) {
          const k = left.indexOf(l);
          if (k < 0)
            refuse(`You don't have ${input.split(l).length > 2 ? 'that many' : 'a'} ${up(l)}`);
          left = left.slice(0, k) + left.slice(k + 1);
        }
        return o.result(input);
      },
      sample: o.rack,
    },
  };
}

/** One stretch of a spoken route. */
export type MiniLeg =
  /** `n` cells that way, or as far as it goes with 0. */
  | { go: MiniSide; n: number }
  /** In a straight line to a cell. */
  | { to: number }
  /** Takes back `back` cells. */
  | { back: number };

/** A spoken route as the `path` reader hands it over. */
export type MiniRouteSaid = {
  /** The numbered start, from 1. */
  pair?: number;
  /** Which of that number's starts, such as "top 3". */
  side?: MiniSide;
  /** The cell to start from. */
  from?: number;
  legs: MiniLeg[];
  /** Draws straight on to the other end. */
  join?: boolean;
  erase?: boolean;
};

/** A route read back from what a device sent, or null. */
function miniRouteOf(v: unknown, size: number, pairs: number): MiniRouteSaid | null {
  const o = record(v);
  const cell = (c: unknown): c is number =>
    Number.isInteger(c) && (c as number) >= 0 && (c as number) < size;
  const out: MiniRouteSaid = { legs: [] };
  if (o.pair !== undefined) {
    if (!isCount(o.pair, pairs)) refuse(`There is no number ${Number(o.pair) || ''}`.trim());
    out.pair = o.pair;
  }
  if (isSide(o.side)) out.side = o.side;
  if (cell(o.from)) out.from = o.from;
  if (o.join === true) out.join = true;
  if (o.erase === true) out.erase = true;
  for (const l of Array.isArray(o.legs) ? o.legs.slice(0, 24) : []) {
    const x = record(l);
    if (isSide(x.go) && Number.isInteger(x.n) && x.n >= 0 && x.n <= size)
      out.legs.push({ go: x.go, n: x.n });
    else if (cell(x.to)) out.legs.push({ to: x.to });
    else if (isCount(x.back, size)) out.legs.push({ back: x.back });
    else return null;
  }
  return out.legs.length || out.join || out.erase ? out : null;
}

/**
 * `path` carried along `legs`, or why it can't go that way. `blocked` says
 * why a path can't step onto a cell, and `ends` whether it stops there.
 * Stepping back onto the path shortens it.
 */
export function miniWalk(
  g: GridShape,
  path: readonly number[],
  legs: readonly MiniLeg[],
  o: {
    blocked(path: readonly number[], i: number): string;
    ends(path: readonly number[]): boolean;
  },
): number[] | string {
  let p = path.slice();
  const head = () => p[p.length - 1];
  const step = (i: number): string => {
    if (i < 0) return 'That runs off the board';
    if (p.length > 1 && p[p.length - 2] === i) {
      p = p.slice(0, -1);
      return '';
    }
    if (o.ends(p)) return 'That path has already reached its end';
    const why = o.blocked(p, i);
    if (!why) p.push(i);
    return why;
  };
  for (const l of legs) {
    if ('back' in l) {
      if (p.length < 2) return 'That path has nothing to take back';
      p = p.slice(0, Math.max(1, p.length - l.back));
    } else if ('to' in l) {
      const k = p.indexOf(l.to);
      if (k >= 0) {
        p = p.slice(0, k + 1);
        continue;
      }
      const h = head();
      if (g.row(h) !== g.row(l.to) && g.col(h) !== g.col(l.to))
        return 'Draw in a straight line, or say each turn';
      for (const i of g.line(h, l.to)!.slice(1)) {
        const why = step(i);
        if (why) return why;
      }
    } else if (l.n) {
      for (let k = 0; k < l.n; k++) {
        const why = step(g.step(head(), SIDES[l.go]));
        if (why) return why;
      }
    } else {
      const first = g.step(head(), SIDES[l.go]);
      const why = step(first);
      if (why) return why;
      const backing = !p.includes(first);
      while (backing ? p.length > 1 : !o.ends(p)) {
        const i = g.step(head(), SIDES[l.go]);
        if (backing && p[p.length - 2] !== i) break;
        if (!backing && p.includes(i)) break;
        if (step(i)) break;
      }
    }
  }
  return p;
}

/** "right 2, down 1" for the cells of a path after its first. */
export function miniRouteName(g: GridShape, path: readonly number[]): string {
  const runs: [string, number][] = [];
  for (let k = 1; k < path.length; k++) {
    const dr = g.row(path[k]) - g.row(path[k - 1]);
    const dc = g.col(path[k]) - g.col(path[k - 1]);
    const way = dr < 0 ? 'up' : dr > 0 ? 'down' : dc < 0 ? 'left' : 'right';
    const last = runs[runs.length - 1];
    if (last?.[0] === way) last[1]++;
    else runs.push([way, 1]);
  }
  return runs.map(([w, n]) => `${w} ${n}`).join(', ');
}

/**
 * An answer that draws a route from numbered starts, such as "3 right 2,
 * down 1". `starts` lists the cells of each number. `going` is the number
 * whose unfinished path bare directions carry on.
 */
export function miniRouteAnswer(o: {
  label: string;
  about?: MiniA11y['about'];
  hint?: string;
  rows: number;
  cols: number;
  starts: number[][];
  going?: number;
  resolve(said: MiniRouteSaid): MiniResolved | MiniResolved[] | null;
  sample?: MiniRouteSaid;
}): MiniAnswer {
  return {
    answer: {
      id: 'route',
      kind: 'custom',
      reader: 'path',
      data: {
        is: 'route',
        rows: o.rows,
        cols: o.cols,
        starts: o.starts,
        ...(o.going ? { going: o.going } : {}),
      },
      open: 'always',
      a11y: { label: o.label, icon: 'move', ...(o.about ? { about: o.about } : {}) },
      hint: o.hint ?? 'Say a number and the way, like "2 right 3, down 1"',
      resolve: (input: unknown) => {
        const said = miniRouteOf(input, o.rows * o.cols, o.starts.length);
        return said ? o.resolve(said) : null;
      },
      ...(o.sample ? { sample: o.sample as unknown as Json } : {}),
    },
  };
}
