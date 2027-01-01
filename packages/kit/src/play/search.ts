// Bot search bounded by a count of positions, so every device reaches the same move.
import type { Random, Seat, Strength } from '../api';

/** A score for a won position. Use `-WIN` for a lost one and keep other scores far inside. */
export const WIN = 1_000_000;

/** Counts work. `spend` returns false once the budget is used up. */
export interface Budget {
  readonly left: number;
  readonly spent: number;
  readonly done: boolean;
  spend(n?: number): boolean;
}

export function budget(nodes: number): Budget {
  let spent = 0;
  return {
    get left() {
      return Math.max(0, nodes - spent);
    },
    get spent() {
      return spent;
    },
    get done() {
      return spent >= nodes;
    },
    spend(n = 1) {
      if (spent >= nodes) return false;
      spent += n;
      return true;
    },
  };
}

/** The item with the highest score, or undefined for an empty list. `random` breaks ties. */
export function bestOf<T>(
  items: readonly T[],
  score: (item: T) => number,
  random?: Random,
): T | undefined {
  let best: T[] = [];
  let top = -Infinity;
  for (const item of items) {
    const s = score(item);
    if (s > top || !best.length) {
      top = s;
      best = [item];
    } else if (s === top && random) best.push(item);
  }
  return best.length > 1 && random ? random.pick(best) : best[0];
}

export interface SearchOptions<S, M> {
  /** Legal moves. An empty list ends the line. List promising moves first. */
  moves(state: S): M[];
  /** Returns the next state and leaves `state` alone, unless `undo` is given. */
  apply(state: S, move: M): S;
  /** Reverses `apply` when it changes `state` in place. */
  undo?(state: S, move: M): void;
  /** How good `state` is for the searching seat. Return `WIN` or `-WIN` for decided games. */
  score(state: S): number;
  /** True when the game is over in `state`. */
  over?(state: S): boolean;
  /** Whose move it is. Give it for extra turns or more than two sides. Defaults to alternating. */
  turn?(state: S): Seat;
  /** The searching seat. Defaults to whoever moves first. Others all play against it. */
  seat?: Seat;
  /** Higher is searched first. */
  order?(state: S, move: M): number;
  /**
   * Outcomes of a roll or draw in `state`, with relative weights, or null when
   * a player moves. The search averages them. Needs `apply` to return a new state.
   */
  chance?(state: S): { state: S; p: number }[] | null;
  /** Most positions to visit. Defaults to 1000. Every root move is always tried once. */
  nodes?: number;
  /** Deepest line, in moves. Defaults to 8, at most 40. */
  depth?: number;
  /** Most moves tried below the root, after ordering. */
  width?: number;
  /** `easy` uses a tenth of `nodes` and slips sometimes; `medium` uses a third. Defaults to `hard`. */
  strength?: Strength;
  /** Breaks ties and drives `easy` slips. */
  random?: Random;
}

export interface SearchResult<M> {
  /** Null when there are no moves. */
  move: M | null;
  score: number;
  /** Deepest completed pass. */
  depth: number;
  nodes: number;
  /** Root moves, best first. Scores below the best may be upper bounds. */
  ranked: { move: M; score: number }[];
}

const SHARE: Record<Strength, number> = { easy: 0.1, medium: 0.35, hard: 1 };
const STOP = {};

