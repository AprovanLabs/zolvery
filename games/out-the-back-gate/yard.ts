// Rules of Out the Back Gate. A yard is six rows of five split by `/`: `.` is
// open ground, `A` marks the cart, and each other letter marks one crate.
// The gate stands at the top of the cart's column.
import {
  type BlockLayout,
  type BlockMove,
  blockLayout,
  blockShape,
  explorePuzzle,
  type GridBlock,
  grid,
  joinBlockMoves,
  type PuzzleSpace,
  rejoin,
  replaySteps,
  solvePuzzle,
  storedAnswers,
} from 'zolvery';

export const ROWS = 6;
export const COLS = 5;
export const g = grid(ROWS, COLS);

export interface Yard {
  /** The yard as written. */
  board: string;
  /** The fewest moves out. */
  par: number;
}

/** One block: its length, whether it lies across, and where it starts. */
export interface Bar {
  at: number;
  len: number;
  across: boolean;
}

export const LETTERS = 'Abcdefghijklmnop';
const SPOTS = 'abcdefghijklmnopqrstuvwxyz0123';
/** Enough moves for any amount of shuffling. */
export const MOST = 150;

/** A move as one number. */
export const pack = ([i, to]: BlockMove) => i * 32 + to + 1;
export const unpack = (m: number): BlockMove => [Math.floor(m / 32), (m % 32) - 1];

const BAD = 'A yard is six rows of five split by /, with A for the cart and letters for crates';

export function readBars(text: string): Bar[] {
  const lines = text.split('/');
  if (lines.length !== ROWS || lines.some((l) => !/^[.Ab-p]{5}$/.test(l))) throw new Error(BAD);
  const flat = lines.join('');
  const bars: Bar[] = [];
  for (const ch of LETTERS) {
    const cells = g.cells.filter((c) => flat[c] === ch);
    if (!cells.length) {
      if (ch === 'A') throw new Error('A yard needs a cart, marked A');
      if ([...flat].some((x) => x > ch && x !== 'A'))
        throw new Error('Letter crates in order from b');
      break;
    }
    const len = cells.length;
    const across = cells[1] === cells[0] + 1 && g.row(cells[1]) === g.row(cells[0]);
    const step = across ? 1 : COLS;
    if (len < 2 || len > 3 || cells.some((c, k) => c !== cells[0] + k * step))
      throw new Error('Each block is a straight bar of two or three');
    bars.push({ at: cells[0], len, across });
  }
  if (bars[0].across || bars[0].len !== 2) throw new Error('The cart is two cells tall');
  if (bars[0].at < COLS) throw new Error('The cart starts away from the gate');
  if (bars.some((b, i) => i && !b.across && g.col(b.at) === g.col(bars[0].at)))
    throw new Error('No upright crate may share the column of the cart');
  return bars;
}

export function writeBars(bars: readonly Bar[]): string {
  const out = g.fill('.');
  bars.forEach((b, i) => {
    for (let k = 0; k < b.len; k++) out[b.at + k * (b.across ? 1 : COLS)] = LETTERS[i];
  });
  const lines: string[] = [];
  for (let r = 0; r < ROWS; r++) lines.push(out.slice(r * COLS, r * COLS + COLS).join(''));
  return lines.join('/');
}

const SHAPES = [blockShape(2, 1), blockShape(3, 1), blockShape(1, 2), blockShape(1, 3)];
const layouts = [0, 1, 2, 3, 4].map((c) =>
  blockLayout(g, { slide: 'along', gates: [{ cell: c, dir: [-1, 0], only: [0] }] }),
);
export const layoutOf = (bars: readonly Bar[]): BlockLayout => layouts[g.col(bars[0].at)];
export const blocksOf = (bars: readonly Bar[]): GridBlock[] =>
  bars.map((b) => ({ shape: SHAPES[(b.across ? 2 : 0) + b.len - 2], at: b.at }));

/** Where each block is. The cart's spot is -1 once it is out. */
export type Spots = readonly number[];

/** The same rules in a compact form, for searching many positions. */
export function track(bars: readonly Bar[]) {
  const n = bars.length;
  const stride = bars.map((b) => (b.across ? 1 : COLS));
  const len = bars.map((b) => b.len);
  // How far each block's lane runs, as the first and last spot it can take.
  const lo = bars.map((b) => (b.across ? g.row(b.at) * COLS : g.col(b.at)));
  const hi = bars.map((b, i) => lo[i] + ((b.across ? COLS : ROWS) - b.len) * stride[i]);
  const lane = g.col(bars[0].at);
  const taken = new Uint8Array(ROWS * COLS);
  const fill = (at: Spots) => {
    taken.fill(0);
    for (let i = 0; i < n; i++) {
      if (at[i] < 0) continue;
      for (let k = 0, c = at[i]; k < len[i]; k++, c += stride[i]) taken[c] = i + 1;
    }
  };
  /** Every move open from `at`, packed. */
  const moves = (at: Spots): number[] => {
    const out: number[] = [];
    if (at[0] < 0) return out;
    fill(at);
    for (let i = 0; i < n; i++) {
      const s = stride[i];
      const base = i * 32 + 1;
      for (let c = at[i] - s; c >= lo[i] && !taken[c]; c -= s)
        out.push(i === 0 && c < COLS ? 0 : base + c);
      const tail = (len[i] - 1) * s;
      for (let c = at[i] + s; c <= hi[i] && !taken[c + tail]; c += s) out.push(base + c);
    }
    return out;
  };
  const apply = (at: Spots, m: number): number[] => {
    const next = at.slice();
    next[Math.floor(m / 32)] = (m % 32) - 1;
    return next;
  };
  const key = (at: Spots) => {
    let k = '';
    for (let i = 0; i < n; i++) k += String.fromCharCode(at[i] + 66);
    return k;
  };
  const space: PuzzleSpace<Spots, number> = {
    moves,
    apply,
    key,
    solved: (at) => at[0] < 0,
  };
  /** Crates standing between the cart and the gate. */
  const blocking = (at: Spots) => {
    if (at[0] < 0) return 0;
    fill(at);
    let k = 0;
    for (let c = lane; c < at[0]; c += COLS) if (taken[c]) k++;
    return k;
  };
  /** How close a position looks to being solved. Higher is closer. */
  const promise = (at: Spots) => (at[0] < 0 ? 100 : -blocking(at) * 4 - g.row(at[0]));
  return { moves, apply, key, space, blocking, promise };
}

