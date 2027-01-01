// Rules and solver for Mill Without a River. A valley is written as rows of
// heights from the top, then its spring and clues in chess-style squares:
// `3333/2222/1111/1111 c4 |c3 -b2 d2< a1+d1`. The river runs down under `|c3`
// and across under `-b2`. `d2<` is a mill whose wheel is on its left, and
// `a1+d1` are two cottages on opposite banks.
import {
  flood,
  type GridShape,
  grid,
  ORTHO,
  type Solutions,
  sharedSteps,
  solutions,
} from 'zolvery';

export interface Bridge {
  at: number;
  /** True when the river runs down the board under it. */
  down: boolean;
}

export interface Mill {
  at: number;
  /** The side its wheel is on, as an index into `ORTHO`. */
  side: number;
}

export interface Valley {
  rows: number;
  cols: number;
  /** The height of every square of land, from 1 up. */
  heights: number[];
  spring: number;
  bridges: Bridge[];
  mills: Mill[];
  pairs: [number, number][];
}

/** `steps` are the squares drawn after the spring. The last may be in the sea. */
export interface Course extends Valley {
  steps: number[];
}

export const MOST_HEIGHT = 5;
export const MOST_PAIRS = 4;
export const MOST_CLUES = 12;

export interface Shape {
  /** The land alone. */
  g: GridShape;
  /** The land with one row of sea beneath it. */
  all: GridShape;
  near: number[][];
}

const shapes = new Map<number, Shape>();
export function shapeOf({ rows, cols }: { rows: number; cols: number }): Shape {
  const key = rows * 100 + cols;
  let s = shapes.get(key);
  if (!s) {
    const g = grid(rows, cols);
    s = { g, all: grid(rows + 1, cols), near: g.cells.map((i) => g.neighbors(i)) };
    shapes.set(key, s);
  }
  return s;
}

export const isSea = (v: Valley, i: number) => i >= v.rows * v.cols;
export const wheelOf = (v: Valley, m: Mill) => shapeOf(v).g.step(m.at, ORTHO[m.side]);

const SIDES = '^>v<';
const FORM = 'Write a valley like "3333/2222/1111/1111 c4 |c3 d2< a1+d1"';

export function read(text: string): Valley {
  const [land, first, ...rest] = text.trim().split(/\s+/);
  const lines = land.split('/');
  const rows = lines.length;
  const cols = lines[0].length;
  if (rows < 3 || cols < 3 || rows > 9 || cols > 9 || !lines.every((l) => l.length === cols))
    throw new Error('A valley is 3 to 9 squares each way, with rows of heights split by /');
  if (!/^[1-5/]+$/.test(land)) throw new Error(`Heights run from 1 to ${MOST_HEIGHT}`);
  const g = shapeOf({ rows, cols }).g;
  const cell = (name: string) => {
    const i = g.parse(name);
    if (i < 0) throw new Error(`${name} is off the map`);
    return i;
  };
  if (!first || !/^[a-i]\d$/.test(first)) throw new Error(FORM);
  const v: Valley = {
    rows,
    cols,
    heights: [...lines.join('')].map(Number),
    spring: cell(first),
    bridges: [],
    mills: [],
    pairs: [],
  };
  if (g.row(v.spring) !== 0) throw new Error('The spring is on the top row');
  const used = new Set([v.spring]);
  const take = (name: string) => {
    const i = cell(name);
    if (used.has(i)) throw new Error(`${name} is taken`);
    used.add(i);
    return i;
  };
  for (const word of rest) {
    let m = /^([|-])([a-i]\d)$/.exec(word);
    if (m) {
      v.bridges.push({ at: take(m[2]), down: m[1] === '|' });
      continue;
    }
    m = /^([a-i]\d)([\^>v<])$/.exec(word);
    if (m) {
      v.mills.push({ at: take(m[1]), side: SIDES.indexOf(m[2]) });
      continue;
    }
    m = /^([a-i]\d)\+([a-i]\d)$/.exec(word);
    if (!m) throw new Error(FORM);
    v.pairs.push([take(m[1]), take(m[2])]);
  }
  if (v.pairs.length > MOST_PAIRS) throw new Error(`A valley has at most ${MOST_PAIRS} pairs`);
  if (rest.length > MOST_CLUES) throw new Error(`A valley has at most ${MOST_CLUES} clues`);
  const built = buildings(v);
  for (const mill of v.mills) {
    const w = wheelOf(v, mill);
    if (w < 0 || built.has(w)) throw new Error(`The wheel at ${g.name(mill.at)} needs open ground`);
  }
  return v;
}

