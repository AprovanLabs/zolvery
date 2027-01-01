// Fill-in puzzles: a board of cells the player marks until it matches the one solution.
import type { Daily, GameDef, Random, Result, Setting, SetupContext, Strength } from '../api';
import { refuse } from '../core';
import { dayNumber, FASTEST_SOLVE, solved } from './puzzle';
import { budget } from './search';

const LEVELS: readonly Strength[] = ['easy', 'medium', 'hard'];
const levelOf = (v: unknown): Strength =>
  LEVELS.includes(v as Strength) ? (v as Strength) : 'medium';

/** The setting `level`, offering easy, medium, and hard. */
export const DIFFICULTY: Setting = {
  type: 'choice',
  label: 'Difficulty',
  options: [
    { value: 'easy', label: 'Easy' },
    { value: 'medium', label: 'Medium' },
    { value: 'hard', label: 'Hard' },
  ],
  default: 'medium',
};

/** Sets one cell to a value. 0 empties it. */
export type SheetFill = [cell: number, value: number];

/** What the player sees of a fill-in puzzle. */
export interface Sheet {
  /** One value per cell. 0 is empty. */
  cells: number[];
  /** Cells a check found wrong, until they change. */
  wrong: number[];
  /** Checks and hints used. */
  hints: number;
  /** The difficulty chosen in practice. Null in the daily match. */
  level: Strength | null;
  /** Cells fixed by the puzzle. */
  fixed?: number[];
}

/** A sheet with its answer, which stays hidden from the player. */
export type Answered = Sheet & { solution: number[] };

/** Changes `cells` in place for one fill, when one fill moves others as with pairs. Filling each changed cell back with its old value must restore the board. */
export type SheetWrite<P = any> = (cells: number[], cell: number, value: number, puzzle: P) => void;

/** A new sheet with fills applied. */
export function fillSheet<S extends Sheet>(
  s: S,
  fills: readonly SheetFill[],
  write?: SheetWrite<S>,
): S {
  const cells = s.cells.slice();
  for (const [i, v] of fills) {
    if (write) write(cells, i, v, s);
    else cells[i] = v;
  }
  return { ...s, cells, wrong: s.wrong.filter((i) => cells[i] === s.cells[i]) };
}

/** The fills that turn `from` into `to`. */
export function fillsBetween(from: readonly number[], to: readonly number[]): SheetFill[] {
  const out: SheetFill[] = [];
  for (let i = 0; i < to.length; i++) if (from[i] !== to[i]) out.push([i, to[i]]);
  return out;
}

// Banks

export interface PuzzleBank {
  count(level: Strength): number;
  get(level: Strength, index: number): string;
  /** The next puzzle in turn on a `day`, so none repeats until all have run. A random one without a day. */
  pick(level: Strength, random: Random, day?: string | null): string;
}

/**
 * Reads puzzles made ahead of time, one per line. Blank lines split them into
 * easy, medium, and hard groups. A single group serves every level.
 */
export function puzzleBank(text: string): PuzzleBank {
  let groups: string[][] | null = null;
  const of = (level: Strength) => {
    groups ??= text
      .trim()
      .split(/\n\s*\n/)
      .map((g) => g.trim().split('\n'));
    return groups[groups.length === 1 ? 0 : LEVELS.indexOf(levelOf(level))] ?? groups[0];
  };
  return {
    count: (level) => of(level).length,
    get: (level, i) => of(level)[i],
    pick(level, random, day) {
      const list = of(level);
      const n = day ? dayNumber(day) : random.int(0, list.length - 1);
      return list[((n % list.length) + list.length) % list.length];
    },
  };
}

/**
 * A copy of a board turned or mirrored in one of eight ways, chosen by `way`.
 * Oblong boards keep their shape. Use it to vary a stored puzzle.
 */
