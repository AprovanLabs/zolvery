// Pushing puzzles: one walker pushes blocks around a walled board.
import type { Random } from '../api';
import { type PuzzleSpace, solvePuzzle } from './explore';
import { flood } from './flood';
import { type GridShape, grid, ORTHO } from './grid';
import {
  puzzleBank,
  type StepGame,
  type StepPuzzle,
  type Steps,
  type StepsAnswered,
  stepPuzzle,
} from './sheet';
import { replaySteps, storedAnswers } from './stored';

/** A way to walk: 0 up, 1 right, 2 down, 3 left, as in `ORTHO`. */
export type PushWay = number;

/** A stored pushing puzzle. */
export interface PushPuzzle {
  /** The board as text, without its answer. */
  board: string;
}

/** Where the walker and blocks are. Never changed in place. */
export interface PushPos {
  /** The walker's cell. */
  at: number;
  /** Each block's cell, or -1 once it is gone. */
  blocks: number[];
  /** Each block's letter. */
  kinds: string[];
  /** Anything else your rules track. */
  extra?: any;
}

/** What stands on one cell of a pushing board. */
export interface PushSpot {
  cell: number;
  /** The floor character. */
  floor: string;
  /** Index of the block here, or -1. */
  block: number;
  /** The block's letter, or ''. */
  kind: string;
  walker: boolean;
}

export function pushSpot(room: PushRoom, pos: PushPos, cell: number): PushSpot {
  const block = pos.blocks.indexOf(cell);
  return {
    cell,
    floor: room.floor[cell],
    block,
    kind: block >= 0 ? pos.kinds[block] : '',
    walker: pos.at === cell,
  };
}

/** The fixed part of a pushing puzzle. */
export interface PushRoom<E = any> {
  readonly text: string;
  readonly grid: GridShape;
  readonly rows: number;
  readonly cols: number;
  readonly size: number;
  /** One floor character per cell. */
  readonly floor: string;
  /** What `extra` read. */
  readonly extra: E;
  readonly start: PushPos;
  /** The cell one step from `cell`, or -1. */
  next(cell: number, way: PushWay): number;
  /** The way from `a` to its neighbor `b`, or -1. */
  toward(a: number, b: number): PushWay;
  /** Steps between two cells, ignoring walls. */
  apart(a: number, b: number): number;
  /** True for walls, solid floors, and -1. */
  solid(cell: number): boolean;
  /** Cells with this floor character. */
  cells(floor: string): number[];
}

export interface PushRules<E = any> {
  /** Letters that stand for blocks. Defaults to `b`. */
  blocks?: string;
  /** Floor characters besides `.` and `#`. Defaults to `o`, a target. */
  floors?: string;
  /** Floor characters nothing can enter, such as a fixed statue. */
  solid?: string;
  /** Characters for a piece on a floor, like `{ B: 'bo' }`. Defaults to `B` for a block and `+` for the walker on `o`. */
  stacked?: Record<string, string>;
  /** Reads what follows the board after a space, such as a goal size. Throw an Error saying what is expected. */
  extra?(text: string, room: PushRoom<E>): E;
  /** Whether the walker may step onto `to`, which is open and free of blocks. */
  walk?(room: PushRoom<E>, at: PushPos, to: number): boolean;
  /** Whether block `i` may be pushed onto `to`, which is open and free. */
  enter?(room: PushRoom<E>, at: PushPos, i: number, to: number): boolean;
  /**
   * Replaces a push of block `i`, for merging or sliding. Return the new
   * position, null to refuse, or undefined for the usual push.
   */
  push?(room: PushRoom<E>, at: PushPos, i: number, way: PushWay): PushPos | null | undefined;
  /** Adjusts the position after every step. */
  after?(room: PushRoom<E>, before: PushPos, after: PushPos, way: PushWay): PushPos;
  /** Defaults to every `o` holding a block. */
  won?(room: PushRoom<E>, at: PushPos): boolean;
  /** Names a position for search and hints. Defaults to the blocks and the area the walker can reach. */
  key?(room: PushRoom<E>, at: PushPos): string;
  /** Whether a step changed more than where the walker stands. */
  shifted?(room: PushRoom<E>, before: PushPos, after: PushPos): boolean;
  /** Most steps a player may take. Defaults to 600. */
  most?: number;
}

