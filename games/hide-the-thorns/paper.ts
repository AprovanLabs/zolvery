// A sheet of paper with flowers, thorns, and cut windows, folded along its creases.

export const BLANK = 0;
export const FLOWER = 1;
export const THORN = 2;
export const WINDOW = 3;
const MARKS = '.fto';

/** The way a flap travels: right, down, left, up. */
export const WAYS = ['right', 'down', 'left', 'up'] as const;
const LETTERS = 'rdlu';

const LEAST = 2;
const LARGEST = 6;
const MOST_FOLDS = 5;

export interface Paper {
  cols: number;
  rows: number;
  /** What each square of the flat sheet holds, row by row. */
  marks: number[];
  /** How many folds the player gets. */
  folds: number;
}

/** One fold, such as `r2`: the two leftmost columns turned over to the right. */
export type Fold = string;

export interface Turn {
  /** Index into `WAYS`. */
  way: number;
  /** Rows or columns in the flap. */
  size: number;
}

/** A folded sheet. Each stack lists squares of the flat sheet, bottom first. */
export interface Folded {
  cols: number;
  rows: number;
  stacks: number[][];
}

export function readPaper(text: string): Paper {
  const m = /^([1-9]) ([.fto/]+)$/.exec(text);
  const lines = m ? m[2].split('/') : [];
  const cols = lines[0]?.length ?? 0;
  const rows = lines.length;
  const fits = (n: number) => n >= LEAST && n <= LARGEST;
  if (
    !m ||
    +m[1] > MOST_FOLDS ||
    !fits(cols) ||
    !fits(rows) ||
    lines.some((l) => l.length !== cols)
  )
    throw new Error('Write a sheet as folds and rows, such as "2 t.f/o../..."');
  const marks = [...lines.join('')].map((c) => MARKS.indexOf(c));
  if (!marks.includes(FLOWER) || !marks.includes(THORN))
    throw new Error('A sheet needs a flower and a thorn');
  return { cols, rows, marks, folds: +m[1] };
}

export function writePaper(p: Paper): string {
  const lines: string[] = [];
  for (let r = 0; r < p.rows; r++)
    lines.push(
      p.marks
        .slice(r * p.cols, (r + 1) * p.cols)
        .map((m) => MARKS[m])
        .join(''),
    );
  return `${p.folds} ${lines.join('/')}`;
}

export const flat = (p: Paper): Folded => ({
  cols: p.cols,
  rows: p.rows,
  stacks: p.marks.map((_, i) => [i]),
});

export function readFold(f: unknown): Turn | null {
  if (typeof f !== 'string' || f.length !== 2) return null;
  const way = LETTERS.indexOf(f[0]);
  const size = '123456'.indexOf(f[1]) + 1;
  return way < 0 || !size ? null : { way, size };
}

export const writeFold = ({ way, size }: Turn): Fold => `${LETTERS[way]}${size}`;

/** Length of the sheet along the way a flap travels. */
export const along = (s: { cols: number; rows: number }, way: number) =>
  way % 2 ? s.rows : s.cols;

export const canFold = (s: { cols: number; rows: number }, t: Turn | null): t is Turn =>
  !!t && t.size >= 1 && t.size < along(s, t.way);

/** Where the crease lies, counted from the left or top. */
export const creaseOf = (s: { cols: number; rows: number }, t: Turn) =>
  t.way < 2 ? t.size : along(s, t.way) - t.size;

/** The fold along `crease` that carries its flap `way`. */
export const turnAt = (s: { cols: number; rows: number }, way: number, crease: number): Turn => ({
  way,
  size: way < 2 ? crease : along(s, way) - crease,
});

/** Whether the square at `i` is on the flap. */
export function onFlap(s: { cols: number; rows: number }, t: Turn, i: number): boolean {
  const at = t.way % 2 ? Math.floor(i / s.cols) : i % s.cols;
  const c = creaseOf(s, t);
  return t.way < 2 ? at < c : at >= c;
}

export function folds(s: { cols: number; rows: number }): Turn[] {
  const out: Turn[] = [];
  for (let way = 0; way < 4; way++)
    for (let size = 1; size < along(s, way); size++) out.push({ way, size });
  return out;
}

/** The shape after a fold, and where each square goes. */
export function landing(s: { cols: number; rows: number }, t: Turn) {
  const len = along(s, t.way);
  const next = Math.max(t.size, len - t.size);
  const cols = t.way % 2 ? s.cols : next;
  const rows = t.way % 2 ? next : s.rows;
  const to = (i: number) => {
    const x = i % s.cols;
    const y = Math.floor(i / s.cols);
    let at = t.way % 2 ? y : x;
    if (t.way >= 2) at = len - 1 - at;
    at = at < t.size ? t.size - 1 - at : at - t.size;
    if (t.way >= 2) at = next - 1 - at;
    return t.way % 2 ? at * cols + x : y * cols + at;
  };
  return { cols, rows, to };
}

export function fold(s: Folded, t: Turn): Folded {
  const { cols, rows, to } = landing(s, t);
  const stacks: number[][] = Array.from({ length: cols * rows }, () => []);
  const flap: number[] = [];
  s.stacks.forEach((st, i) => {
    if (onFlap(s, t, i)) flap.push(i);
    else stacks[to(i)] = st;
  });
  for (const i of flap) {
    const j = to(i);
    stacks[j] = stacks[j].concat(s.stacks[i].slice().reverse());
  }
  return { cols, rows, stacks };
}