export function turnBoard<T>(cells: readonly T[], rows: number, cols: number = rows, way = 0): T[] {
  const w = ((way % 8) + 8) % 8;
  const swap = w >= 4 && rows === cols;
  const out: T[] = [];
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const y = w & 1 ? rows - 1 - r : r;
      const x = w & 2 ? cols - 1 - c : c;
      out.push(cells[swap ? x * cols + y : y * cols + x]);
    }
  }
  return out;
}

/** A way to turn a stored puzzle: the same for everyone on a `day`, random without one. */
export const turnOfDay = (random: Random, day?: string | null): number =>
  day ? dayNumber(day) % 8 : random.int(0, 7);

// Solving

export interface Solutions<T> {
  /** How many were found, up to the limit. */
  found: number;
  /** The solutions found. */
  list: T[];
  /** True when the search ran out of budget. */
  cut: boolean;
}

/** A puzzle being searched. It changes one position in place. */
export interface SearchSpace<T, C> {
  /** What to try next, fewest is best. Null when solved and empty at a dead end. */
  choices(): readonly C[] | null;
  play(choice: C): void;
  undo(choice: C): void;
  /** A copy of the solved position. */
  answer(): T;
}

/** Finds up to `limit` solutions, trying at most `nodes` choices. */
export function solutions<T, C>(space: SearchSpace<T, C>, limit = 2, nodes = 3000): Solutions<T> {
  const out: Solutions<T> = { found: 0, list: [], cut: false };
  const work = budget(nodes);
  const stack: { choices: readonly C[]; at: number }[] = [];
  const open = () => {
    const choices = space.choices();
    if (choices) stack.push({ choices, at: -1 });
    else {
      out.found++;
      out.list.push(space.answer());
      stack.push({ choices: [], at: -1 });
    }
  };
  open();
  while (stack.length && out.found < limit) {
    const top = stack[stack.length - 1];
    if (top.at >= 0) space.undo(top.choices[top.at]);
    if (++top.at >= top.choices.length) {
      stack.pop();
      continue;
    }
    if (!work.spend()) {
      out.cut = true;
      break;
    }
    space.play(top.choices[top.at]);
    open();
  }
  return out;
}

/** The solution when there is exactly one, otherwise null. */
export const onlySolution = <T>(s: Solutions<T>): T | null =>
  s.found === 1 && !s.cut ? s.list[0] : null;

// The rules

export interface SheetPuzzle<P extends object> {
  name: string;
  description: string;
  /** Makes or picks a puzzle, or its text for `read`. `day` is set for the daily puzzle. */
  make(level: Strength, random: Random, day: string | null): P | string;
  /** Reads the text `make` returns, so authors can upload puzzles too. Throw an Error saying what is expected. */
  read?(text: string): P;
  /** About how many different daily puzzles `make` gives. See `Daily.distinct`. */
  distinct?: number;
  /** The one solution, a value per cell with 0 for empty, or null when there isn't exactly one. */
  solve(puzzle: P): number[] | null;
  /** The highest value a cell takes. */
  most: number;
  /** Cells the puzzle fills in. 0 leaves a cell to the player. */
  given?(puzzle: P): number[];
  /** A value that marks a cell as meant to stay empty, such as a cross. */
  blank?: number;
  write?: SheetWrite<P>;
  /** The cell a hint fills in. Defaults to the first unsolved one. */
  next?(s: P & Answered): number;
}

export type SheetMoves<S> = {
  fill: (s: S, fills: SheetFill[]) => void;
  check: (s: S) => void;
  hint: (s: S) => void;
};