/** One push and the walk that leads to it. */
export interface Shove {
  /** The steps to take, ending with the push. */
  steps: PushWay[];
  /** The block pushed. */
  block: number;
  way: PushWay;
  /** The position afterward. */
  to: PushPos;
}

export interface PushBoard<E = any> {
  readonly most: number;
  /** Reads a board. Throw an Error saying what is wrong. */
  room(puzzle: string | PushPuzzle): PushRoom<E>;
  /** Writes a board as text. `blocks` and `kinds` may be given in any order. */
  write(
    cols: number,
    floor: string,
    pos: Pick<PushPos, 'at' | 'blocks'> & { kinds?: readonly string[] },
    extra?: string,
  ): string;
  /** The position after one step, or null. */
  step(room: PushRoom<E>, at: PushPos, way: PushWay): PushPos | null;
  won(room: PushRoom<E>, at: PushPos): boolean;
  key(room: PushRoom<E>, at: PushPos): string;
  shifted(room: PushRoom<E>, before: PushPos, after: PushPos): boolean;
  /** Cells the walker can reach without pushing, its own first. */
  reach(room: PushRoom<E>, at: PushPos): number[];
  /** Steps that walk to `to` without pushing, or null. */
  walkTo(room: PushRoom<E>, at: PushPos, to: number): PushWay[] | null;
  /** Every push the walker can make next. */
  pushes(room: PushRoom<E>, at: PushPos): Shove[];
  /** The puzzle as pushes, for `solvePuzzle`, `explorePuzzle`, and `trialWins`. */
  space(room: PushRoom<E>, won?: (at: PushPos) => boolean): PuzzleSpace<PushPos, Shove>;
  /** Steps of a solution with the fewest pushes, or null. */
  solve(room: PushRoom<E>, nodes?: number, from?: PushPos): PushWay[] | null;
  /** Every position along some steps. */
  replay(puzzle: PushPuzzle, steps: readonly PushWay[]): PushPos[];
  /** The position after some steps. */
  now(puzzle: PushPuzzle, steps: readonly PushWay[]): PushPos;
  /** One text for every turned or mirrored copy of a board, to drop repeats. */
  same(text: string): string;
  /**
   * `read`, `solve`, `problem`, `done`, and `help` for `stepPuzzle`. The bank
   * keeps `<board>=<steps>`. Boards without steps are solved within `nodes`.
   */
  rules(
    bank?: string,
    nodes?: number,
  ): Required<
    Pick<StepPuzzle<PushPuzzle, PushWay>, 'read' | 'solve' | 'problem' | 'done' | 'help'>
  >;
  /** A whole `stepPuzzle` over a bank of `<board>=<steps>` lines. */
  game(
    o: Pick<
      StepPuzzle<PushPuzzle, PushWay>,
      'name' | 'description' | 'fewest' | 'ranked' | 'label'
    > & {
      bank: string;
      nodes?: number;
    },
  ): StepGame<PushPuzzle, PushWay>;
}

const LETTERS = 'urdl';
const SIDE = 16;
const MOST_BLOCKS = 16;

/** Spells steps as `urdl`. */
export const writeSteps = (steps: readonly PushWay[]): string =>
  steps.map((d) => LETTERS[d]).join('');

/** Reads steps spelled as `urdl`. */
export function readSteps(text: string): PushWay[] {
  if (!/^[urdl]*$/.test(text)) throw new Error('Steps are spelled with u, r, d, and l');
  return [...text].map((c) => LETTERS.indexOf(c));
}

/** Joins pushes into one list of steps. */
export const pushSteps = (moves: readonly Shove[]): PushWay[] => moves.flatMap((m) => m.steps);