/** Iterative deepening alpha-beta search. Faster wins and slower losses score better. */
export function search<S, M>(root: S, o: SearchOptions<S, M>): SearchResult<M> {
  const strength = o.strength ?? 'hard';
  const limit = Math.max(1, Math.floor((o.nodes ?? 1000) * SHARE[strength]));
  const maxDepth = Math.min(40, o.depth ?? (strength === 'easy' ? 2 : 8));
  const me = o.seat ?? (o.turn ? o.turn(root) : 0);
  let nodes = 0;
  let capped = false;

  const sorted = (s: S, list: M[], cut: boolean) => {
    let out = list;
    if (o.order && list.length > 1) {
      const order = o.order;
      out = list
        .map((m) => ({ m, k: order(s, m) }))
        .sort((a, b) => b.k - a.k)
        .map((x) => x.m);
    }
    return cut && o.width && out.length > o.width ? out.slice(0, o.width) : out;
  };

  const leaf = (s: S, ply: number) => {
    const v = o.score(s);
    return v >= WIN ? v - ply : v <= -WIN ? v + ply : v;
  };

  const visit = (
    s: S,
    depth: number,
    ply: number,
    alpha: number,
    beta: number,
    mine: boolean,
  ): number => {
    if (capped && nodes >= limit) throw STOP;
    nodes++;
    if (depth <= 0 || o.over?.(s)) return leaf(s, ply);
    const rolls = ply < 60 ? o.chance?.(s) : null;
    if (rolls?.length) {
      let sum = 0;
      let total = 0;
      for (const r of rolls) {
        sum += r.p * visit(r.state, depth, ply + 1, -Infinity, Infinity, mine);
        total += r.p;
      }
      return sum / total;
    }
    const list = sorted(s, o.moves(s), true);
    if (!list.length) return leaf(s, ply);
    const max = o.turn ? o.turn(s) === me : mine;
    let best = max ? -Infinity : Infinity;
    for (let i = 0; i < list.length; i++) {
      const next = o.apply(s, list[i]);
      let v: number;
      if (o.undo) {
        try {
          v = visit(next, depth - 1, ply + 1, alpha, beta, !max);
        } finally {
          o.undo(next, list[i]);
        }
      } else v = visit(next, depth - 1, ply + 1, alpha, beta, !max);
      if (max) {
        if (v > best) best = v;
        if (v > alpha) alpha = v;
      } else {
        if (v < best) best = v;
        if (v < beta) beta = v;
      }
      if (alpha >= beta) break;
    }
    return best;
  };

  let first = o.moves(root);
  if (!first.length) return { move: null, score: o.score(root), depth: 0, nodes: 0, ranked: [] };
  if (o.random) first = o.random.shuffle(first);
  let ranked = sorted(root, first, false).map((move) => ({ move, score: 0 }));
  if (ranked.length === 1) return { move: ranked[0].move, score: 0, depth: 0, nodes: 0, ranked };

  const exact = strength === 'easy' && !!o.random;
  let reached = 0;
  for (let depth = 1; depth <= maxDepth; depth++) {
    capped = depth > 1;
    const pass: { move: M; score: number }[] = [];
    let alpha = -Infinity;
    try {
      for (const { move } of ranked) {
        const next = o.apply(root, move);
        try {
          // One below the best keeps ties exact.
          const v = visit(next, depth - 1, 1, exact ? -Infinity : alpha - 1e-6, Infinity, false);
          pass.push({ move, score: v });
          if (v > alpha) alpha = v;
        } finally {
          if (o.undo) o.undo(next, move);
        }
      }
    } catch (e) {
      if (e !== STOP) throw e;
      // Moves finished in this pass are at least as informed as before.
      if (pass.length) {
        const seen = new Set(pass.map((p) => p.move));
        ranked = pass
          .sort((a, b) => b.score - a.score)
          .concat(ranked.filter((r) => !seen.has(r.move)));
      }
      break;
    }
    ranked = pass.sort((a, b) => b.score - a.score);
    reached = depth;
    if (Math.abs(ranked[0].score) > WIN / 2 || nodes >= limit) break;
  }

  let pick = ranked[0];
  if (exact && ranked.length > 1 && o.random!.next() < 0.3)
    pick = ranked[o.random!.int(1, Math.min(3, ranked.length - 1))];
  return { move: pick.move, score: pick.score, depth: reached, nodes, ranked };
}

