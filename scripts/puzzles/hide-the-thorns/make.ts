// Makes sheets for Hide the Thorns. `generate(seed, level)` is the one way in.
import type { Random, Strength } from 'zolvery';
import {
  BLANK,
  FLOWER,
  type Fold,
  type Folded,
  folds,
  follow,
  landing,
  onFlap,
  type Paper,
  seen,
  THORN,
  type Turn,
  WINDOW,
  writeFold,
  writePaper,
} from '../../../games/hide-the-thorns/paper';

interface Level {
  sizes: [cols: number, rows: number][];
  folds: number;
  windows: [number, number];
  flowers: [number, number];
  thorns: [number, number];
  /** Most answers allowed. */
  answers: number;
  /** Fewest flowers seen through a window at the end. */
  through: number;
  /** Fewest tempting first folds that lead nowhere. */
  traps: number;
  /** Whether always taking the fold that hides the most thorns may solve it. */
  greedy: boolean;
  /** Most columns or rows a flap may hang past the far edge in the answer. */
  hang: number;
}

export const LEVELS: Record<Strength, Level> = {
  easy: {
    sizes: [
      [4, 4],
      [4, 5],
    ],
    folds: 2,
    windows: [2, 3],
    flowers: [3, 4],
    thorns: [3, 4],
    answers: 3,
    through: 1,
    traps: 0,
    greedy: true,
    hang: 0,
  },
  medium: {
    sizes: [
      [4, 5],
      [5, 5],
    ],
    folds: 3,
    windows: [3, 5],
    flowers: [4, 5],
    thorns: [4, 6],
    answers: 3,
    through: 1,
    traps: 2,
    greedy: false,
    hang: 1,
  },
  hard: {
    sizes: [
      [5, 5],
      [5, 6],
    ],
    folds: 4,
    windows: [4, 6],
    flowers: [5, 6],
    thorns: [5, 7],
    answers: 2,
    through: 2,
    traps: 3,
    greedy: false,
    hang: 2,
  },
};

/** Every way to fold a sheet, shallowest first, packed so a deep tree stays small. */
interface Tree {
  size: number;
  /** Index of the first position at each depth, and `size` after the last. */
  first: number[];
  /** Bit per square of the flat sheet that shows. */
  shows: Int32Array;
  parent: Int32Array;
  /** Index of each position's first child. The next position's first child ends them. */
  kids: Int32Array;
  /** The fold that led here, as way * 8 + size. */
  turn: Uint8Array;
  cols: Uint8Array;
  rows: Uint8Array;
}

const turnOf = (tree: Tree, i: number): Turn => ({
  way: tree.turn[i] >> 3,
  size: tree.turn[i] & 7,
});
const shapeOf = (tree: Tree, i: number) => ({ cols: tree.cols[i], rows: tree.rows[i] });
const depthOf = (tree: Tree, i: number) => {
  let d = 0;
  while (i >= tree.first[d + 1]) d++;
  return d;
};
function kidsOf(tree: Tree, i: number): number[] {
  const out: number[] = [];
  if (i < tree.first[tree.first.length - 2])
    for (let j = tree.kids[i]; j < tree.kids[i + 1]; j++) out.push(j);
  return out;
}

const bits = (m: number) => {
  let n = 0;
  for (let v = m; v; v &= v - 1) n++;
  return n;
};
const mask = (cells: readonly number[]) => cells.reduce((m, c) => m | (1 << c), 0);

/** How each fold rearranges a sheet of one shape. */
const plans = new Map<
  number,
  { turn: number; cols: number; rows: number; rest: number[]; flap: number[]; hang: number[] }[]
>();
function plansFor(cols: number, rows: number) {
  const key = cols * 8 + rows;
  let list = plans.get(key);
  if (!list) {
    const s = { cols, rows };
    list = folds(s).map((t) => {
      const l = landing(s, t);
      const rest: number[] = [];
      const flap: number[] = [];
      const hang: number[] = [];
      const below = new Set<number>();
      for (let i = 0; i < cols * rows; i++)
        if (!onFlap(s, t, i)) {
          rest.push(i, l.to(i));
          below.add(l.to(i));
        }
      for (let i = 0; i < cols * rows; i++)
        if (onFlap(s, t, i)) (below.has(l.to(i)) ? flap : hang).push(i, l.to(i));
      return { turn: (t.way << 3) | t.size, cols: l.cols, rows: l.rows, rest, flap, hang };
    });
    plans.set(key, list);
  }
  return list;
}