export interface Seen {
  /** The square of the flat sheet on view, or -1 when only windows are stacked here. */
  cell: number;
  mark: number;
  /** Seen through a window. */
  through: boolean;
  /** Flowers hidden underneath. */
  buried: number;
  layers: number;
}

export function seen(p: Paper, stack: readonly number[]): Seen {
  let cell = -1;
  let buried = 0;
  let through = false;
  for (let k = stack.length - 1; k >= 0; k--) {
    const m = p.marks[stack[k]];
    if (m === WINDOW) {
      if (cell < 0) through = true;
    } else if (cell < 0) cell = stack[k];
    else if (m === FLOWER) buried++;
  }
  return {
    cell,
    mark: cell < 0 ? WINDOW : p.marks[cell],
    through: through && cell >= 0,
    buried,
    layers: stack.length,
  };
}

export interface Tally {
  flowers: number;
  showing: number;
  thorns: number;
  hidden: number;
}

export function tally(p: Paper, s: Folded): Tally {
  const t = { flowers: 0, showing: 0, thorns: 0, hidden: 0 };
  for (const m of p.marks) {
    if (m === FLOWER) t.flowers++;
    if (m === THORN) t.thorns++;
  }
  t.hidden = t.thorns;
  for (const st of s.stacks) {
    const { mark } = seen(p, st);
    if (mark === FLOWER) t.showing++;
    if (mark === THORN) t.hidden--;
  }
  return t;
}

export function solved(p: Paper, s: Folded): boolean {
  const t = tally(p, s);
  return t.showing === t.flowers && t.hidden === t.thorns;
}

export function follow(p: Paper, steps: readonly Fold[]): Folded[] {
  const all = [flat(p)];
  for (const f of steps) {
    const t = readFold(f);
    const s = all[all.length - 1];
    if (!canFold(s, t)) break;
    all.push(fold(s, t));
  }
  return all;
}

/** The same text for sheets that look the same from above and below. */
export function likeness(p: Paper, s: Folded): string {
  let out = `${s.cols}:`;
  for (const st of s.stacks) {
    let top = -1;
    let low = -1;
    for (const c of st) {
      if (p.marks[c] === WINDOW) continue;
      if (low < 0) low = c;
      top = c;
    }
    out += `${String.fromCharCode(65 + top, 65 + low)}`;
  }
  return out;
}

/** Words for a fold, such as "Fold the left 2 columns over". */
export function foldName(t: Turn): string {
  const side = ['left', 'top', 'right', 'bottom'][t.way];
  const unit = t.way % 2 ? 'row' : 'column';
  return t.size === 1
    ? `Fold the ${side} ${unit} over`
    : `Fold the ${side} ${t.size} ${unit}s over`;
}

// Solving. Only the top and bottom of each stack can ever show again.

interface Skin {
  cols: number;
  rows: number;
  top: number[];
  low: number[];
}

function skinOf(p: Paper, s: Folded): Skin {
  const top: number[] = [];
  const low: number[] = [];
  for (const st of s.stacks) {
    let a = -1;
    let b = -1;
    for (const c of st) {
      if (p.marks[c] === WINDOW) continue;
      if (b < 0) b = c;
      a = c;
    }
    top.push(a);
    low.push(b);
  }
  return { cols: s.cols, rows: s.rows, top, low };
}

export interface Search {
  /** Answers found, shortest first. */
  found: Fold[][];
  /** True when the search stopped at its limit of positions. */
  cut: boolean;
}

/**
 * Looks for answers of at most `depth` folds from `start`, shortest first.
 * Stops after `most` answers or `limit` positions.
 */
export function search(
  p: Paper,
  { start = flat(p), depth = p.folds, most = 1, limit = 100000 } = {},
): Search {
  let flowers = 0;
  for (const m of p.marks) if (m === FLOWER) flowers++;
  const judge = (k: Skin) => {
    let f = 0;
    let th = 0;
    for (const c of k.top) {
      if (c < 0) continue;
      if (p.marks[c] === FLOWER) f++;
      else if (p.marks[c] === THORN) th++;
    }
    return f < flowers ? -1 : th ? 0 : 1;
  };
  const found: Fold[][] = [];
  let tried = 0;
  let cut = false;
  const path: Fold[] = [];
  const walk = (k: Skin, left: number) => {
    for (const t of folds(k)) {
      if (found.length >= most || cut) return;
      if (++tried > limit) {
        cut = true;
        return;
      }
      const { cols, rows, to } = landing(k, t);
      const n: Skin = {
        cols,
        rows,
        top: new Array<number>(cols * rows).fill(-1),
        low: new Array<number>(cols * rows).fill(-1),
      };
      for (let i = 0; i < k.top.length; i++) {
        if (onFlap(k, t, i)) continue;
        const j = to(i);
        n.top[j] = k.top[i];
        n.low[j] = k.low[i];
      }
      for (let i = 0; i < k.top.length; i++) {
        if (k.top[i] < 0 || !onFlap(k, t, i)) continue;
        const j = to(i);
        n.top[j] = k.low[i];
        if (n.low[j] < 0) n.low[j] = k.top[i];
      }
      const v = judge(n);
      if (v < 0) continue;
      path.push(writeFold(t));
      if (v > 0) {
        if (left === 1) found.push(path.slice());
      } else if (left > 1) walk(n, left - 1);
      path.pop();
    }
  };
  const first = skinOf(p, start);
  if (judge(first) !== 0) return { found, cut };
  for (let d = 1; d <= depth && !found.length && !cut; d++) walk(first, d);
  return { found, cut };
}
