// Blocks that cover several cells of a grid: turning, fitting, and sliding them.
import { type Dir, type GridShape, ORTHO } from './grid';

/**
 * The cells a block covers, as `[row, col]` from the top left corner of the
 * box around it. Turning and flipping keep the cells in their order, so the
 * first cell of a domino stays the first.
 */
export type BlockShape = readonly Dir[];

function settled(cells: readonly Dir[]): Dir[] {
  let top = Infinity;
  let left = Infinity;
  for (const [r, c] of cells) {
    if (r < top) top = r;
    if (c < left) left = c;
  }
  return cells.map(([r, c]) => [r - top, c - left]);
}

/**
 * A block's shape. `blockShape(1, 3)` is a bar three cells wide, and
 * `blockShape('#./##')` or `blockShape(['#.', '##'])` reads a drawing, where
 * any mark but `.` and a space is a cell. A list of `[row, col]` is moved up
 * against the corner.
 */
export function blockShape(rows: number, cols: number): Dir[];
export function blockShape(from: string | readonly string[] | BlockShape): Dir[];
export function blockShape(
  from: number | string | readonly string[] | BlockShape,
  cols = 1,
): Dir[] {
  const out: Dir[] = [];
  if (typeof from === 'number') {
    for (let r = 0; r < from; r++) for (let c = 0; c < cols; c++) out.push([r, c]);
  } else if (typeof from === 'string' || typeof from[0] === 'string') {
    const lines = typeof from === 'string' ? from.split(/[/\n]/) : (from as readonly string[]);
    lines.forEach((line, r) => {
      for (let c = 0; c < line.length; c++)
        if (line[c] !== '.' && line[c] !== ' ') out.push([r, c]);
    });
  } else if (from.length) return settled(from as BlockShape);
  if (!out.length) throw new Error('A block needs at least one cell');
  return settled(out);
}

/** The `[rows, cols]` of the box around a shape. */
export function blockSize(shape: BlockShape): [rows: number, cols: number] {
  let rows = 0;
  let cols = 0;
  for (const [r, c] of shape) {
    if (r >= rows) rows = r + 1;
    if (c >= cols) cols = c + 1;
  }
  return [rows, cols];
}

/** A shape turned clockwise by quarter turns. -1 turns it back. */
export function turnBlock(shape: BlockShape, quarters = 1): Dir[] {
  const q = ((quarters % 4) + 4) % 4;
  return settled(
    shape.map(
      ([r, c]): Dir => (q === 0 ? [r, c] : q === 1 ? [c, -r] : q === 2 ? [-r, -c] : [-c, r]),
    ),
  );
}

/** A shape mirrored left to right. */
export const flipBlock = (shape: BlockShape): Dir[] => settled(shape.map(([r, c]) => [r, -c]));

/** One text for every list of cells that covers the same shape, whatever their order. */
export const blockKey = (shape: BlockShape): string =>
  settled(shape)
    .sort((a, b) => a[0] - b[0] || a[1] - b[1])
    .map(([r, c]) => `${r},${c}`)
    .join(' ');

/**
 * Every different way a shape can lie, starting as given: up to four turns,
 * or eight with `flip`. `ordered` keeps ways that differ only in which cell
 * is which, as for dominoes.
 */
export function blockTurns(
  shape: BlockShape,
  { flip = false, ordered = false }: { flip?: boolean; ordered?: boolean } = {},
): Dir[][] {
  const seen = new Set<string>();
  const out: Dir[][] = [];
  for (const side of flip ? [shape, flipBlock(shape)] : [shape])
    for (let q = 0; q < 4; q++) {
      const s = turnBlock(side, q);
      const key = ordered ? s.join(';') : blockKey(s);
      if (seen.has(key)) continue;
      seen.add(key);
      out.push(s);
    }
  return out;
}

/**
 * How a block moves. `along` slides it end to end, the way it is longer.
 * `across` and `down` keep it to one line, `straight` slides it any of four
 * ways, `around` lets one move bend around corners, `lift` carries it to any
 * spot where it fits, and `none` holds it still.
 */