export interface SampleOptions<S, M> {
  moves: readonly M[];
  /** One guess at the hidden state, such as a random deal of unseen cards. */
  world(random: Random): S;
  /** Plays `move` out in `world` and scores the outcome. Each call is one node. */
  playout(world: S, move: M, random: Random): number;
  random: Random;
  /** Most playouts. Defaults to 200. Every move is always tried once. */
  nodes?: number;
  strength?: Strength;
}

/** Flat Monte Carlo for games with hidden cards or dice. Every move meets the same worlds. */
export function sample<S, M>(o: SampleOptions<S, M>): SearchResult<M> {
  const n = o.moves.length;
  if (!n) return { move: null, score: 0, depth: 0, nodes: 0, ranked: [] };
  const limit = (o.nodes ?? 200) * SHARE[o.strength ?? 'hard'];
  const rounds = n === 1 ? 0 : Math.max(1, Math.floor(limit / n));
  const sums = o.moves.map(() => 0);
  for (let r = 0; r < rounds; r++) {
    const w = o.world(o.random);
    for (let i = 0; i < n; i++) sums[i] += o.playout(w, o.moves[i], o.random);
  }
  const ranked = o.moves
    .map((move, i) => ({ move, score: rounds ? sums[i] / rounds : 0 }))
    .sort((a, b) => b.score - a.score);
  return { move: ranked[0].move, score: ranked[0].score, depth: rounds, nodes: rounds * n, ranked };
}

export interface PlanOptions<S, M> {
  /** Moves that continue the turn. Leave out the move that ends it. */
  moves(state: S): M[];
  /** Returns the next state and leaves `state` alone. */
  apply(state: S, move: M): S;
  /** How good it is to end the turn in `state`. Play out what ending it does here. */
  score(state: S): number;
  /** Names a position, so the same moves in another order are tried once. */
  key?(state: S): string;
  /** Most positions to visit. Defaults to 200. */
  nodes?: number;
  /** Most moves in one plan. Defaults to 4. */
  depth?: number;
  /** How many of the best lines to follow further. Defaults to 4. */
  width?: number;
  /** `easy` uses a tenth of `nodes` and `medium` a third. Defaults to `hard`. */
  strength?: Strength;
  /** Breaks ties. */
  random?: Random;
}

export interface TurnPlanResult<M> {
  /** The moves to make before ending the turn. Empty when stopping now is best. */
  moves: M[];
  score: number;
  nodes: number;
}

/**
 * Plans a turn made of several moves by one player, such as playing cards
 * until the coins run out. It follows the most promising lines and stops
 * wherever stopping scores best.
 */
export function planTurn<S, M>(root: S, o: PlanOptions<S, M>): TurnPlanResult<M> {
  const limit = Math.max(1, Math.floor((o.nodes ?? 200) * SHARE[o.strength ?? 'hard']));
  const depth = Math.min(12, o.depth ?? 4);
  const width = Math.max(1, o.width ?? 4);
  const seen = new Set<string>();
  if (o.key) seen.add(o.key(root));
  let best: M[] = [];
  let top = o.score(root);
  let nodes = 0;
  let lines: { state: S; moves: M[]; score: number }[] = [{ state: root, moves: [], score: top }];
  for (let d = 0; d < depth && lines.length && top < WIN / 2; d++) {
    const next: typeof lines = [];
    for (const line of lines) {
      let list = o.moves(line.state);
      if (o.random && list.length > 1) list = o.random.shuffle(list);
      for (const m of list) {
        // Every first move is tried once.
        if (d > 0 && nodes >= limit) break;
        const state = o.apply(line.state, m);
        if (o.key) {
          const k = o.key(state);
          if (seen.has(k)) continue;
          seen.add(k);
        }
        nodes++;
        const score = o.score(state);
        const moves = line.moves.concat([m]);
        if (score > top) {
          top = score;
          best = moves;
        }
        next.push({ state, moves, score });
      }
    }
    if (nodes >= limit) break;
    lines = next.sort((a, b) => b.score - a.score).slice(0, width);
  }
  return { moves: best, score: top, nodes };
}