/** Where a puzzle comes from: the daily text, an upload, or a practice pick. */
function source<P extends object>(o: Pick<SheetPuzzle<P>, 'make' | 'read' | 'distinct'>) {
  const readText = o.read;
  const load = (made: unknown): P => {
    if (typeof made !== 'string') return made as P;
    if (!readText || made.length > 2000) throw new Error('A puzzle is a short text');
    return readText(made.trim());
  };
  const daily: Daily<string> = readText
    ? {
        optional: true,
        attempts: 1,
        content: ({ day, random }) => String(o.make('medium', random, day)),
      }
    : { optional: true, attempts: 1 };
  if (o.distinct !== undefined) daily.distinct = o.distinct;
  const begin = ({ content, settings, random, daily: today, day }: SetupContext) => {
    const uploaded = readText && content !== null && content !== undefined;
    const level = uploaded || today ? null : levelOf(settings.level);
    if (uploaded && typeof content !== 'string') throw new Error('A puzzle is a short text');
    const p = load(uploaded ? content : o.make(level ?? 'medium', random, level ? null : day));
    return { p, level };
  };
  return { daily, begin };
}

const won = (s: { hints: number; level: Strength | null }, name: string): Result =>
  solved(s.hints, s.level ? `Solved ${s.level} ${name}` : 'Solved');

/** A game's rules with a hidden solution. */
export type SheetGame<P> = GameDef<P & Answered, SheetMoves<P & Answered>, P & Sheet> & {
  view: (s: P & Answered) => P & Sheet;
};

/**
 * The rules of a fill-in puzzle with one solution: `defineGame(sheetPuzzle({...}))`.
 * Adds a daily puzzle, a difficulty setting, the moves `fill`, `check`, and `hint`, a bot, and a leaderboard.
 */
export function sheetPuzzle<P extends object>(o: SheetPuzzle<P>): SheetGame<P> {
  type S = P & Answered;
  const blank = o.blank ?? 0;
  const read = (v: number) => (v === blank ? 0 : v);
  const wrong = (s: S, i: number) => s.cells[i] !== 0 && read(s.cells[i]) !== s.solution[i];
  const open = (s: S, i: number) => s.solution[i] !== 0 && s.cells[i] !== s.solution[i];
  const put = (s: S, fills: SheetFill[]) => Object.assign(s, fillSheet(s, fills, o.write as any));
  const isFixed = (s: S, i: number) => !!s.fixed && s.fixed.includes(i);

  const { daily, begin } = source(o);

  return {
    name: o.name,
    description: o.description,
    settings: { level: DIFFICULTY },
    daily,
    setup(ctx): S {
      const { p, level } = begin(ctx);
      const solution = o.solve(p);
      if (!solution) throw new Error('A puzzle must have exactly one solution');
      const given = o.given?.(p);
      const s = {
        ...p,
        cells: given ? given.slice() : solution.map(() => 0),
        wrong: [],
        hints: 0,
        level,
        solution,
      } as unknown as S;
      if (given) s.fixed = given.flatMap((v, i) => (v ? [i] : []));
      if (!solution.some((_, i) => open(s, i))) throw new Error('A puzzle needs cells to fill');
      return s;
    },
    moves: {
      fill(s, fills) {
        const n = s.cells.length;
        if (!Array.isArray(fills) || !fills.length || fills.length > n * 2) {
          refuse('Choose a cell to fill');
        }
        for (const f of fills) {
          if (!Array.isArray(f) || f.length !== 2) refuse('Choose a cell to fill');
          const [i, v] = f;
          if (!Number.isInteger(i) || i < 0 || i >= n) refuse('There is no such cell');
          if (!Number.isInteger(v) || v < 0 || v > o.most) refuse("That can't go in a cell");
          if (isFixed(s, i)) refuse('That cell is part of the puzzle');
        }
        put(s, fills);
      },
      check(s) {
        if (!s.cells.some((v, i) => v && !isFixed(s, i))) refuse('Fill in a cell first');
        s.wrong = s.cells.flatMap((_, i) => (wrong(s, i) ? [i] : []));
        s.hints++;
      },
      hint(s) {
        let i = s.cells.findIndex((_, k) => wrong(s, k));
        if (i < 0) i = o.next ? o.next(s) : s.cells.findIndex((_, k) => open(s, k));
        if (i < 0 || i >= s.cells.length || (!open(s, i) && !wrong(s, i))) {
          i = s.cells.findIndex((_, k) => open(s, k));
        }
        put(s, [[i, s.solution[i] || blank]]);
        s.hints++;
      },
    },
    view: ({ solution: _, ...seen }) => seen as unknown as P & Sheet,
    end: (s): Result | null =>
      s.cells.every((v, i) => read(v) === s.solution[i]) ? won(s, o.name) : null,
    bot(v) {
      const answer = o.solve(v);
      if (!answer) return null;
      const fills = fillsBetween(v.cells, answer).filter(([i]) => read(v.cells[i]) !== answer[i]);
      return fills.length ? ['fill', fills] : null;
    },
    boards: { today: FASTEST_SOLVE },
  };
}