export type BlockSlide = 'along' | 'across' | 'down' | 'straight' | 'around' | 'lift' | 'none';

/** A block on a board. */
export interface GridBlock {
  shape: BlockShape;
  /** The cell under the top left corner of the shape's box, or -1 while the block is off the board. */
  at: number;
  /** Defaults to the board's `slide`. */
  slide?: BlockSlide;
}

/** Moves block `block` so that its corner is at `to`. -1 takes it off the board. */
export type BlockMove = [block: number, to: number];

/**
 * An opening in the edge of a board. A block that slides up to it goes out
 * through it in the same move.
 */
export interface BlockGate {
  /** The cell just inside the opening. */
  cell: number;
  /** The way out, such as `[-1, 0]` through the top. */
  dir: Dir;
  /** How many cells wide, running right or down from `cell`. Defaults to 1. */
  width?: number;
  /** The only blocks that fit through. Every block by default. */
  only?: readonly number[];
}

export interface BlockOptions {
  /** How blocks move unless they say otherwise. Defaults to `straight`. */
  slide?: BlockSlide;
  /** Cells no block may cover. */
  walls?: readonly number[] | ((cell: number) => boolean);
  gates?: readonly BlockGate[];
  /** The most cells one slide covers. */
  most?: number;
  /** Lets lifted blocks leave the board, with a move to -1. */
  liftOff?: boolean;
  /** A further rule for where block `block` may rest. */
  allows?(block: number, cells: readonly number[]): boolean;
}

/** Rules for blocks on one grid. Blocks are numbered by their place in the list. */
export interface BlockLayout {
  readonly grid: GridShape;
  readonly gates: readonly BlockGate[];
  /** Whether lifted blocks may leave the board. */
  readonly liftOff: boolean;
  walled(cell: number): boolean;
  /** How a block moves. `along` comes back as `across`, `down`, or `straight`. */
  slideOf(block: GridBlock): Exclude<BlockSlide, 'along'>;
  /** The cells a shape covers from `at`, in the shape's order, or null off the board. */
  cells(shape: BlockShape, at: number): number[] | null;
  /** The block on each cell, or -1. */
  taken(blocks: readonly GridBlock[]): number[];
  /** Whether block `i` fits at `at`, ignoring where it is now. Give `shape` to try it turned. */
  fits(blocks: readonly GridBlock[], i: number, at: number, shape?: BlockShape): boolean;
  /** Every spot where block `i` fits. */
  spots(blocks: readonly GridBlock[], i: number, shape?: BlockShape): number[];
  /** How many cells block `i` can slide toward `dir`. */
  reach(blocks: readonly GridBlock[], i: number, dir: Dir): number;
  /** The gate block `i` can slide out through toward `dir` in one move, or null. */
  exit(blocks: readonly GridBlock[], i: number, dir: Dir): BlockGate | null;
  /**
   * The way out that a move to -1 takes: the gate and the spots passed on
   * the way there, ending just inside it. Null when no gate can be reached.
   */
  wayOut(blocks: readonly GridBlock[], i: number): { gate: BlockGate; path: number[] } | null;
  /** Every move open to block `i`, or to all blocks. */
  moves(blocks: readonly GridBlock[], i?: number): BlockMove[];
  /** Checks a move from a player. */
  legal(blocks: readonly GridBlock[], move: unknown): move is BlockMove;
  /** The blocks after a move. Check it with `legal` first. */
  apply<B extends GridBlock>(blocks: readonly B[], move: BlockMove): B[];
  /** The spots block `i` passes through on its way to `to`, both ends included, or null. */
  path(blocks: readonly GridBlock[], i: number, to: number): number[] | null;
  /**
   * The spot for block `i` that puts it over `cell` among `among`, nearest
   * to centering it there, or -1. `among` defaults to every spot it fits.
   */
  over(blocks: readonly GridBlock[], i: number, cell: number, among?: readonly number[]): number;
  /** Where block `i` rests once given `shape`, as near as it fits to where it is, or -1. */
  turned(blocks: readonly GridBlock[], i: number, shape: BlockShape): number;
}