function grow(cols: number, rows: number, holes: Set<number>, depth: number): Tree {
  // Count positions first, so the arrays fit exactly.
  const counts = new Map<number, number>([[cols * 8 + rows, 1]]);
  const first = [0];
  let level = counts;
  let size = 1;
  for (let d = 0; d < depth; d++) {
    first.push(size);
    const next = new Map<number, number>();
    for (const [k, n] of level)
      for (const f of plansFor(k >> 3, k & 7)) {
        const key = f.cols * 8 + f.rows;
        next.set(key, (next.get(key) ?? 0) + n);
        size += n;
      }
    level = next;
  }
  first.push(size);
  const tree: Tree = {
    size,
    first,
    shows: new Int32Array(size),
    parent: new Int32Array(size),
    kids: new Int32Array(first[depth] + 1),
    turn: new Uint8Array(size),
    cols: new Uint8Array(size),
    rows: new Uint8Array(size),
  };
  tree.parent[0] = -1;
  tree.cols[0] = cols;
  tree.rows[0] = rows;

  // Top and bottom of each stack, kept for two depths at a time.
  const W = cols * rows;
  let top = new Int8Array(W);
  let low = new Int8Array(W);
  for (let i = 0; i < W; i++) {
    top[i] = low[i] = holes.has(i) ? -1 : i;
    if (!holes.has(i)) tree.shows[0] |= 1 << i;
  }
  const t = new Int8Array(W);
  const b = new Int8Array(W);
  let end = 1;
  for (let d = 0; d < depth; d++) {
    const last = d === depth - 1;
    const room = last ? 0 : (first[d + 2] - first[d + 1]) * W;
    const nextTop = new Int8Array(room);
    const nextLow = new Int8Array(room);
    for (let at = first[d]; at < first[d + 1]; at++) {
      const o = (at - first[d]) * W;
      tree.kids[at] = end;
      for (const f of plansFor(tree.cols[at], tree.rows[at])) {
        let m = 0;
        for (let k = 0; k < f.rest.length; k += 2) {
          t[f.rest[k + 1]] = top[o + f.rest[k]];
          b[f.rest[k + 1]] = low[o + f.rest[k]];
        }
        for (let k = 0; k < f.hang.length; k += 2) {
          t[f.hang[k + 1]] = low[o + f.hang[k]];
          b[f.hang[k + 1]] = top[o + f.hang[k]];
        }
        for (let k = 0; k < f.flap.length; k += 2) {
          const i = o + f.flap[k];
          const j = f.flap[k + 1];
          if (top[i] < 0) continue;
          t[j] = low[i];
          if (b[j] < 0) b[j] = top[i];
        }
        const n = f.cols * f.rows;
        for (let j = 0; j < n; j++) if (t[j] >= 0) m |= 1 << t[j];
        tree.shows[end] = m;
        tree.parent[end] = at;
        tree.turn[end] = f.turn;
        tree.cols[end] = f.cols;
        tree.rows[end] = f.rows;
        if (!last) {
          const q = (end - first[d + 1]) * W;
          for (let j = 0; j < n; j++) {
            nextTop[q + j] = t[j];
            nextLow[q + j] = b[j];
          }
        }
        end++;
      }
    }
    top = nextTop;
    low = nextLow;
  }
  tree.kids[first[depth]] = end;
  return tree;
}

function pathTo(tree: Tree, at: number): Turn[] {
  const out: Turn[] = [];
  for (let n = at; n > 0; n = tree.parent[n]) out.unshift(turnOf(tree, n));
  return out;
}

const hangOf = (s: { cols: number; rows: number }, t: Turn) =>
  Math.max(0, 2 * t.size - (t.way % 2 ? s.rows : s.cols));

function cutWindows(cols: number, rows: number, count: number, r: Random): Set<number> {
  const holes = new Set<number>();
  const all = r.shuffle(Array.from({ length: cols * rows }, (_, i) => i));
  const inRow = new Array<number>(rows).fill(0);
  const inCol = new Array<number>(cols).fill(0);
  for (const c of all) {
    if (holes.size === count) break;
    const x = c % cols;
    const y = Math.floor(c / cols);
    if (inRow[y] >= 2 || inCol[x] >= 2) continue;
    // Keep windows apart, so each reads as its own hole.
    const near =
      (x > 0 && holes.has(c - 1)) ||
      (x < cols - 1 && holes.has(c + 1)) ||
      holes.has(c - cols) ||
      holes.has(c + cols);
    if (near && r.next() < 0.8) continue;
    holes.add(c);
    inRow[y]++;
    inCol[x]++;
  }
  return holes;
}

/**
 * Positions reached without ever covering a flower, which the rules forbid.
 * Parents come before their children.
 */