const shapes = new Map<number, { g: GridShape; next: Int16Array }>();
function shape(rows: number, cols: number) {
  const id = rows * 100 + cols;
  let s = shapes.get(id);
  if (!s) {
    const g = grid(rows, cols);
    const next = new Int16Array(g.size * 4);
    for (const c of g.cells) for (let d = 0; d < 4; d++) next[c * 4 + d] = g.step(c, ORTHO[d]);
    s = { g, next };
    shapes.set(id, s);
  }
  return s;
}

const moved = (a: PushPos, b: PushPos) => {
  if (a.extra !== b.extra && JSON.stringify(a.extra) !== JSON.stringify(b.extra)) return true;
  if (a.blocks === b.blocks && a.kinds === b.kinds) return false;
  if (a.blocks.length !== b.blocks.length) return true;
  for (let i = 0; i < a.blocks.length; i++)
    if (a.blocks[i] !== b.blocks[i] || a.kinds[i] !== b.kinds[i]) return true;
  return false;
};

/**
 * The rules of a pushing puzzle. Create it once at the top of a file.
 * Boards are rows split by `/`, like `"#.../.@bo/#..."`, where `#` is a wall,
 * `.` floor, `@` the walker, and `b` a block. The edge of the board is a wall too.
 */
export function pushBoard<E = undefined>(r: PushRules<E> = {}): PushBoard<E> {
  const blocks = r.blocks ?? 'b';
  const solid = r.solid ?? '';
  const floors = `.${r.floors ?? 'o'}${solid}`;
  const stacked: Record<string, string> =
    r.stacked ?? (r.blocks || r.floors ? {} : { B: 'bo', '+': '@o' });
  const most = r.most ?? 600;
  const plain = !r.walk && !r.after;
  const rooms = new Map<string, PushRoom<E>>();
  const goals = new WeakMap<PushRoom<E>, number[]>();

  const won = (room: PushRoom<E>, p: PushPos) =>
    r.won ? r.won(room, p) : goals.get(room)!.every((c) => p.blocks.includes(c));
  const shifted = (room: PushRoom<E>, a: PushPos, b: PushPos) =>
    r.shifted ? r.shifted(room, a, b) : moved(a, b);

  function room(puzzle: string | PushPuzzle): PushRoom<E> {
    const text = (typeof puzzle === 'string' ? puzzle : puzzle.board).trim();
    const known = rooms.get(text);
    if (known) return known;
    const cut = text.indexOf(' ');
    const map = cut < 0 ? text : text.slice(0, cut);
    const rest = cut < 0 ? '' : text.slice(cut + 1).trim();
    if (rest && !r.extra) throw new Error('This board takes nothing after its rows');
    const lines = map.split('/');
    const rows = lines.length;
    const cols = lines[0].length;
    if (rows < 2 || cols < 2 || rows > SIDE || cols > SIDE || lines.some((l) => l.length !== cols))
      throw new Error(`A board is rows of equal length split by /, up to ${SIDE} a side`);
    const { g, next } = shape(rows, cols);
    let floor = '';
    const start: PushPos = { at: -1, blocks: [], kinds: [] };
    const walls = new Uint8Array(g.size);
    for (const c of g.cells) {
      const ch = lines[g.row(c)][g.col(c)];
      let piece = '';
      let f = ch;
      if (Object.hasOwn(stacked, ch)) [piece, f] = [stacked[ch][0], stacked[ch][1]];
      else if (ch === '@' || blocks.includes(ch)) [piece, f] = [ch, '.'];
      if (f !== '#' && !floors.includes(f)) throw new Error(`Unknown character "${ch}"`);
      if (f === '#' || solid.includes(f)) walls[c] = 1;
      if (piece === '@') {
        if (start.at >= 0) throw new Error('A board has one @');
        start.at = c;
      } else if (piece) {
        start.blocks.push(c);
        start.kinds.push(piece);
      }
      floor += f;
    }
    if (start.at < 0) throw new Error('A board needs an @ for the walker');
    if (start.blocks.length > MOST_BLOCKS)
      throw new Error(`A board holds at most ${MOST_BLOCKS} blocks`);
    const made = {
      text,
      grid: g,
      rows,
      cols,
      size: g.size,
      floor,
      extra: undefined as E,
      start,
      next: (c: number, d: PushWay) => (c < 0 ? -1 : next[c * 4 + d]),
      toward(a: number, b: number) {
        for (let d = 0; d < 4; d++) if (b >= 0 && next[a * 4 + d] === b) return d;
        return -1;
      },
      apart: (a: number, b: number) =>
        Math.abs(g.row(a) - g.row(b)) + Math.abs(g.col(a) - g.col(b)),
      solid: (c: number) => c < 0 || walls[c] === 1,
      cells: (f: string) => g.cells.filter((c) => floor[c] === f),
    };
    goals.set(made, made.cells('o'));
    if (!r.won && !goals.get(made)!.length) throw new Error('A board needs a target');
    if (r.extra) made.extra = r.extra(rest, made);
    if (rooms.size > 40) rooms.clear();
    rooms.set(text, made);
    return made;
  }

  function step(m: PushRoom<E>, p: PushPos, d: PushWay): PushPos | null {
    const to = m.next(p.at, d);
    if (m.solid(to)) return null;
    const i = p.blocks.indexOf(to);
    let q: PushPos | null | undefined;
    if (i < 0) {
      if (r.walk && !r.walk(m, p, to)) return null;
      q = { ...p, at: to };
    } else {
      q = r.push?.(m, p, i, d);
      if (q === null) return null;
      if (!q) {
        const on = m.next(to, d);
        if (m.solid(on) || p.blocks.includes(on) || (r.enter && !r.enter(m, p, i, on))) return null;
        const list = p.blocks.slice();
        list[i] = on;
        q = { ...p, at: to, blocks: list };
      }
    }
    return r.after ? r.after(m, p, q, d) : q;
  }

  /** Cells reached on foot and the cell each was reached from. */
  function walk(m: PushRoom<E>, p: PushPos) {
    const cells = [p.at];
    const back = new Int16Array(m.size).fill(-1);
    const taken = new Uint8Array(m.size);
    for (const b of p.blocks) if (b >= 0) taken[b] = 1;
    taken[p.at] = 1;
    const seen = plain ? null : [p];
    for (let k = 0; k < cells.length; k++) {
      for (let d = 0; d < 4; d++) {
        const c = m.next(cells[k], d);
        if (m.solid(c) || taken[c]) continue;
        if (seen) {
          const q = step(m, seen[k], d);
          if (!q || q.at !== c || shifted(m, seen[k], q)) continue;
          seen.push(q);
        }
        taken[c] = 1;
        back[c] = cells[k];
        cells.push(c);
      }
    }
    const way = (to: number) => {
      const out: PushWay[] = [];
      for (let c = to; back[c] >= 0; c = back[c]) out.push(m.toward(back[c], c));
      return out.reverse();
    };
    return { cells, way, has: (c: number) => c === p.at || back[c] >= 0 };
  }

  function key(m: PushRoom<E>, p: PushPos): string {
    if (r.key) return r.key(m, p);
    let low = p.at;
    for (const c of walk(m, p).cells) if (c < low) low = c;
    const list: number[] = [];
    for (let i = 0; i < p.blocks.length; i++)
      if (p.blocks[i] >= 0) list.push(p.kinds[i].charCodeAt(0) * 512 + p.blocks[i]);
    list.sort((a, b) => a - b);
    let k = String.fromCharCode(low + 256);
    for (const v of list) k += String.fromCharCode(v);
    return p.extra === undefined ? k : `${k}|${JSON.stringify(p.extra)}`;
  }

  function pushes(m: PushRoom<E>, p: PushPos): Shove[] {
    const w = walk(m, p);
    const out: Shove[] = [];
    for (let i = 0; i < p.blocks.length; i++) {
      const b = p.blocks[i];
      if (b < 0) continue;
      for (let d = 0; d < 4; d++) {
        const from = m.next(b, (d + 2) & 3);
        if (from < 0 || !w.has(from)) continue;
        const to = step(m, from === p.at ? p : { ...p, at: from }, d);
        if (to) out.push({ steps: [...w.way(from), d], block: i, way: d, to });
      }
    }
    return out;
  }

  const space = (
    m: PushRoom<E>,
    goal: (p: PushPos) => boolean = (p) => won(m, p),
  ): PuzzleSpace<PushPos, Shove> => ({
    moves: (p) => pushes(m, p),
    apply: (_, move) => move.to,
    key: (p) => key(m, p),
    solved: goal,
  });

  const solve = (m: PushRoom<E>, nodes = 500, from = m.start) => {
    const s = solvePuzzle(from, space(m), { nodes });
    return s.moves ? pushSteps(s.moves) : null;
  };

  const replay = replaySteps<PushPuzzle, PushWay, PushPos>(
    (p) => p.board,
    (p) => room(p).start,
    (at, d, p) => {
      const m = room(p);
      return Number.isInteger(d) && d >= 0 && d < 4 && !won(m, at) ? step(m, at, d) : null;
    },
  );
  const now = (p: PushPuzzle, steps: readonly PushWay[]) => {
    const all = replay(p, steps);
    return all[all.length - 1];
  };

  const under = new Map(Object.entries(stacked).map(([ch, pair]) => [pair, ch]));
  function write(
    cols: number,
    floor: string,
    pos: Pick<PushPos, 'at' | 'blocks'> & { kinds?: readonly string[] },
    extra?: string,
  ) {
    const out = [...floor];
    const put = (c: number, piece: string) => {
      const ch = floor[c] === '.' ? piece : under.get(piece + floor[c]);
      if (!ch) throw new Error(`No character puts "${piece}" on "${floor[c]}"`);
      out[c] = ch;
    };
    put(pos.at, '@');
    pos.blocks.forEach((c, i) => {
      if (c >= 0) put(c, pos.kinds?.[i] ?? blocks[0]);
    });
    const lines: string[] = [];
    for (let i = 0; i < out.length; i += cols) lines.push(out.slice(i, i + cols).join(''));
    return lines.join('/') + (extra ? ` ${extra}` : '');
  }

  function same(text: string) {
    const cut = text.indexOf('=');
    const board = cut < 0 ? text : text.slice(0, cut);
    const gap = board.indexOf(' ');
    const lines = (gap < 0 ? board : board.slice(0, gap)).split('/');
    const rest = gap < 0 ? '' : board.slice(gap);
    const flip = (l: string[]) => l.map((x) => [...x].reverse().join(''));
    const all = [lines, flip(lines), lines.slice().reverse(), flip(lines).reverse()];
    return all.map((l) => l.join('/')).sort()[0] + rest;
  }

  function rules(bank = '', nodes = 400) {
    const { read, solve: answer } = storedAnswers<PushPuzzle, PushWay>(bank, {
      read: (text) => ({ board: room(text).text }),
      write: (p) => p.board,
      answer: readSteps,
      solves: (p, steps) => {
        const all = replay(p, steps);
        return (
          steps.length <= most &&
          all.length === steps.length + 1 &&
          won(room(p), all[all.length - 1])
        );
      },
      search: (p) => solve(room(p), nodes),
    });
    return {
      read,
      solve: answer,
      done: (s: PushPuzzle & Steps<PushWay>) => won(room(s), now(s, s.steps)),
      problem(s: PushPuzzle & Steps<PushWay>, d: PushWay) {
        if (!Number.isInteger(d) || d < 0 || d > 3) return 'Move up, right, down, or left';
        if (s.steps.length >= most) return 'That is a lot of steps. Undo a few or start over';
        const m = room(s);
        const at = now(s, s.steps);
        if (won(m, at)) return 'This puzzle is solved';
        return step(m, at, d) ? '' : 'Something is in the way';
      },
      help(s: PushPuzzle & StepsAnswered<PushWay>) {
        const m = room(s);
        const mine = replay(s, s.steps);
        const best = replay(s, s.solution);
        const on = new Map<string, number>();
        best.forEach((at, i) => {
          on.set(key(m, at), i);
        });
        // Go back only as far as a position on the answer.
        let k = mine.length - 1;
        while (k > 0 && !on.has(key(m, mine[k]))) k--;
        const from = on.get(key(m, mine[k])) ?? 0;
        let to = Math.min(from + 1, best.length - 1);
        while (to < best.length - 1 && !shifted(m, best[to - 1], best[to])) to++;
        let out: PushWay[] | null = null;
        if (mine[k].at === best[from].at) out = s.solution.slice(from, to);
        else {
          // The walker stands elsewhere in the same area, so walk over first.
          const way = walk(m, mine[k]);
          const stand = best[to - 1].at;
          if (way.has(stand)) {
            out = [...way.way(stand), ...s.solution.slice(to - 1, to)];
            let at: PushPos | null = mine[k];
            for (const d of out) at = at && step(m, at, d);
            if (!at || key(m, at) !== key(m, best[to])) out = null;
          }
        }
        if (!out) {
          k = 0;
          while (k < s.steps.length && s.steps[k] === s.solution[k]) k++;
          to = Math.min(k + 1, best.length - 1);
          while (to < best.length - 1 && !shifted(m, best[to - 1], best[to])) to++;
          out = s.solution.slice(k, to);
        }
        const all = [...s.steps.slice(0, k), ...out];
        return all.length > most ? s.solution.slice(0, to) : all;
      },
    };
  }

  return {
    most,
    room,
    write,
    step,
    won,
    key,
    shifted,
    reach: (m, p) => walk(m, p).cells,
    walkTo(m, p, to) {
      if (!m.grid.isCell(to) || to === p.at) return null;
      const w = walk(m, p);
      return w.has(to) ? w.way(to) : null;
    },
    pushes,
    space,
    solve,
    replay,
    now,
    same,
    rules,
    game({ bank, nodes, ...o }) {
      const puzzles = puzzleBank(bank);
      return stepPuzzle<PushPuzzle, PushWay>({
        ...o,
        make: (level, random, day) => puzzles.pick(level, random, day),
        distinct: puzzles.count('medium'),
        ...rules(bank, nodes),
      });
    },
  };
}

