// A small chess engine: iterative deepening alpha-beta with a capture search,
// bounded by a count of positions so every run does the same work. It has its
// own loop because chess needs captures played out and positions remembered.
import { type Budget, budget, type Random, type Strength, WIN } from 'zolvery';
import {
  BISHOP,
  BOARD,
  cellOf,
  edge,
  FULL_PHASE,
  KNIGHT,
  PASSANT,
  PAWN,
  type Position,
  QUEEN,
  ROOK,
  VALUE,
} from './chess';

const INF = WIN + 1000;
const MAX_PLY = 32;

interface Level {
  nodes: number;
  depth: number;
  /** Depth of the capture search. */
  quiet: number;
  /** Random spread added to each root move. */
  noise: number;
}

export const LEVELS: Record<Strength, Level> = {
  easy: { nodes: 200, depth: 1, quiet: 1, noise: 150 },
  medium: { nodes: 500, depth: 2, quiet: 3, noise: 25 },
  hard: { nodes: 1200, depth: 10, quiet: 5, noise: 0 },
};

const distance = (a: number, b: number) => BOARD.distance(cellOf(a), cellOf(b));

/** The score for the side to move. */
export function evaluate(pos: Position) {
  const n = pos.count;
  const phase = Math.min(pos.phase, FULL_PHASE);
  let s = ((pos.mid * phase + pos.end * (FULL_PHASE - phase)) / FULL_PHASE) | 0;
  if (n[BISHOP] > 1) s += 30;
  if (n[BISHOP | 8] > 1) s -= 30;
  if (phase <= 10) {
    const w = n[KNIGHT] * 3 + n[BISHOP] * 3 + n[ROOK] * 5 + n[QUEEN] * 9;
    const k = n[KNIGHT | 8] * 3 + n[BISHOP | 8] * 3 + n[ROOK | 8] * 5 + n[QUEEN | 8] * 9;
    const lead = w - k;
    if (lead >= 4 || lead <= -4) {
      // Drive the weaker king to the edge and bring the stronger one close.
      const strong = lead > 0 ? 0 : 1;
      const weak = pos.kings[strong ^ 1];
      const push = edge(weak) * 20 + (7 - distance(pos.kings[strong], weak)) * 12;
      s += strong ? -push : push;
    }
    // Without pawns, a minor piece ahead can't win.
    if ((s > 0 && !n[PAWN] && lead <= 3) || (s < 0 && !n[PAWN | 8] && lead >= -3)) s = (s / 8) | 0;
  }
  return (pos.side ? -s : s) + 8;
}

const EXACT = 0;
const LOWER = 1;
const UPPER = 2;

interface Found {
  move: number;
  score: number;
  depth: number;
  nodes: number;
}

class Search {
  work: Budget = budget(0);
  stopped = false;
  killers: number[] = [];
  history: number[] = [];
  /** Keys of the positions on the way here, oldest first. */
  path: number[];
  table = new Map<number, [number, number, number, number, number]>();

  constructor(
    readonly pos: Position,
    readonly level: Level,
    before: number[],
  ) {
    this.path = before.slice();
    for (let i = 0; i < MAX_PLY * 2; i++) this.killers.push(0);
    for (let i = 0; i < 256; i++) this.history.push(0);
  }

  repeated(ply: number) {
    const path = this.path;
    const at = path.length - 1;
    const key = path[at];
    const stop = Math.max(0, at - this.pos.half);
    let seen = 0;
    for (let i = at - 4; i >= stop; i -= 2) {
      if (path[i] !== key) continue;
      // Once inside the search is enough; before it, count toward three.
      if (i > at - ply || ++seen === 2) return true;
    }
    return false;
  }

  order(moves: number[], first: number, ply: number) {
    const b = this.pos.board;
    const scores: number[] = [];
    const k1 = this.killers[ply * 2];
    const k2 = this.killers[ply * 2 + 1];
    const side = this.pos.side << 7;
    for (let i = 0; i < moves.length; i++) {
      const m = moves[i];
      const to = (m >> 7) & 127;
      const promo = (m >> 14) & 7;
      const taken = m >> 17 === PASSANT ? PAWN : b[to] & 7;
      let s: number;
      if (m === first) s = 1e6;
      else if (taken)
        s = 100000 + VALUE[taken] * 10 - (b[m & 127] & 7) + (promo ? VALUE[promo] : 0);
      else if (promo) s = promo === QUEEN ? 109000 : -1000;
      else if (m === k1) s = 90000;
      else if (m === k2) s = 80000;
      else s = this.history[side | to];
      scores.push(s);
    }
    return scores;
  }