function reachable(tree: Tree, f: number): number[] {
  const out = [0];
  for (let k = 0; k < out.length; k++) {
    const i = out[k];
    if (i >= tree.first[tree.first.length - 2]) break;
    for (let j = tree.kids[i]; j < tree.kids[i + 1]; j++)
      if ((tree.shows[j] & f) === f) out.push(j);
  }
  return out;
}

/** Answers in the tree, or null when one is too short or there are too many. */
function answersIn(tree: Tree, f: number, t: number, depth: number, most: number) {
  const out: number[] = [];
  for (const i of reachable(tree, f)) {
    if (tree.shows[i] & t) continue;
    if (i < tree.first[depth] || out.length === most) return null;
    out.push(i);
  }
  return out;
}

/** Whether a player who always hides the most thorns without covering a flower wins. */
function greedyWins(tree: Tree, f: number, t: number): boolean {
  const go = (at: number): boolean => {
    if (!(tree.shows[at] & t)) return true;
    let best = Infinity;
    let picks: number[] = [];
    for (const j of kidsOf(tree, at)) {
      const m = tree.shows[j];
      if ((m & f) !== f) continue;
      const left = bits(m & t);
      if (left < best) [best, picks] = [left, [j]];
      else if (left === best) picks.push(j);
    }
    return picks.some(go);
  };
  return go(0);
}

/** First folds that hide a thorn, keep every flower, and lead to no answer. */
function trapsIn(tree: Tree, f: number, t: number, answers: number[]): number {
  const good = new Set(
    answers.map((a) => {
      let i = a;
      while (tree.parent[i] > 0) i = tree.parent[i];
      return i;
    }),
  );
  return kidsOf(tree, 0).filter((j) => {
    const m = tree.shows[j];
    return !good.has(j) && (m & f) === f && (m & t) !== t;
  }).length;
}

/** How many thorns each fold of the answer newly hides. */
function hiddenBy(tree: Tree, at: number, t: number): number[] {
  const out: number[] = [];
  for (let n = at; n > 0; n = tree.parent[n])
    out.unshift(bits(tree.shows[tree.parent[n]] & ~tree.shows[n] & t));
  return out;
}

interface Grade {
  answers: number;
  traps: number;
  greedy: boolean;
  through: number;
}

function throughAt(p: Paper, s: Folded) {
  return s.stacks.filter((st) => {
    const v = seen(p, st);
    return v.through && v.mark === FLOWER;
  }).length;
}

function attempt(L: Level, r: Random): string | null {
  const [cols, rows] = r.pick(L.sizes);
  const holes = cutWindows(cols, rows, r.int(...L.windows), r);
  const tree = grow(cols, rows, holes, L.folds);
  const paper: Paper = {
    cols,
    rows,
    folds: L.folds,
    marks: Array.from({ length: cols * rows }, (_, i) => (holes.has(i) ? WINDOW : BLANK)),
  };
  const cells = paper.marks.flatMap((m, i) => (m === WINDOW ? [] : [i]));
  const leaves = tree.first[L.folds];

  for (let tries = 0; tries < 40; tries++) {
    const goal = r.int(leaves, tree.size - 1);
    const way = pathTo(tree, goal);
    // Both directions, no wild overhang, and a sheet that keeps some size.
    if (new Set(way.map((t) => t.way % 2)).size < 2) continue;
    let wild = false;
    for (let n = goal; n > 0; n = tree.parent[n])
      if (hangOf(shapeOf(tree, tree.parent[n]), turnOf(tree, n)) > L.hang) wild = true;
    const end = shapeOf(tree, goal);
    const shown = tree.shows[goal];
    if (wild || end.cols * end.rows < 4 || Math.min(end.cols, end.rows) < 2) continue;

    const steps = way.map(writeFold);
    const last = follow(paper, steps)[L.folds];
    // Flowers come only from squares that stay in view all the way.
    let always = shown;
    for (let n = tree.parent[goal]; n > 0; n = tree.parent[n]) always &= tree.shows[n];
    const framed: number[] = [];
    const open: number[] = [];
    for (const st of last.stacks) {
      const v = seen(paper, st);
      if (v.cell >= 0 && always & (1 << v.cell)) (v.through ? framed : open).push(v.cell);
    }
    if (framed.length < L.through) continue;
    const nf = r.int(...L.flowers);
    if (framed.length + open.length < nf) continue;
    const a = r.shuffle(framed);
    const b = r.shuffle(open);
    const keep = Math.min(a.length, L.through + (r.next() < 0.4 ? 1 : 0));
    const flowers = [...a.slice(0, keep), ...r.shuffle([...a.slice(keep), ...b])].slice(0, nf);
    const f = mask(flowers);

    // Positions that keep every flower are the rivals thorns must rule out.
    const rivals = reachable(tree, f).filter((i) => i !== goal);
    const under = r.shuffle(cells.filter((c) => !(shown & (1 << c))));
    const [least, most] = L.thorns;
    const want = r.int(least, most);
    const thorns: number[] = [];
    let t = 0;
    let alive = rivals;
    const add = (c: number) => {
      thorns.push(c);
      t |= 1 << c;
      alive = alive.filter((i) => !(tree.shows[i] & t));
    };
    // One thorn for each fold to hide, chosen loosely, then whatever rules out the most.
    let node = goal;
    const order: number[] = [];
    while (node > 0) {
      order.push(node);
      node = tree.parent[node];
    }
    for (const i of r.shuffle(order)) {
      if (thorns.length >= want - 1) break;
      const gone = tree.shows[tree.parent[i]] & ~tree.shows[i];
      if (gone & t) continue;
      const c = under.find((c) => gone & (1 << c));
      if (c !== undefined) add(c);
    }
    while (thorns.length < most) {
      const early = alive.some((i) => i < leaves);
      if (!early && alive.length < L.answers && thorns.length >= want) break;
      let best = -1;
      let score = -1;
      for (const c of under) {
        const bit = 1 << c;
        if (t & bit) continue;
        let s = r.next() * 2;
        for (const i of alive) if (tree.shows[i] & bit) s += i < leaves ? 6 - depthOf(tree, i) : 1;
        if (s > score) [best, score] = [c, s];
      }
      if (best < 0) break;
      add(best);
    }
    if (thorns.length < least) continue;
    const answers = answersIn(tree, f, t, L.folds, L.answers);
    if (!answers) continue;
    if (!L.greedy && greedyWins(tree, f, t)) continue;
    if (trapsIn(tree, f, t, answers) < L.traps) continue;
    const hid = hiddenBy(tree, goal, t);
    if (!hid[hid.length - 1] || hid.filter((h) => !h).length > 1) continue;

    const marks = paper.marks.slice();
    for (const c of flowers) marks[c] = FLOWER;
    for (const c of thorns) marks[c] = THORN;
    return `${writePaper({ ...paper, marks })}=${steps.join('')}`;
  }
  return null;
}