// Step-by-step puzzles

/** What the player sees of a puzzle solved by a sequence of steps. */
export interface Steps<T = any> {
  /** The steps taken so far. */
  steps: T[];
  hints: number;
  /** The difficulty chosen in practice. Null in the daily match. */
  level: Strength | null;
  /** Set once the player settles for a solve in a puzzle ranked by `fewest` or `ranked`. */
  settled?: boolean;
  /** The best solution, shown once a `ranked` puzzle that reveals it is over. */
  answer?: T[];
}

export type StepsAnswered<T = any> = Steps<T> & { solution: T[] };

/** Keeps the first `keep` steps and adds `more`. */
export type StepEdit<T = any> = [keep: number, more: T[]];

/** The most steps one move carries. */
export const MOST_STEPS = 100;

/** Steps with edits applied. */
export function editSteps<S extends Steps>(s: S, edits: readonly StepEdit[]): S {
  let steps = s.steps;
  for (const [keep, more] of edits) steps = steps.slice(0, keep).concat(more);
  return { ...s, steps };
}

/** How many leading steps two sequences share. */
export function sharedSteps(a: readonly unknown[], b: readonly unknown[]): number {
  let k = 0;
  while (k < a.length && k < b.length && JSON.stringify(a[k]) === JSON.stringify(b[k])) k++;
  return k;
}

export interface StepPuzzle<P extends object, T> {
  name: string;
  description: string;
  /** Makes or picks a puzzle, or its text for `read`. `day` is set for the daily puzzle. */
  make(level: Strength, random: Random, day: string | null): P | string;
  /** Reads the text `make` returns, so authors can upload puzzles too. Throw an Error saying what is expected. */
  read?(text: string): P;
  /** About how many different daily puzzles `make` gives. See `Daily.distinct`. */
  distinct?: number;
  /** Steps that solve the puzzle, or null when it can't be solved or has too many answers. */
  solve(puzzle: P): T[] | null;
  /** Why `step` can't follow the steps taken, or '' when it can. `step` comes from a player. */
  problem(s: P & Steps<T>, step: T): string;
  /** True once the steps solve the puzzle. */
  done(s: P & Steps<T>): boolean;
  /** The steps after a hint. Defaults to the right ones so far and the next. */
  help?(s: P & StepsAnswered<T>): T[];
  /**
   * Ranks daily solves by fewest steps, then time, on a board with this title.
   * `solve` gives a shortest solution. A longer solve waits for the `finish`
   * move, so players may go back and improve it.
   */
  fewest?: string;
  /**
   * Ranks daily solves by a score of your own, then time. `solve` gives a
   * best solution. A worse solve waits for the `finish` move.
   */
  ranked?: StepRanking<P, T>;
  /** Words for a solve, such as "Finished in 8 moves". */
  label?(s: P & StepsAnswered<T>): string;
}

/** How a `stepPuzzle` scores its solves. */
export interface StepRanking<P extends object, T> {
  /** Title of the leaderboard. */
  title: string;
  /** What the steps taken are worth. */
  score(s: P & Steps<T>): number;
  /** `asc` when lower is better. Defaults to `desc`. */
  order?: 'asc' | 'desc';
  /** Shows the best solution as `answer` once the puzzle is over. */
  reveal?: boolean;
}

