// A street of homes, each with one resident and one companion, and the clues
// that pin down who lives where.
import { dayNumber, type PuzzleBank, type Solutions, type Strength, solutions } from 'zolvery';
import { themeOf } from './themes';

export type Kind =
  | 'with'
  | 'without'
  | 'beside'
  | 'apart'
  | 'next'
  | 'before'
  | 'gap'
  | 'end'
  | 'inside'
  | 'between'
  | 'either'
  | 'ends'
  | 'nearer'
  | 'flanked';

/** A clue about up to three items. Items below `n` are residents, the rest companions. */
export interface Clue {
  kind: Kind;
  of: number[];
}

export interface Street {
  theme: string;
  /** Homes on the street. */
  n: number;
  /** Names of the residents, then of the companions. */
  cast: string[];
  clues: Clue[];
}

const far = (x: number, y: number) => (x > y ? x - y : y - x);

interface Rule {
  code: string;
  arity: number;
  /** Which rows the items may come from. */
  rows: 'any' | 'mixed' | 'same' | 'choice';
  /** Whether the clue holds for homes x, y, z on a street of n. */
  holds(n: number, x: number, y: number, z: number): boolean;
}

export const RULES: Record<Kind, Rule> = {
  with: { code: '=', arity: 2, rows: 'mixed', holds: (_, x, y) => x === y },
  without: { code: '!', arity: 2, rows: 'mixed', holds: (_, x, y) => x !== y },
  beside: { code: '~', arity: 2, rows: 'any', holds: (_, x, y) => far(x, y) === 1 },
  apart: { code: '/', arity: 2, rows: 'same', holds: (_, x, y) => far(x, y) > 1 },
  next: { code: '>', arity: 2, rows: 'any', holds: (_, x, y) => y === x + 1 },
  before: { code: '<', arity: 2, rows: 'any', holds: (_, x, y) => x < y },
  gap: { code: '-', arity: 2, rows: 'any', holds: (_, x, y) => far(x, y) === 2 },
  end: { code: '|', arity: 1, rows: 'any', holds: (n, x) => x === 0 || x === n - 1 },
  inside: { code: '^', arity: 1, rows: 'any', holds: (n, x) => x > 0 && x < n - 1 },
  between: {
    code: 'b',
    arity: 3,
    rows: 'any',
    holds: (_, x, y, z) => (y < x && x < z) || (z < x && x < y),
  },
  either: { code: '?', arity: 3, rows: 'choice', holds: (_, x, y, z) => x === y || x === z },
  ends: { code: 'e', arity: 2, rows: 'any', holds: (n, x, y) => far(x, y) === n - 1 },
  nearer: { code: 'n', arity: 3, rows: 'same', holds: (_, x, y, z) => far(x, y) < far(z, y) },
  flanked: {
    code: 'f',
    arity: 3,
    rows: 'any',
    holds: (_, x, y, z) => far(x, y) === 1 && far(x, z) === 1 && y !== z,
  },
};

export const EVERYDAY: Kind[] = [
  'with',
  'without',
  'beside',
  'apart',
  'next',
  'before',
  'gap',
  'end',
  'inside',
  'between',
];
/** Kinds kept for weekends and hard practice, one kind to a puzzle. */
export const WEEKEND: Kind[] = ['either', 'ends', 'nearer', 'flanked'];

const BY_CODE: Record<string, Kind> = {};
for (const k of EVERYDAY.concat(WEEKEND)) BY_CODE[RULES[k].code] = k;

export const rowOf = (n: number, item: number) => (item < n ? 0 : 1);

/** Whether these items suit a clue of this kind. */
export function suits(n: number, kind: Kind, of: number[]): boolean {
  const r = RULES[kind];
  if (of.length !== r.arity) return false;
  for (let i = 0; i < of.length; i++) {
    if (!(of[i] >= 0 && of[i] < 2 * n)) return false;
    if (of.indexOf(of[i]) !== i) return false;
  }
  const rows = of.map((i) => rowOf(n, i));
  if (r.rows === 'mixed') return rows[0] !== rows[1];
  if (r.rows === 'same') return rows.every((w) => w === rows[0]);
  if (r.rows === 'choice') return rows[0] !== rows[1] && rows[1] === rows[2];
  return true;
}

/** Whether a clue holds when `at[item]` is each item's home. */
export const fits = (n: number, c: Clue, at: ArrayLike<number>) =>
  RULES[c.kind].holds(n, at[c.of[0]], at[c.of[1]], at[c.of[2]]);

// Text form: `lane ada,ben,eli,jo cat,dog,fish,owl 0=4 1~5 2| 3b1,6`

const FORM = 'Write a street like: lane ada,ben,eli,jo cat,dog,fish,mouse 0=4 1~5 2| 3b1,6';