  /** Moves the best remaining move to `i`. */
  pick(moves: number[], scores: number[], i: number) {
    let best = i;
    for (let j = i + 1; j < moves.length; j++) if (scores[j] > scores[best]) best = j;
    const m = moves[best];
    if (best !== i) {
      moves[best] = moves[i];
      moves[i] = m;
      const s = scores[best];
      scores[best] = scores[i];
      scores[i] = s;
    }
    return m;
  }

  spend() {
    if (!this.work.spend()) this.stopped = true;
    return this.stopped;
  }

  quiet(alpha: number, beta: number, left: number): number {
    if (this.spend()) return 0;
    const pos = this.pos;
    const stand = evaluate(pos);
    if (stand >= beta || left <= 0) return stand;
    if (stand > alpha) alpha = stand;
    const moves = pos.generate(true);
    const scores = this.order(moves, 0, 0);
    const b = pos.board;
    for (let i = 0; i < moves.length; i++) {
      const m = this.pick(moves, scores, i);
      const to = (m >> 7) & 127;
      const promo = (m >> 14) & 7;
      const gain = VALUE[b[to] & 7] + (promo ? 800 : 0);
      if (stand + gain + 250 < alpha) continue;
      const cost = VALUE[b[m & 127] & 7];
      pos.make(m);
      // Skip captures that lose material to an obvious recapture.
      if (!pos.safe() || (!promo && cost > gain + 50 && pos.attacked(to, pos.side))) {
        pos.unmake();
        continue;
      }
      const s = -this.quiet(-beta, -alpha, left - 1);
      pos.unmake();
      if (this.stopped) return 0;
      if (s >= beta) return s;
      if (s > alpha) alpha = s;
    }
    return alpha;
  }

  search(depth: number, alpha: number, beta: number, ply: number, canPass: boolean): number {
    const pos = this.pos;
    if (pos.half >= 100 || pos.bare() || this.repeated(ply)) return 0;
    if (ply >= MAX_PLY - 1) return evaluate(pos);
    const check = pos.inCheck();
    if (check && (ply <= 1 || (this.level.depth > 2 && ply < 12))) depth++;
    if (depth <= 0) return this.quiet(alpha, beta, this.level.quiet);
    if (this.spend()) return 0;

    const key = this.path[this.path.length - 1];
    const hit = this.table.get(key);
    let first = 0;
    if (hit && hit[0] === pos.hash2) {
      first = hit[4];
      if (hit[1] >= depth) {
        let s = hit[2];
        if (s > WIN - 100) s -= ply;
        else if (s < -WIN + 100) s += ply;
        if (hit[3] === EXACT || (hit[3] === LOWER && s >= beta) || (hit[3] === UPPER && s <= alpha))
          return s;
      }
    }

    const narrow = beta - alpha === 1 && !check;
    const stand = narrow ? evaluate(pos) : 0;
    // Far enough ahead or behind that a shallow look won't change the answer.
    if (narrow && depth <= 2 && Math.abs(beta) < WIN - 100 && stand - 150 * depth >= beta)
      return stand;
    const futile = narrow && depth <= 2 && stand + 150 * depth <= alpha;

    if (canPass && narrow && depth >= 3 && pos.hasPieces(pos.side)) {
      if (stand >= beta) {
        const ep = pos.ep;
        pos.ep = -1;
        pos.pass();
        this.path.push(pos.key());
        const s = -this.search(depth - 3, -beta, -beta + 1, ply + 1, false);
        this.path.pop();
        pos.pass();
        pos.ep = ep;
        if (this.stopped) return 0;
        if (s >= beta) return beta;
      }
    }

    const moves = pos.generate();
    const scores = this.order(moves, first, ply);
    const start = alpha;
    let best = -INF;
    let bestMove = 0;
    let tried = 0;
    for (let i = 0; i < moves.length; i++) {
      const m = this.pick(moves, scores, i);
      const calm = scores[i] < 100000 && m !== first;
      pos.make(m);
      if (!pos.safe()) {
        pos.unmake();
        continue;
      }
      tried++;
      if (futile && calm && tried > 1 && !pos.inCheck()) {
        pos.unmake();
        continue;
      }
      this.path.push(pos.key());
      let s: number;
      if (tried === 1) s = -this.search(depth - 1, -beta, -alpha, ply + 1, true);
      else {
        const cut =
          calm && depth >= 3 && tried > 3 && !check && !pos.inCheck()
            ? depth >= 5 && tried > 8
              ? 2
              : 1
            : 0;
        s = -this.search(depth - 1 - cut, -alpha - 1, -alpha, ply + 1, true);
        if (s > alpha && (cut || s < beta))
          s = -this.search(depth - 1, -beta, -alpha, ply + 1, true);
      }
      this.path.pop();
      pos.unmake();
      if (this.stopped) return 0;
      if (s > best) {
        best = s;
        bestMove = m;
        if (s > alpha) {
          alpha = s;
          if (s >= beta) {
            if (!pos.board[(m >> 7) & 127] && m >> 17 !== PASSANT) {
              if (this.killers[ply * 2] !== m) {
                this.killers[ply * 2 + 1] = this.killers[ply * 2];
                this.killers[ply * 2] = m;
              }
              this.history[(pos.side << 7) | ((m >> 7) & 127)] += depth * depth;
            }
            break;
          }
        }
      }
    }
    if (!tried) return check ? -WIN + ply : 0;
    let stored = best;
    if (stored > WIN - 100) stored += ply;
    else if (stored < -WIN + 100) stored -= ply;
    const bound = best >= beta ? LOWER : best > start ? EXACT : UPPER;
    this.table.set(key, [pos.hash2, depth, stored, bound, bestMove]);
    return best;
  }
}