export type StepMoves<S, T> = {
  step: (s: S, edits: StepEdit<T>[]) => void;
  hint: (s: S) => void;
  /** Only in puzzles ranked by `fewest` or `ranked`. */
  finish: (s: S) => void;
};

export type StepGame<P, T> = GameDef<
  P & StepsAnswered<T>,
  StepMoves<P & StepsAnswered<T>, T>,
  P & Steps<T>
> & { view: (s: P & StepsAnswered<T>) => P & Steps<T> };

/**
 * The rules of a puzzle solved by a sequence of steps, such as a path:
 * `defineGame(stepPuzzle({...}))`. Adds what `sheetPuzzle` adds, with the moves `step` and `hint`.
 */
export function stepPuzzle<P extends object, T>(o: StepPuzzle<P, T>): StepGame<P, T> {
  type S = P & StepsAnswered<T>;
  const { daily, begin } = source(o);
  const rank: StepRanking<P, T> | undefined =
    o.ranked ??
    (o.fewest ? { title: o.fewest, order: 'asc', score: (s) => s.steps.length } : undefined);
  const over = (s: S) => {
    if (!o.done(s)) return false;
    if (!rank || s.settled) return true;
    const mine = rank.score(s);
    const top = rank.score({ ...s, steps: s.solution });
    return rank.order === 'asc' ? mine <= top : mine >= top;
  };
  const finish = {
    finish(s: S) {
      if (!o.done(s)) refuse('Finish the puzzle first');
      s.settled = true;
    },
  };
  return {
    name: o.name,
    description: o.description,
    settings: { level: DIFFICULTY },
    daily,
    setup(ctx): S {
      const { p, level } = begin(ctx);
      const solution = o.solve(p);
      if (!solution?.length) throw new Error('A puzzle must have exactly one solution');
      return { ...p, steps: [], hints: 0, level, solution } as unknown as S;
    },
    moves: {
      ...((rank ? finish : {}) as typeof finish),
      step(s, edits) {
        if (!Array.isArray(edits) || !edits.length || edits.length > MOST_STEPS) {
          refuse('Choose a step');
        }
        let added = 0;
        for (const e of edits) {
          if (!Array.isArray(e) || e.length !== 2) refuse('Choose a step');
          const [keep, more] = e;
          if (!Number.isInteger(keep) || keep < 0 || keep > s.steps.length) {
            refuse('There is no such step');
          }
          if (!Array.isArray(more)) refuse('Choose a step');
          added += more.length;
          if (added > MOST_STEPS * 2) refuse('Too many steps at once');
          s.steps = s.steps.slice(0, keep);
          for (const step of more) {
            const why = o.problem(s, step);
            if (why) refuse(why);
            s.steps.push(step);
          }
        }
      },
      hint(s) {
        s.steps = o.help ? o.help(s) : s.solution.slice(0, sharedSteps(s.steps, s.solution) + 1);
        s.hints++;
      },
    },
    view(s) {
      const { solution, ...seen } = s;
      const shown = seen as unknown as P & Steps<T>;
      if (rank?.reveal && over(s)) shown.answer = solution;
      return shown;
    },
    end(s) {
      if (!over(s)) return null;
      return o.label ? solved(s.hints, o.label(s)) : won(s, o.name);
    },
    bot(v) {
      const answer = o.solve(v);
      if (!answer) return null;
      const keep = sharedSteps(v.steps, answer);
      return ['step', [[keep, answer.slice(keep, keep + MOST_STEPS)]]];
    },
    boards: {
      today: rank
        ? {
            ...FASTEST_SOLVE,
            title: rank.title,
            order: rank.order ?? 'desc',
            tiebreak: 'time',
            score: (s: S) => rank.score(s),
          }
        : FASTEST_SOLVE,
    },
  };
}