/**
 * Joins a move to the one before when both slide the same block, so that
 * several nudges count as one move. Returns the moves to keep, which drop
 * the pair when the block ends where it began. `blocks` is the start.
 */
export function joinBlockMoves(
  layout: BlockLayout,
  blocks: readonly GridBlock[],
  moves: readonly BlockMove[],
  move: BlockMove,
): BlockMove[] {
  const n = moves.length;
  const last = moves[n - 1];
  if (!last || last[0] !== move[0]) return [...moves, move];
  let before: readonly GridBlock[] = blocks;
  for (let k = 0; k < n - 1; k++) before = layout.apply(before, moves[k]);
  if (before[move[0]].at === move[1]) return moves.slice(0, n - 1);
  return layout.legal(before, move) ? [...moves.slice(0, n - 1), move] : [...moves, move];
}

const ACROSS: readonly Dir[] = [ORTHO[1], ORTHO[3]];
const DOWN: readonly Dir[] = [ORTHO[0], ORTHO[2]];
const waysOf = (s: BlockSlide): readonly Dir[] =>
  s === 'across' ? ACROSS : s === 'down' ? DOWN : s === 'none' || s === 'lift' ? [] : ORTHO;

/** Rules for blocks that cover several cells of `g`. Create it once at the top of a file. */
export function blockLayout(g: GridShape, o: BlockOptions = {}): BlockLayout {
  const { rows, cols } = g;
  const usual = o.slide ?? 'straight';
  const most = o.most ?? Infinity;
  const gates = o.gates ?? [];
  const wall = g.fill((i) =>
    typeof o.walls === 'function' ? o.walls(i) : !!o.walls && o.walls.includes(i),
  );
  // For each gate, the lanes it opens: columns for a way up or down, rows otherwise.
  const lanes = gates.map((gate) => {
    const from = gate.dir[0] ? g.col(gate.cell) : g.row(gate.cell);
    return [from, from + (gate.width ?? 1) - 1];
  });

  const slideOf = (b: GridBlock): Exclude<BlockSlide, 'along'> => {
    const s = b.slide ?? usual;
    if (s !== 'along') return s;
    const [h, w] = blockSize(b.shape);
    return w > h ? 'across' : h > w ? 'down' : 'straight';
  };

  const cells = (shape: BlockShape, at: number): number[] | null => {
    if (!g.isCell(at)) return null;
    const r0 = g.row(at);
    const c0 = g.col(at);
    const out: number[] = [];
    for (const [r, c] of shape) {
      if (r0 + r >= rows || c0 + c >= cols) return null;
      out.push(at + r * cols + c);
    }
    return out;
  };

  const taken = (blocks: readonly GridBlock[]) => {
    const out = g.fill(-1);
    blocks.forEach((b, i) => {
      const on = b.at < 0 ? null : cells(b.shape, b.at);
      if (on) for (const c of on) out[c] = i;
    });
    return out;
  };

  /** Whether a shape stands clear at `at`, whatever `allows` says. */
  const clear = (on: number[], i: number, shape: BlockShape, at: number) => {
    const r0 = g.row(at);
    const c0 = g.col(at);
    for (const [r, c] of shape) {
      if (r0 + r >= rows || c0 + c >= cols) return false;
      const k = at + r * cols + c;
      if (wall[k] || (on[k] >= 0 && on[k] !== i)) return false;
    }
    return true;
  };
  const rests = (on: number[], i: number, shape: BlockShape, at: number) =>
    g.isCell(at) && clear(on, i, shape, at) && (!o.allows || o.allows(i, cells(shape, at)!));

  const spotsOn = (on: number[], i: number, shape: BlockShape) =>
    g.cells.filter((at) => rests(on, i, shape, at));

  const run = (on: number[], blocks: readonly GridBlock[], i: number, d: Dir) => {
    const b = blocks[i];
    if (b.at < 0) return 0;
    let n = 0;
    let at = b.at;
    while (n < most) {
      at = g.step(at, d);
      if (at < 0 || !clear(on, i, b.shape, at)) break;
      n++;
    }
    return n;
  };
  const canGo = (b: GridBlock, d: Dir) =>
    waysOf(slideOf(b)).some((w) => w[0] === d[0] && w[1] === d[1]);

  /** Cells between a block at `at` and the edge toward `d`. */
  const toEdge = (shape: BlockShape, at: number, d: Dir) => {
    const [h, w] = blockSize(shape);
    if (d[0] < 0) return g.row(at);
    if (d[0] > 0) return rows - h - g.row(at);
    return d[1] < 0 ? g.col(at) : cols - w - g.col(at);
  };
  /** The gate that block `i`, resting at `at` against the edge, fits through. */
  const gateAt = (i: number, shape: BlockShape, at: number, d: Dir): BlockGate | null => {
    for (let k = 0; k < gates.length; k++) {
      const gate = gates[k];
      if (gate.dir[0] !== d[0] || gate.dir[1] !== d[1]) continue;
      if (gate.only && !gate.only.includes(i)) continue;
      if (toEdge(shape, at, d) !== 0) continue;
      const lane = d[0] ? g.col(at) : g.row(at);
      const [lo, hi] = lanes[k];
      if (
        shape.every((p) => {
          const l = lane + (d[0] ? p[1] : p[0]);
          return l >= lo && l <= hi;
        })
      )
        return gate;
    }
    return null;
  };
  const gateFor = (on: number[], blocks: readonly GridBlock[], i: number, d: Dir) => {
    const b = blocks[i];
    if (b.at < 0 || !gates.length) return null;
    return gateAt(i, b.shape, g.step(b.at, d, run(on, blocks, i, d)), d);
  };
  const leaves = (i: number, shape: BlockShape, at: number) =>
    gates.length > 0 && ORTHO.some((d) => gateAt(i, shape, at, d));

  /** Spots reached around corners, each with the spot before it. */
  const wander = (on: number[], b: GridBlock, i: number) => {
    const from = new Map<number, number>([[b.at, -1]]);
    const far = [0];
    const queue = [b.at];
    for (let q = 0; q < queue.length; q++) {
      if (far[q] >= most || (q > 0 && leaves(i, b.shape, queue[q]))) continue;
      for (const d of ORTHO) {
        const j = g.step(queue[q], d);
        if (j < 0 || from.has(j) || !clear(on, i, b.shape, j)) continue;
        from.set(j, queue[q]);
        queue.push(j);
        far.push(far[q] + 1);
      }
    }
    return from;
  };

  const trail = (from: Map<number, number>, to: number) => {
    const out = [to];
    for (let at = from.get(to)!; at >= 0; at = from.get(at)!) out.push(at);
    return out.reverse();
  };

  const targets = (on: number[], blocks: readonly GridBlock[], i: number): number[] => {
    const b = blocks[i];
    const s = slideOf(b);
    if (s === 'none') return [];
    if (s === 'lift') {
      const out = spotsOn(on, i, b.shape).filter((at) => at !== b.at);
      if (o.liftOff && b.at >= 0) out.push(-1);
      return out;
    }
    if (b.at < 0) return [];
    const out: number[] = [];
    const ok = (at: number) => !o.allows || o.allows(i, cells(b.shape, at)!);
    let away = false;
    if (s === 'around') {
      for (const at of wander(on, b, i).keys()) {
        if (leaves(i, b.shape, at)) away = true;
        else if (at !== b.at && ok(at)) out.push(at);
      }
    } else
      for (const d of waysOf(s)) {
        const n = run(on, blocks, i, d);
        const gone = gates.length > 0 && !!gateAt(i, b.shape, g.step(b.at, d, n), d);
        for (let k = 1; k <= (gone ? n - 1 : n); k++) {
          const at = g.step(b.at, d, k);
          if (ok(at)) out.push(at);
        }
        if (gone) away = true;
      }
    if (away) out.push(-1);
    return out;
  };

  const middle = (shape: BlockShape, at: number): [number, number] => {
    let r = 0;
    let c = 0;
    for (const p of shape) {
      r += p[0];
      c += p[1];
    }
    return [g.row(at) + r / shape.length, g.col(at) + c / shape.length];
  };
  const nearest = (shape: BlockShape, list: readonly number[], [r, c]: [number, number]) => {
    let best = -1;
    let gap = Infinity;
    for (const at of list) {
      if (at < 0) continue;
      const m = middle(shape, at);
      const d = (m[0] - r) * (m[0] - r) + (m[1] - c) * (m[1] - c);
      if (d < gap) [best, gap] = [at, d];
    }
    return best;
  };

  const legal = (blocks: readonly GridBlock[], move: unknown): move is BlockMove => {
    if (!Array.isArray(move) || move.length !== 2) return false;
    const [i, to] = move;
    if (!Number.isInteger(i) || i < 0 || i >= blocks.length) return false;
    if (to !== -1 && !g.isCell(to)) return false;
    return targets(taken(blocks), blocks, i).includes(to);
  };

  return {
    grid: g,
    gates,
    liftOff: !!o.liftOff,
    walled: (c) => !!wall[c],
    slideOf,
    cells,
    taken,
    fits: (blocks, i, at, shape = blocks[i].shape) => rests(taken(blocks), i, shape, at),
    spots: (blocks, i, shape = blocks[i].shape) => spotsOn(taken(blocks), i, shape),
    reach: (blocks, i, d) => (canGo(blocks[i], d) ? run(taken(blocks), blocks, i, d) : 0),
    exit: (blocks, i, d) => (canGo(blocks[i], d) ? gateFor(taken(blocks), blocks, i, d) : null),
    wayOut(blocks, i) {
      const b = blocks[i];
      const s = slideOf(b);
      if (b.at < 0 || !gates.length || s === 'none' || s === 'lift') return null;
      const on = taken(blocks);
      for (const d of waysOf(s)) {
        const gate = gateFor(on, blocks, i, d);
        if (gate) return { gate, path: g.line(b.at, g.step(b.at, d, run(on, blocks, i, d)))! };
      }
      if (s !== 'around') return null;
      const from = wander(on, b, i);
      for (const at of from.keys())
        for (const d of ORTHO) {
          const gate = gateAt(i, b.shape, at, d);
          if (gate) return { gate, path: trail(from, at) };
        }
      return null;
    },
    moves(blocks, i) {
      const on = taken(blocks);
      const out: BlockMove[] = [];
      const add = (k: number) => {
        for (const to of targets(on, blocks, k)) out.push([k, to]);
      };
      if (i === undefined) for (let k = 0; k < blocks.length; k++) add(k);
      else add(i);
      return out;
    },
    legal,
    apply: (blocks, [i, to]) => blocks.map((b, k) => (k === i ? { ...b, at: to } : b)),
    path(blocks, i, to) {
      const b = blocks[i];
      const s = slideOf(b);
      const on = taken(blocks);
      if (b.at < 0 || to < 0 || !targets(on, blocks, i).includes(to)) return null;
      if (s === 'lift') return [b.at, to];
      if (s !== 'around') return g.line(b.at, to);
      return trail(wander(on, b, i), to);
    },
    over(blocks, i, cell, among) {
      const { shape } = blocks[i];
      const list = among ?? spotsOn(taken(blocks), i, shape);
      return nearest(
        shape,
        list.filter((at) => at >= 0 && cells(shape, at)?.includes(cell)),
        [g.row(cell), g.col(cell)],
      );
    },
    turned(blocks, i, shape) {
      const b = blocks[i];
      if (b.at < 0) return -1;
      const m = middle(b.shape, b.at);
      const near = spotsOn(taken(blocks), i, shape).filter((at) => {
        const n = middle(shape, at);
        return Math.abs(n[0] - m[0]) + Math.abs(n[1] - m[1]) <= 2;
      });
      return nearest(shape, near, m);
    },
  };
}