export interface PushFloorOptions {
  /** How many cells are walls. */
  walls: number | readonly [least: number, most: number];
  /** Share of walls, from 0 to 1, that join another wall or the edge. Defaults to 0.5. */
  clump?: number;
}

/**
 * A random floor for a pushing puzzle, as `#` and `.` characters, whose open
 * cells all connect. Returns null when no such floor turned up.
 */
export function pushFloor(
  random: Random,
  rows: number,
  cols: number,
  { walls, clump = 0.5 }: PushFloorOptions,
): string | null {
  const { g, next } = shape(rows, cols);
  const count = typeof walls === 'number' ? walls : random.int(walls[0], walls[1]);
  for (let t = 0; t < 20; t++) {
    const out = new Array<string>(g.size).fill('.');
    const hugs = (c: number) => {
      for (let d = 0; d < 4; d++) {
        const n = next[c * 4 + d];
        if (n < 0 || out[n] === '#') return true;
      }
      return false;
    };
    for (let k = 0; k < count; k++) {
      let c = random.int(0, g.size - 1);
      const hug = random.next() < clump;
      for (let i = 0; i < 30 && (out[c] === '#' || (hug && !hugs(c))); i++)
        c = random.int(0, g.size - 1);
      out[c] = '#';
    }
    const first = out.indexOf('.');
    if (first < 0) return null;
    const open = out.filter((f) => f === '.').length;
    if (flood(g, first, (c) => out[c] === '.').length + 1 === open) return out.join('');
  }
  return null;
}