export interface Room {
  bars: Bar[];
  layout: BlockLayout;
  start: GridBlock[];
  track: ReturnType<typeof track>;
}
const rooms = new Map<string, Room>();
export function room(board: string): Room {
  let r = rooms.get(board);
  if (!r) {
    const bars = readBars(board);
    r = { bars, layout: layoutOf(bars), start: blocksOf(bars), track: track(bars) };
    if (rooms.size > 8) rooms.clear();
    rooms.set(board, r);
  }
  return r;
}

export const writeWay = (way: readonly number[]) =>
  way.map((m) => LETTERS[Math.floor(m / 32)] + (m % 32 ? SPOTS[(m % 32) - 1] : '!')).join('');

export function readWay(text: string): number[] {
  if (!/^([Ab-p][a-z0-3!])+$/.test(text)) throw new Error('An answer pairs a block with a spot');
  const out: number[] = [];
  for (let k = 0; k < text.length; k += 2)
    out.push(pack([LETTERS.indexOf(text[k]), SPOTS.indexOf(text[k + 1])]));
  return out;
}

type Played = Yard & { steps: number[] };

export const replay = replaySteps<Yard, number, GridBlock[]>(
  (y) => y.board,
  (y) => room(y.board).start,
  (at, m, y) => {
    if (!Number.isInteger(m) || m < 0 || at[0].at < 0) return null;
    const { layout } = room(y.board);
    const move = unpack(m);
    return layout.legal(at, move) ? layout.apply(at, move) : null;
  },
);

export const now = (y: Yard, steps: readonly number[]) => {
  const all = replay(y, steps);
  return all[all.length - 1];
};
const spotsOf = (b: readonly GridBlock[]) => b.map((x) => x.at);

export const done = (s: Played) => now(s, s.steps)[0].at < 0;

export function problem(s: Played, m: number): string {
  if (!Number.isInteger(m) || m < 0) return 'Choose a block to slide';
  if (s.steps.length >= MOST) return 'That is a lot of moves. Undo a few or start over';
  const at = now(s, s.steps);
  if (at[0].at < 0) return 'The cart is already out';
  return room(s.board).layout.legal(at, unpack(m)) ? '' : "That block can't slide there";
}

/** The steps after one more move, joining it to the last when both slide one block. */
export function slide(y: Yard, steps: readonly number[], move: BlockMove): number[] {
  const r = room(y.board);
  return joinBlockMoves(r.layout, r.start, steps.map(unpack), move).map(pack);
}

export const moves = (n: number) => `${n} move${n === 1 ? '' : 's'}`;

const search = (board: string, at: Spots, nodes: number) =>
  solvePuzzle(at, room(board).track.space, { nodes }).moves;

export function answers(bank: string) {
  const stored = storedAnswers<Yard, number>(bank, {
    read: (text) => ({ board: writeBars(readBars(text)), par: 0 }),
    write: (y) => y.board,
    answer: readWay,
    solves: (y, steps) => {
      const all = replay(y, steps);
      return all.length === steps.length + 1 && all[all.length - 1][0].at < 0;
    },
    search: (y) => search(y.board, spotsOf(room(y.board).start), 600),
  });
  return {
    read(text: string): Yard {
      const y = stored.read(text);
      y.par = stored.solve(y)!.length;
      return y;
    },
    solve: stored.solve,
  };
}

/**
 * Plays the next move of the best way on from here, looking nearby for the
 * way out or for the stored answer. Goes back to the stored answer when
 * neither is near or going on would take longer.
 */
export function help(s: Played & { solution: number[] }): number[] {
  const { track: t } = room(s.board);
  const best = replay(s, s.solution).map(spotsOf);
  const left = new Map(best.map((at, k) => [t.key(at), s.solution.length - k]));
  const back = rejoin(
    s,
    (steps) => replay(s, steps),
    (at) => t.key(spotsOf(at)),
  );
  const here = spotsOf(now(s, s.steps));
  if (here[0] >= 0 && !left.has(t.key(here))) {
    const e = explorePuzzle<Spots, number>(here, t.space, { nodes: 300 });
    let pick = -1;
    let cost = Infinity;
    e.states.forEach((at, k) => {
      const rest = at[0] < 0 ? 0 : left.get(t.key(at));
      if (rest !== undefined && e.depth[k] + rest < cost) [pick, cost] = [k, e.depth[k] + rest];
    });
    const spare = (left.get(t.key(spotsOf(now(s, back)))) ?? 0) + back.length;
    if (pick > 0 && s.steps.length + cost <= Math.min(spare, MOST))
      return slide(s, s.steps, unpack(e.path(pick)[0]));
  }
  return back.length > MOST ? s.solution.slice(0, 1) : back;
}
