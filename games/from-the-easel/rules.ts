import { dayNumber, type Point, type StartContext, type Strength } from 'zolvery';
import {
  FULL,
  mirrored,
  type Painting,
  type Puzzle,
  type Stand,
  unpack,
  type Valley,
} from './valley';

export const ROUNDS = 3;
export const MAX = ROUNDS * FULL;
export const PER_FILE = 50;
const COUNT: Record<Strength, number> = { easy: 200, medium: 400, hard: 200 };

const E: Strength = 'easy';
const M: Strength = 'medium';
const H: Strength = 'hard';
/** Monday to Sunday. Every day opens with an easy painting. */
export const WEEK: Strength[][] = [
  [E, E, M],
  [E, M, M],
  [E, M, M],
  [E, M, M],
  [E, M, H],
  [E, M, H],
  [E, H, H],
];
export const DISTINCT = 175;

/** The stored paintings of a day. Each level runs through its own in turn. */
export function todays(day: string): { level: Strength; index: number; flip: boolean }[] {
  const n = dayNumber(day) + 3;
  const week = Math.floor(n / 7);
  const w = n - week * 7;
  const before = WEEK.slice(0, w).flat();
  const all = WEEK.flat();
  return WEEK[w].map((level, i) => {
    const of = (l: Strength[]) => l.filter((x) => x === level).length;
    const k = week * of(all) + of(before) + of(WEEK[w].slice(0, i));
    const c = COUNT[level];
    const lap = Math.floor(k / c);
    return { level, index: k - lap * c, flip: lap % 2 !== 0 };
  });
}

interface Round {
  puzzle: Puzzle;
  painting: Painting;
  /** Whether the way the painter faced is given away. */
  guided: boolean;
}
export interface Done {
  guess: Point;
  off: number;
  points: number;
  hinted: boolean;
}
export interface State {
  rounds: Round[];
  at: number;
  hinted: boolean;
  done: Done[];
}
export interface Shown {
  valley: Valley;
  painting: Painting;
  facing: number | null;
  guided: boolean;
  spots: Point[] | null;
  done?: Done & { stand: Stand };
}
export interface Seen {
  at: number;
  now: Shown;
  past: Shown[];
}

export const total = (done: readonly { points: number }[]) =>
  done.reduce((n, d) => n + d.points, 0);

/** Easy paintings look up the map. */
const looksUp = (p: Puzzle) => Math.abs(p.stand.facing - 270) <= 15;
const unique = (p: Puzzle) =>
  new Set(p.valley.marks.map((m) => m.kind)).size === p.valley.marks.length;

export const fileOf = (o: { level: Strength; index: number }) =>
  `${o.level}/${Math.floor(o.index / PER_FILE)}`;

export function plan(level: unknown): Strength[] {
  const one = [E, M, H].find((l) => l === level);
  return one ? [one, one, one] : [E, M, H];
}

export function read({ content, random, daily, day, settings }: StartContext) {
  if (!Array.isArray(content) || !content.length) throw new Error('Expected three paintings');
  // Uploaded content is three paintings. Loaded data is a file of them for each level.
  if (typeof content[0] === 'string') {
    if (content.length !== ROUNDS) throw new Error('Expected three paintings');
    return content.map((t, i) => {
      const puzzle = unpack(t);
      return { puzzle, guided: i === 0 && looksUp(puzzle) && unique(puzzle) };
    });
  }
  if (daily) {
    const list = todays(day);
    const files = [...new Set(list.map(fileOf))];
    return list.map((o) => {
      const p = unpack(content[files.indexOf(fileOf(o))]?.[o.index % PER_FILE]);
      return { puzzle: o.flip ? mirrored(p) : p, guided: o.level === E };
    });
  }
  const levels = plan(settings.level);
  const order = [...new Set(levels)];
  const decks = order.map((_, i) => random.shuffle<string>(content[i] ?? []));
  return levels.map((level) => {
    const p = unpack(decks[order.indexOf(level)].pop());
    return { puzzle: random.int(0, 1) ? mirrored(p) : p, guided: level === E };
  });
}

export const show = (r: Round, hinted: boolean, d?: Done): Shown => ({
  valley: r.puzzle.valley,
  painting: r.painting,
  facing: r.guided || d ? r.puzzle.stand.facing : null,
  guided: r.guided,
  spots: hinted && !d ? r.puzzle.spots : null,
  ...(d ? { done: { ...d, stand: r.puzzle.stand } } : {}),
});