export function write(v: Valley): string {
  const { g } = shapeOf(v);
  const lines: string[] = [];
  for (let r = 0; r < v.rows; r++)
    lines.push(v.heights.slice(r * v.cols, (r + 1) * v.cols).join(''));
  return [
    lines.join('/'),
    g.name(v.spring),
    ...v.bridges.map((b) => `${b.down ? '|' : '-'}${g.name(b.at)}`),
    ...v.mills.map((m) => `${g.name(m.at)}${SIDES[m.side]}`),
    ...v.pairs.map(([a, b]) => `${g.name(a)}+${g.name(b)}`),
  ].join(' ');
}

/** The same valley seen in a mirror. */
export function mirror(v: Valley): Valley {
  const { g } = shapeOf(v);
  const to = (i: number) => g.at(g.row(i), v.cols - 1 - g.col(i));
  return {
    rows: v.rows,
    cols: v.cols,
    heights: g.fill(to).map((i) => v.heights[i]),
    spring: to(v.spring),
    bridges: v.bridges.map((b) => ({ at: to(b.at), down: b.down })),
    mills: v.mills.map((m) => ({ at: to(m.at), side: (4 - m.side) % 4 })),
    pairs: v.pairs.map(([a, b]) => [to(a), to(b)]),
  };
}

export function buildings(v: Valley): Set<number> {
  const out = new Set<number>();
  for (const m of v.mills) out.add(m.at);
  for (const [a, b] of v.pairs) {
    out.add(a);
    out.add(b);
  }
  return out;
}

export const pathOf = (c: Course) => [c.spring, ...c.steps];
export const headOf = (c: Course) => (c.steps.length ? c.steps[c.steps.length - 1] : c.spring);
export const landed = (c: Course) => isSea(c, headOf(c));

/** Whether a step runs along the way under a bridge. */
const along = (v: Valley, b: Bridge, from: number, to: number) =>
  (Math.abs(to - from) === v.cols) === b.down;

/** Why the river can't flow on to `i`, or ''. */
export function problem(c: Course, i: unknown): string {
  const { all } = shapeOf(c);
  if (!all.isCell(i)) return 'There is no such square';
  const head = headOf(c);
  if (isSea(c, head)) return 'The river has reached the sea';
  if (Math.abs(all.row(i) - all.row(head)) + Math.abs(all.col(i) - all.col(head)) !== 1)
    return 'Draw on from the end of the river';
  if (i === c.spring || c.steps.includes(i)) return 'The river has been there already';
  if (c.mills.some((m) => m.at === i)) return 'The mill is in the way';
  if (c.pairs.some((p) => p[0] === i || p[1] === i)) return 'A cottage is in the way';
  if (!isSea(c, i) && c.heights[i] > c.heights[head]) return 'The river never flows uphill';
  for (const b of c.bridges) {
    if (b.at === i && !along(c, b, head, i)) return 'The river runs under a bridge, not along it';
    if (b.at === head && !along(c, b, head, i)) return 'The river runs straight under a bridge';
  }
  return '';
}

/** The squares the river can flow on to. */
export function options(c: Course): number[] {
  const head = headOf(c);
  if (isSea(c, head)) return [];
  return shapeOf(c)
    .all.neighbors(head)
    .filter((i) => !problem(c, i));
}

/** Whether the drawn river keeps two cottages apart. */
export function divided(c: Course, [a, b]: readonly [number, number]): boolean {
  const { g, near } = shapeOf(c);
  const wet = new Set(pathOf(c));
  return !flood({ size: g.size, neighbors: (i) => near[i] }, a, (i) => !wet.has(i)).includes(b);
}

export const crossed = (c: Course, b: Bridge) => c.steps.includes(b.at);
export const turned = (c: Course, m: Mill) => {
  const w = wheelOf(c, m);
  return w === c.spring || c.steps.includes(w);
};

/** How many clues the drawn river fits. */
export function fitted(c: Course): number {
  let n = 0;
  for (const b of c.bridges) if (crossed(c, b)) n++;
  for (const m of c.mills) if (turned(c, m)) n++;
  for (const p of c.pairs) if (divided(c, p)) n++;
  return n;
}

export const clueCount = (v: Valley) => v.bridges.length + v.mills.length + v.pairs.length;

export const finished = (c: Course) => landed(c) && fitted(c) === clueCount(c);

/** Keeps the right steps and draws on past the next bridge or mill, or a few squares more. */
export function help(c: Course & { solution: number[] }): number[] {
  const marks = new Set([...c.bridges.map((b) => b.at), ...c.mills.map((m) => wheelOf(c, m))]);
  const k = sharedSteps(c.steps, c.solution);
  let end = k;
  while (end < c.solution.length) {
    end++;
    if (end - k >= 4 || (end - k >= 2 && marks.has(c.solution[end - 2]))) break;
  }
  // One square left to the sea is no puzzle.
  if (c.solution.length - end <= 1) end = c.solution.length;
  return c.solution.slice(0, end);
}

