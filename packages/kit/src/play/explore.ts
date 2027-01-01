// Searching and grading puzzles solved by a sequence of moves. Every search
// is bounded by a count of positions, so one seed gives the same puzzle anywhere.
import type { Random, Strength } from '../api';
import { chance } from '../runtime/chance';
import { bestOf } from './search';

/** A puzzle one player solves move by move. Positions are never changed in place. */
export interface PuzzleSpace<S, M> {
  /** Legal moves. An empty list is a dead end. */
  moves(at: S): readonly M[];
  /** The position after `move`. Leaves `at` alone. */
  apply(at: S, move: M): S;
  /** Names a position, so one reached in several orders is searched once. */
  key(at: S): string;
  /** True once the puzzle is solved. */
  solved?(at: S): boolean;
}

export interface ExploreLimits {
  /** Most positions to find. Defaults to 500. Generators outside the rules may use far more. */
  nodes?: number;
  /** Most moves from the start. */
  depth?: number;
}

/** Every position found from a start, nearest first. Index 0 is the start. */
export interface Explored<S, M> {
  readonly states: readonly S[];
  /** Fewest moves from the start to each position. */
  readonly depth: readonly number[];
  /** The position each was first reached from, or -1 at the start. */
  readonly from: readonly number[];
  /** Index of the nearest solved position, or -1. */
  readonly goal: number;
  /** True when `nodes` ran out before every position was found. */
  readonly cut: boolean;
  /** The moves that lead to position `i`. */
  path(i: number): M[];
  /** Indexes of the positions on the way to `i`, start included. */
  line(i: number): number[];
  /** Index of a position, or -1. */
  find(at: S): number;
}

/**
 * Finds every position reachable from `start`, breadth first. Use it to see
 * what a layout allows before choosing its goal. With `stop`, the search ends
 * at the first solved position.
 */
export function explorePuzzle<S, M>(
  start: S,
  space: PuzzleSpace<S, M>,
  { nodes = 500, depth: deepest = Infinity, stop = false }: ExploreLimits & { stop?: boolean } = {},
): Explored<S, M> {
  const states: S[] = [start];
  const depth = [0];
  const from = [-1];
  const via: M[] = [undefined as M];
  const seen = new Map<string, number>([[space.key(start), 0]]);
  let goal = space.solved?.(start) ? 0 : -1;
  let cut = false;
  search: for (let i = 0; i < states.length; i++) {
    if (stop && goal >= 0) break;
    if (depth[i] >= deepest) continue;
    const at = states[i];
    for (const m of space.moves(at)) {
      const next = space.apply(at, m);
      const k = space.key(next);
      if (seen.has(k)) continue;
      if (states.length >= nodes) {
        cut = true;
        break search;
      }
      const j = states.length;
      seen.set(k, j);
      states.push(next);
      depth.push(depth[i] + 1);
      from.push(i);
      via.push(m);
      if (goal < 0 && space.solved?.(next)) {
        goal = j;
        if (stop) break search;
      }
    }
  }
  const line = (i: number) => {
    const out: number[] = [];
    for (let j = i; j >= 0; j = from[j]) out.push(j);
    return out.reverse();
  };
  return {
    states,
    depth,
    from,
    goal,
    cut,
    line,
    path: (i) =>
      line(i)
        .slice(1)
        .map((j) => via[j]),
    find: (at) => seen.get(space.key(at)) ?? -1,
  };
}

export interface Solved<S, M> {
  /** The fewest moves that solve the puzzle, or null. */
  moves: M[] | null;
  /** The solved position, or null. */
  end: S | null;
  /** Positions found on the way. More usually means a harder puzzle. */
  nodes: number;
  /** True when the search gave up. */
  cut: boolean;
}

/** The shortest way to solve a puzzle. */
export function solvePuzzle<S, M>(
  start: S,
  space: PuzzleSpace<S, M>,
  limits: ExploreLimits = {},
): Solved<S, M> {
  const e = explorePuzzle(start, space, { ...limits, stop: true });
  const found = e.goal >= 0;
  return {
    moves: found ? e.path(e.goal) : null,
    end: found ? e.states[e.goal] : null,
    nodes: e.states.length,
    cut: e.cut,
  };
}

export interface BeamOptions<S> {
  /** How promising a position looks. Higher is better. */
  score(at: S): number;
  /** Lines followed at each depth. Defaults to 50. */
  width?: number;
  /** Most moves in a line. Defaults to 20. */
  depth?: number;
  /** Most positions to try. Defaults to 20000. */
  nodes?: number;
  /** Breaks ties. */
  random?: Random;
}

export interface BeamLine<S, M> {
  moves: M[];
  end: S;
  score: number;
  /** True when `end` solves the puzzle. */
  solved: boolean;
  nodes: number;
}

/**
 * Follows only the most promising lines, for puzzles too large to search
 * fully. Ends at the first solved position, or else at the best one seen.
 * The line found may be longer than the shortest.
 */