export function read(text: string): Street {
  const [id, a, b, ...rest] = text.trim().split(/\s+/);
  const theme = themeOf(id);
  if (!theme || !a || !b || !rest.length) throw new Error(FORM);
  const people = a.toLowerCase().split(',');
  const things = b.toLowerCase().split(',');
  const n = people.length;
  if ((n !== 4 && n !== 5) || things.length !== n) {
    throw new Error('A street has four or five homes, with as many residents as companions');
  }
  const cast: string[] = [];
  const known = [theme.people, theme.things];
  [people, things].forEach((list, row) => {
    for (const w of list) {
      const name = known[row].find((k) => k.toLowerCase() === w);
      if (!name) throw new Error(`${theme.name} has no ${w}`);
      if (cast.includes(name)) throw new Error(`${name} appears twice`);
      cast.push(name);
    }
  });
  if (rest.length > 14) throw new Error('A street takes at most 14 clues');
  const clues = rest.map((t): Clue => {
    const m = /^(\d)(\D)(?:(\d)(?:,(\d))?)?$/.exec(t);
    const kind = m && Object.hasOwn(BY_CODE, m[2]) ? BY_CODE[m[2]] : null;
    if (!m || !kind) throw new Error(FORM);
    const of = [m[1], m[3], m[4]].filter((d) => d !== undefined).map(Number);
    if (!suits(n, kind, of)) throw new Error(`The clue ${t} doesn't fit this street`);
    return { kind, of };
  });
  return { theme: id, n, cast, clues };
}

export const code = (c: Clue) => `${c.of[0]}${RULES[c.kind].code}${c.of.slice(1).join(',')}`;

export const write = (s: Street) =>
  [
    s.theme,
    s.cast.slice(0, s.n).join(',').toLowerCase(),
    s.cast.slice(s.n).join(','),
    ...s.clues.map(code),
  ].join(' ');

// Solving. Each item keeps a mask of the homes still open to it.

interface Spread {
  of: number[];
  /** Allowed homes, three numbers per way. */
  ways: number[];
}

const tables: Record<string, number[]> = {};

function waysOf(n: number, c: Clue): number[] {
  const r = RULES[c.kind];
  const rows = c.of.map((i) => rowOf(n, i));
  const same = (i: number, j: number) => rows[i] === rows[j];
  const key = `${n}${r.code}${same(0, 1) ? 1 : 0}${same(0, 2) ? 1 : 0}${same(1, 2) ? 1 : 0}`;
  let ways = tables[key];
  if (ways) return ways;
  ways = [];
  for (let x = 0; x < n; x++) {
    for (let y = 0; y < (r.arity > 1 ? n : 1); y++) {
      if (r.arity > 1 && x === y && same(0, 1)) continue;
      for (let z = 0; z < (r.arity > 2 ? n : 1); z++) {
        if (r.arity > 2 && ((x === z && same(0, 2)) || (y === z && same(1, 2)))) continue;
        if (r.holds(n, x, y, z)) ways.push(x, y, z);
      }
    }
  }
  tables[key] = ways;
  return ways;
}

export const spread = (s: Pick<Street, 'n' | 'clues'>): Spread[] =>
  s.clues.map((c) => ({ of: c.of, ways: waysOf(s.n, c) }));

export const blank = (n: number): number[] => {
  const out: number[] = [];
  for (let i = 0; i < 2 * n; i++) out.push((1 << n) - 1);
  return out;
};

export const single = (m: number) => m !== 0 && (m & (m - 1)) === 0;
export const homeIn = (m: number) => 31 - Math.clz32(m);
export function size(m: number): number {
  let k = 0;
  for (; m; m &= m - 1) k++;
  return k;
}

/** Narrows masks in place as far as the clues and one-per-home allow. False at a dead end. */
export function narrow(n: number, rules: Spread[], d: number[]): boolean {
  let moved = true;
  while (moved) {
    moved = false;
    for (const { of, ways } of rules) {
      const a = of[0];
      const b = of.length > 1 ? of[1] : -1;
      const c = of.length > 2 ? of[2] : -1;
      const ma = d[a];
      const mb = b < 0 ? 1 : d[b];
      const mc = c < 0 ? 1 : d[c];
      let x = 0;
      let y = 0;
      let z = 0;
      for (let i = 0; i < ways.length; i += 3) {
        const p = 1 << ways[i];
        const q = 1 << ways[i + 1];
        const r = 1 << ways[i + 2];
        if (ma & p && mb & q && mc & r) {
          x |= p;
          y |= q;
          z |= r;
        }
      }
      if (!x) return false;
      if (x !== ma) {
        d[a] = x;
        moved = true;
      }
      if (b >= 0 && y !== mb) {
        d[b] = y;
        moved = true;
      }
      if (c >= 0 && z !== mc) {
        d[c] = z;
        moved = true;
      }
    }
    for (let base = 0; base < 2 * n; base += n) {
      let taken = 0;
      for (let i = base; i < base + n; i++) {
        const m = d[i];
        if (!single(m)) continue;
        if (taken & m) return false;
        taken |= m;
      }
      for (let i = base; i < base + n; i++) {
        const m = d[i];
        if (single(m) || !(m & taken)) continue;
        d[i] = m & ~taken;
        if (!d[i]) return false;
        moved = true;
      }
      if (moved) continue;
      // A home only one item of the row can take.
      for (let h = 1; h < 1 << n; h <<= 1) {
        if (taken & h) continue;
        let who = -1;
        let count = 0;
        for (let i = base; i < base + n; i++) {
          if (d[i] & h) {
            who = i;
            count++;
          }
        }
        if (!count) return false;
        if (count === 1) {
          d[who] = h;
          moved = true;
          break;
        }
      }
    }
  }
  return true;
}