/**
 * Looks for rivers that fit every clue, stopping after `limit` of them.
 * `from` starts the search after some steps already drawn. `loose` keeps the
 * cottages as walls but ignores their marks. `order` tries lower squares first.
 */
export function search(
  v: Valley,
  limit = 2,
  most = 3000,
  {
    from = [],
    loose = false,
    order,
  }: { from?: readonly number[]; loose?: boolean; order?: readonly number[] } = {},
): Solutions<number[]> {
  const { g, near } = shapeOf(v);
  const { cols, heights } = v;
  const n = g.size;
  const built = new Uint8Array(n);
  for (const i of buildings(v)) built[i] = 1;
  // 1 down, 2 across.
  const axis = new Uint8Array(n);
  const need = new Uint8Array(n);
  let left = 0;
  const want = (i: number) => {
    if (!need[i]) left++;
    need[i] = 1;
  };
  for (const b of v.bridges) {
    axis[b.at] = b.down ? 1 : 2;
    want(b.at);
  }
  for (const m of v.mills) want(wheelOf(v, m));
  const wet = new Uint8Array(n + cols);
  const path: number[] = [v.spring];
  const fits = (i: number, d: number) =>
    !axis[i] || axis[i] === (d === cols || d === -cols ? 1 : 2);
  const open = (a: number, b: number) =>
    !wet[b] && !built[b] && heights[b] <= heights[a] && fits(a, b - a) && fits(b, b - a);
  const put = (i: number) => {
    wet[i] = 1;
    if (i < n && need[i]) left--;
    path.push(i);
  };
  wet[v.spring] = 1;
  if (need[v.spring]) left--;
  for (const i of from) put(i);

  const seen = new Int32Array(n);
  const queue = new Int32Array(n);
  const dry = new Int32Array(n);
  const walk = new Int32Array(n);
  let stamp = 0;
  let walked = 0;
  /** Whether dry land joins `a` and `b`. With `shut`, only land out of the river's reach counts. */
  const joined = (a: number, b: number, shut: boolean) => {
    walked++;
    let tail = 0;
    let open = false;
    let met = false;
    walk[tail++] = a;
    dry[a] = walked;
    for (let k = 0; k < tail; k++) {
      const list = near[walk[k]];
      for (let q = 0; q < list.length; q++) {
        const j = list[q];
        if (wet[j] || dry[j] === walked) continue;
        if (j === b) {
          if (!shut || open) return true;
          met = true;
        } else if (shut && seen[j] === stamp) {
          if (met) return true;
          open = true;
        }
        dry[j] = walked;
        walk[tail++] = j;
      }
    }
    return false;
  };
  const shore = n - cols;
  const pairs = loose ? [] : v.pairs;

  /** Whether what is still needed can be reached from `head`. */
  const hopeful = (head: number) => {
    stamp++;
    let tail = 0;
    let found = 0;
    let sea = false;
    queue[tail++] = head;
    seen[head] = stamp;
    for (let k = 0; k < tail; k++) {
      const i = queue[k];
      if (i >= shore && axis[i] !== 2) sea = true;
      const list = near[i];
      for (let q = 0; q < list.length; q++) {
        const j = list[q];
        if (seen[j] === stamp || !open(i, j)) continue;
        seen[j] = stamp;
        if (need[j]) found++;
        queue[tail++] = j;
      }
    }
    if (!sea || found < left) return false;
    // Two cottages shut in together can never be parted.
    for (let k = 0; k < pairs.length; k++) {
      const [a, b] = pairs[k];
      if (!joined(a, b, true) && joined(a, b, false)) return false;
    }
    return true;
  };

  const NONE: number[] = [];
  return solutions<number[], number>(
    {
      choices() {
        const head = path[path.length - 1];
        if (head >= n) {
          for (const [a, b] of pairs) if (joined(a, b, false)) return NONE;
          return null;
        }
        if (!hopeful(head)) return NONE;
        const list = near[head];
        const next: number[] = [];
        for (let k = 0; k < list.length; k++) {
          const j = list[k];
          if (open(head, j)) next.push(j);
        }
        if (!left && head >= shore && axis[head] !== 2) next.push(head + cols);
        if (order && next.length > 1) next.sort((a, b) => order[a] - order[b]);
        return next;
      },
      play: put,
      undo(i) {
        wet[i] = 0;
        if (i < n && need[i]) left++;
        path.pop();
      },
      answer: () => path.slice(1),
    },
    limit,
    most,
  );
}