/** Measures a finished sheet. */
export function grade(p: Paper, steps: readonly Fold[]): Grade {
  const holes = new Set(p.marks.flatMap((m, i) => (m === WINDOW ? [i] : [])));
  const tree = grow(p.cols, p.rows, holes, p.folds);
  const of = (k: number) => mask(p.marks.flatMap((m, i) => (m === k ? [i] : [])));
  const f = of(FLOWER);
  const t = of(THORN);
  const answers = answersIn(tree, f, t, p.folds, 1000) ?? [];
  let at = 0;
  for (const s of steps) at = kidsOf(tree, at).find((j) => writeFold(turnOf(tree, j)) === s)!;
  const all = follow(p, steps);
  return {
    answers: answers.length,
    traps: trapsIn(tree, f, t, answers),
    greedy: greedyWins(tree, f, t),
    through: throughAt(p, all[all.length - 1]),
  };
}

/** Chance from any text, so the generator needs nothing but the seed. */
function seeded(seed: string): Random {
  let h = 2166136261;
  for (let i = 0; i < seed.length; i++) h = Math.imul(h ^ seed.charCodeAt(i), 16777619);
  const next = () => {
    h = (h + 0x6d2b79f5) | 0;
    let x = Math.imul(h ^ (h >>> 15), 1 | h);
    x = (x + Math.imul(x ^ (x >>> 7), 61 | x)) ^ x;
    return ((x ^ (x >>> 14)) >>> 0) / 4294967296;
  };
  const int = (min: number, max: number) => min + Math.floor(next() * (max - min + 1));
  return {
    next,
    int,
    die: (sides = 6) => int(1, sides),
    pick: (items) => items[int(0, items.length - 1)],
    shuffle(items) {
      const out = items.slice();
      for (let i = out.length - 1; i > 0; i--) {
        const j = int(0, i);
        [out[i], out[j]] = [out[j], out[i]];
      }
      return out;
    },
  };
}

/**
 * Makes one sheet with its answer, as `<folds> <rows>=<answer>`, ready to be
 * served as a daily puzzle. The same seed and level always give the same sheet.
 * A source of chance may stand in for the seed.
 */
export function generate(seed: string | Random, level: Strength = 'medium'): string {
  const L = LEVELS[level];
  if (!L) throw new Error(`No level ${level}`);
  const r = typeof seed === 'string' ? seeded(`${level}:${seed}`) : seed;
  for (let i = 0; i < 200; i++) {
    const made = attempt(L, r);
    if (made) return made;
  }
  throw new Error(`No ${level} sheet came from this seed`);
}