/** Cells for a full set of homes by item. */
export function cellsOf(n: number, at: ArrayLike<number>): number[] {
  const cells: number[] = [];
  for (let i = 0; i < 2 * n; i++) cells[rowOf(n, i) * n + at[i]] = i + 1;
  return cells;
}

/** The home of each item on a board, or -1. */
export function homesOf(cells: readonly number[]): number[] {
  const n = cells.length / 2;
  const at = cells.map(() => -1);
  cells.forEach((v, i) => {
    if (v) at[v - 1] = i % n;
  });
  return at;
}

/** The item with the fewest homes open, or -1 when all are settled. */
export function tightest(d: number[]): number {
  let best = -1;
  let least = 99;
  for (let i = 0; i < d.length; i++) {
    const k = size(d[i]);
    if (k > 1 && k < least) {
      least = k;
      best = i;
    }
  }
  return best;
}

export function search(
  s: Pick<Street, 'n' | 'clues'>,
  limit = 2,
  nodes = 400,
): Solutions<number[]> {
  const rules = spread(s);
  let d = blank(s.n);
  const ok = narrow(s.n, rules, d);
  const past: number[][] = [];
  return solutions<number[], number>(
    {
      choices() {
        if (!ok || !narrow(s.n, rules, d)) return [];
        const i = tightest(d);
        if (i < 0) return null;
        const out: number[] = [];
        for (let h = 0; h < s.n; h++) if (d[i] & (1 << h)) out.push(i * 8 + h);
        return out;
      },
      play(c) {
        past.push(d);
        d = d.slice();
        d[c >> 3] = 1 << (c & 7);
      },
      undo() {
        d = past.pop()!;
      },
      answer: () => cellsOf(s.n, d.map(homeIn)),
    },
    limit,
    nodes,
  );
}

// Playing

/** Moves an item into a cell. Whoever was there takes its old cell, or leaves. */
export function place(cells: number[], cell: number, v: number) {
  const n = cells.length / 2;
  if (!v) {
    cells[cell] = 0;
    return;
  }
  if (v > 2 * n || rowOf(n, v - 1) !== rowOf(n, cell)) return;
  const from = cells.indexOf(v);
  if (from >= 0) cells[from] = cells[cell];
  cells[cell] = v;
}

/** 'met' or 'broken' once every item of a clue is placed, otherwise 'open'. */
export function judge(n: number, c: Clue, at: readonly number[]): 'met' | 'broken' | 'open' {
  for (const i of c.of) if (at[i] < 0) return 'open';
  return fits(n, c, at) ? 'met' : 'broken';
}

/** The cell a hint fills: one that follows from what is already right. */
export function easiest(s: Street & { cells: number[]; solution: number[] }): number {
  const rules = spread(s);
  const d = blank(s.n);
  s.cells.forEach((v, i) => {
    if (v && v === s.solution[i]) d[v - 1] = 1 << (i % s.n);
  });
  const open = s.solution.map((v, i) => (s.cells[i] === v ? -1 : i)).filter((i) => i >= 0);
  if (narrow(s.n, rules, d)) {
    let best = open[0];
    let top = -Infinity;
    for (const i of open) {
      const item = s.solution[i] - 1;
      const talk = s.clues.filter((c) => c.of.includes(item)).length;
      const score = talk - 20 * size(d[item]);
      if (score > top) {
        top = score;
        best = i;
      }
    }
    return best;
  }
  return open[0];
}

// The week

/** Monday first. */
export const WEEK: Strength[] = ['easy', 'easy', 'medium', 'medium', 'medium', 'hard', 'hard'];

/** 0 for Monday through 6 for Sunday. */
export const weekday = (day: string) => (((dayNumber(day) + 3) % 7) + 7) % 7;

/** The stored puzzle for a day. Each level runs through its own puzzles in turn. */
export function forDay(bank: PuzzleBank, day: string): string {
  const w = weekday(day);
  const level = WEEK[w];
  const perWeek = WEEK.filter((l) => l === level).length;
  const before = WEEK.slice(0, w).filter((l) => l === level).length;
  const week = Math.floor((dayNumber(day) + 3) / 7);
  const count = bank.count(level);
  return bank.get(level, (((week * perWeek + before) % count) + count) % count);
}