/**
 * Finds a move. `before` holds the keys of earlier positions since the last
 * capture or pawn move, oldest first, without the current one.
 */
export function think(
  pos: Position,
  strength: Strength,
  before: number[],
  random: Random,
  level = LEVELS[strength],
): Found {
  const moves = random.shuffle(pos.legal());
  const s = new Search(pos, level, before);
  s.path.push(pos.key());
  const found: Found = { move: moves[0], score: 0, depth: 0, nodes: 0 };
  if (moves.length === 1) {
    found.score = evaluate(pos);
    return found;
  }
  // Early variety keeps games from repeating the same opening.
  const spread = level.noise || (pos.full <= 4 ? 12 : 0);
  const jitter = new Map<number, number>();
  for (const m of moves) jitter.set(m, spread ? random.int(-spread, spread) : 0);

  for (let depth = 1; depth <= level.depth; depth++) {
    // The first pass gets a little extra so that every move is usually seen.
    s.work = budget(depth > 1 ? level.nodes - found.nodes : level.nodes + 400);
    let alpha = -INF;
    let best = moves[0];
    const scored: [number, number][] = [];
    for (const m of moves) {
      const j = jitter.get(m)!;
      pos.make(m);
      s.path.push(pos.key());
      let v: number;
      if (spread) v = -s.search(depth - 1, -INF, j - alpha, 1, true) + j;
      else if (alpha === -INF) v = -s.search(depth - 1, -INF, INF, 1, true);
      else {
        v = -s.search(depth - 1, -alpha - 1, -alpha, 1, true);
        if (v > alpha) v = -s.search(depth - 1, -INF, -alpha, 1, true);
      }
      s.path.pop();
      pos.unmake();
      if (s.stopped) break;
      scored.push([m, v]);
      if (v > alpha) {
        alpha = v;
        best = m;
      }
    }
    found.nodes += s.work.spent;
    if (s.stopped) {
      // The first move searched is the old best, so a better one found since is real.
      if (scored.length && (depth === 1 || (!spread && best !== moves[0]))) {
        found.move = best;
        found.score = alpha - jitter.get(best)!;
      }
      break;
    }
    found.move = best;
    found.score = alpha - jitter.get(best)!;
    found.depth = depth;
    if (spread) {
      scored.sort((a, b) => b[1] - a[1]);
      for (let i = 0; i < scored.length; i++) moves[i] = scored[i][0];
    } else {
      moves.splice(moves.indexOf(best), 1);
      moves.unshift(best);
    }
    if (found.score > WIN - 100 || (found.score < -WIN + 100 && depth > 2)) break;
    if (found.nodes > level.nodes / 2) break;
  }
  return found;
}

/** Whether a bot accepts a draw offered to it. `pos` has the offerer to move. */
export function accepts(pos: Position, strength: Strength, before: number[], random: Random) {
  const score = -think(pos, strength, before, random).score;
  return score < -150 || (pos.full > 30 && score < 20);
}

/** Chooses a move, or returns null to claim the draw on offer. */
export function choose(
  pos: Position,
  strength: Strength,
  before: number[],
  random: Random,
  canClaim: boolean,
) {
  const level = LEVELS[strength];
  // Long games get a shorter search, which bounds the work of a whole match.
  const nodes =
    pos.full > 40
      ? Math.max(level.nodes >> 1, ((level.nodes * (100 - pos.full)) / 60) | 0)
      : level.nodes;
  const { move, score } = think(pos, strength, before, random, { ...level, nodes });
  // A bot that has gone nowhere for long enough settles for the draw.
  if (canClaim && (score < 60 || pos.half >= 110)) return null;
  return move;
}