export function beamSearch<S, M>(
  start: S,
  space: PuzzleSpace<S, M>,
  { score, width = 50, depth = 20, nodes = 20000, random }: BeamOptions<S>,
): BeamLine<S, M> {
  interface Link {
    at: S;
    up: Link | null;
    move: M;
    score: number;
  }
  const root: Link = { at: start, up: null, move: undefined as M, score: score(start) };
  const seen = new Set([space.key(start)]);
  let tried = 0;
  const done = (l: Link, solved: boolean): BeamLine<S, M> => {
    const moves: M[] = [];
    for (let x = l; x.up; x = x.up) moves.push(x.move);
    return { moves: moves.reverse(), end: l.at, score: l.score, solved, nodes: tried };
  };
  if (space.solved?.(start)) return done(root, true);
  let best = root;
  let beam = [root];
  for (let d = 0; d < depth && beam.length && tried < nodes; d++) {
    const next: Link[] = [];
    for (const l of beam) {
      let list = space.moves(l.at);
      if (random && list.length > 1) list = random.shuffle(list);
      for (const move of list) {
        if (tried >= nodes) break;
        const at = space.apply(l.at, move);
        const k = space.key(at);
        if (seen.has(k)) continue;
        seen.add(k);
        tried++;
        const n = { at, up: l, move, score: score(at) };
        if (space.solved?.(at)) return done(n, true);
        if (n.score > best.score) best = n;
        next.push(n);
      }
    }
    beam = next.sort((a, b) => b.score - a.score).slice(0, width);
  }
  return done(best, false);
}

export interface TrialPlay<S> {
  random: Random;
  /** Most moves in one game. */
  depth: number;
  /** Games played. Defaults to 40, or 10 with `score`. */
  tries?: number;
  /**
   * Plays greedily, always taking the move that looks best now. Higher is
   * better. Without it moves are random.
   */
  score?(at: S): number;
  /** Stops early once the share of wins must pass this, and returns a share above it. */
  most?: number;
}

/**
 * The share of games, from 0 to 1, that a careless player wins. Drop puzzles
 * that random or greedy play solves too often.
 */
export function trialWins<S, M>(
  start: S,
  space: PuzzleSpace<S, M>,
  { random, depth, score, tries = score ? 10 : 40, most = 1 }: TrialPlay<S>,
): number {
  let wins = 0;
  for (let t = 0; t < tries; t++) {
    let at = start;
    const seen = score ? new Set([space.key(at)]) : null;
    let won = !!space.solved?.(at);
    for (let k = 0; k < depth && !won; k++) {
      const list = space.moves(at);
      if (!list.length) break;
      if (score && seen) {
        const open: { at: S; key: string; v: number }[] = [];
        for (const m of list) {
          const next = space.apply(at, m);
          const key = space.key(next);
          if (seen.has(key)) continue;
          open.push({ at: next, key, v: space.solved?.(next) ? Infinity : score(next) });
        }
        const pick = bestOf(open, (o) => o.v, random);
        if (!pick) break;
        seen.add(pick.key);
        at = pick.at;
      } else at = space.apply(at, random.pick(list));
      won = !!space.solved?.(at);
    }
    if (won && ++wins / tries > most) return wins / tries;
  }
  return tries ? wins / tries : 0;
}

/** How many moves along a line make `score` look worse. More usually means a less obvious puzzle. */
export function setbacks<S>(line: readonly S[], score: (at: S) => number): number {
  let n = 0;
  for (let i = 1; i < line.length; i++) if (score(line[i]) < score(line[i - 1])) n++;
  return n;
}

/** Makes one puzzle as a line of text, the same for the same seed and level, or null when none turned up. */
export type PuzzleMaker = (seed: string, level: Strength) => string | null;

function seedOf(text: string): string {
  let out = '';
  for (let k = 0; k < 8; k++) {
    let h = (0x811c9dc5 ^ Math.imul(k + 1, 0x9e3779b1)) >>> 0;
    for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 0x01000193);
    h = Math.imul(h ^ (h >>> 16), 0x85ebca6b);
    h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
    out += ((h ^ (h >>> 16)) >>> 0).toString(16).padStart(8, '0');
  }
  return out;
}

/**
 * A generator that turns any seed and a level into one puzzle. `make` tries
 * once and returns a checked puzzle or null, up to `tries` times. Export it
 * from a file of its own, free of Node and the DOM, so both `pnpm puzzles`
 * and a server can call it.
 */
export function puzzleMaker(
  make: (level: Strength, random: Random) => string | null,
  tries = 500,
): PuzzleMaker {
  return (seed, level) => {
    const random = chance(seedOf(`${level}:${seed}`));
    for (let i = 0; i < tries; i++) {
      const made = make(level, random);
      if (made) return made;
    }
    return null;
  };
}
