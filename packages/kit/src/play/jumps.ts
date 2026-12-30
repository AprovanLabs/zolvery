// Moves that step once or jump over pieces in a chain, as in Halma. Jumped pieces stay.
import { ALL_DIRS, type Dir } from './grid';
import { HEX_DIRS } from './hex';

/** What `jumps` needs of a `grid` or `hexGrid`. */
export interface JumpBoard {
  readonly size: number;
  step(cell: number, dir: Dir, n?: number): number;
}

export interface JumpOptions {
  /** Defaults to `ALL_DIRS` on a grid and `HEX_DIRS` on a hex board. */
  dirs?: readonly Dir[];
  /** Also allows one step to an empty neighbor. Defaults to true. */
  steps?: boolean;
  /**
   * Allows jumps over a distant piece, landing as far beyond it as the
   * jumper stood before it. The way on both sides must be empty.
   */
  long?: boolean;
  /** Whether a move may end on `cell`. A chain may still pass through others. */
  stop?: (cell: number) => boolean;
}

export interface Jump {
  from: number;
  to: number;
  /** Every cell landed on, from `from` to `to`. */
  path: number[];
}

export interface Jumps {
  /** Every move of the piece on `from`, nearest first. */
  moves(values: readonly unknown[], from: number): Jump[];
  /** Only where those moves end, which is cheaper for bots. */
  reach(values: readonly unknown[], from: number): number[];
  /** The shortest path from `from` to `to`, or null when no move gets there. */
  path(values: readonly unknown[], from: number, to: number): number[] | null;
}

/**
 * Finds where a piece can go by one step or a chain of jumps over single
 * pieces. Null, 0, false, and '' are empty cells. Create it once at the top
 * of a file: `const j = jumps(g); j.moves(board, i)`.
 */
export function jumps(board: JumpBoard, options: JumpOptions = {}): Jumps {
  const dirs = options.dirs ?? ('within' in board ? HEX_DIRS : ALL_DIRS);
  const steps = options.steps ?? true;
  const long = !!options.long;
  const { size } = board;
  const ways = dirs.length;
  const next = new Int16Array(size * ways);
  const open = new Uint8Array(size);
  for (let i = 0; i < size; i++) {
    for (let d = 0; d < ways; d++) next[i * ways + d] = board.step(i, dirs[d]);
    open[i] = !options.stop || options.stop(i) ? 1 : 0;
  }
  // Scratch space reused by every search.
  const seen = new Int32Array(size);
  const back = new Int16Array(size);
  const queue = new Int16Array(size);
  let stamp = 0;

  /** Fills `queue` with every cell reached, `from` first, and returns how many. */
  const spread = (values: readonly unknown[], from: number, goal: number): number => {
    stamp++;
    seen[from] = stamp;
    queue[0] = from;
    let end = 1;
    for (let head = 0; head < end; head++) {
      const i = queue[head];
      for (let d = i * ways, stop = d + ways; d < stop; d++) {
        let over = next[d];
        if (over < 0) continue;
        const way = d - i * ways;
        let gap = 0;
        if (long)
          while (over >= 0 && (!values[over] || over === from)) {
            over = next[over * ways + way];
            gap++;
          }
        if (over < 0 || !values[over] || over === from) continue;
        let to = next[over * ways + way];
        while (to >= 0 && (!values[to] || to === from) && gap > 0) {
          to = next[to * ways + way];
          gap--;
        }
        if (to < 0 || seen[to] === stamp || values[to]) continue;
        seen[to] = stamp;
        back[to] = i;
        queue[end++] = to;
        if (to === goal) return end;
      }
    }
    return end;
  };

  const trail = (from: number, to: number) => {
    const out = [to];
    for (let i = to; i !== from; ) {
      i = back[i];
      out.push(i);
    }
    return out.reverse();
  };

  const isNear = (a: number, b: number) => {
    for (let d = 0; d < ways; d++) if (next[a * ways + d] === b) return true;
    return false;
  };

  /** Spreads from `from` and lists the cells a move may end on. */
  const reach = (values: readonly unknown[], from: number) => {
    const out: number[] = [];
    const end = spread(values, from, -1);
    if (steps)
      for (let d = 0; d < ways; d++) {
        const to = next[from * ways + d];
        if (to >= 0 && !values[to] && open[to]) {
          out.push(to);
          seen[to] = 0;
          back[to] = from;
        }
      }
    for (let k = 1; k < end; k++) {
      const to = queue[k];
      if (open[to] && seen[to] === stamp) out.push(to);
    }
    return out;
  };

  const path = (values: readonly unknown[], from: number, to: number) => {
    if (!(to >= 0 && to < size) || to === from || values[to] || !open[to]) return null;
    if (steps && isNear(from, to)) return [from, to];
    spread(values, from, to);
    return seen[to] === stamp ? trail(from, to) : null;
  };

  return {
    reach,
    path,
    moves: (values, from) => reach(values, from).map((to) => ({ from, to, path: trail(from, to) })),
  };
}
