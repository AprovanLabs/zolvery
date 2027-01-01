// One search for Biscuit: who was in the park, how many stood in each place,
// and what the witnesses said.
import { type Ground, ground, PARKS, type ParkId } from './parks';

export const NAMES = [
  'Ada',
  'Ben',
  'Cleo',
  'Dev',
  'Esme',
  'Finn',
  'Gus',
  'Hana',
  'Iris',
  'Jonah',
  'Kofi',
  'Lena',
  'Milo',
  'Nell',
  'Omar',
  'Priya',
  'Rosa',
  'Theo',
  'Vera',
  'Wren',
];

export type Says =
  | 'at'
  | 'notAt'
  | 'either'
  | 'alone'
  | 'company'
  | 'bench'
  | 'noBench'
  | 'deadEnd'
  | 'crossroads'
  | 'beside'
  | 'fromDog'
  | 'with'
  | 'apart'
  | 'next'
  | 'twoAway'
  | 'north'
  | 'south'
  | 'east'
  | 'west'
  | 'closer'
  | 'farther'
  | 'level'
  | 'nearer';

/** What witness `by` said. `of` holds places, distances, or other witnesses. */
export interface Statement {
  by: number;
  says: Says;
  of: number[];
}

export interface Case {
  park: ParkId;
  /** Indexes into NAMES. */
  cast: number[];
  /** Where Biscuit hid. */
  dog: number;
  /** How many people were in each place. */
  counts: number[];
  said: Statement[];
}

/** What each argument of a statement names: p place, d distance, w witness. */
type Arg = 'p' | 'd' | 'w';

interface Rule {
  code: string;
  args: Arg[];
  /** Whether it holds with the speaker at x and the others at y and z. */
  holds(c: Case, g: Ground, x: number, y: number, z: number, of: number[]): boolean;
}

const one = (
  code: string,
  args: Arg[],
  f: (c: Case, g: Ground, x: number, of: number[]) => boolean,
): Rule => ({
  code,
  args,
  holds: (c, g, x, _y, _z, of) => f(c, g, x, of),
});
const two = (code: string, f: (c: Case, g: Ground, x: number, y: number) => boolean): Rule => ({
  code,
  args: ['w'],
  holds: f,
});

export const RULES: Record<Says, Rule> = {
  at: one('a', ['p'], (_, __, x, of) => x === of[0]),
  notAt: one('n', ['p'], (_, __, x, of) => x !== of[0]),
  either: one('e', ['p', 'p'], (_, __, x, of) => x === of[0] || x === of[1]),
  alone: one('l', [], (c, _, x) => c.counts[x] === 1),
  company: one('m', [], (c, _, x) => c.counts[x] > 1),
  bench: one('b', [], (_, g, x) => g.places[x].bench),
  noBench: one('o', [], (_, g, x) => !g.places[x].bench),
  deadEnd: one('d', [], (_, g, x) => g.exits[x] === 1),
  crossroads: one('x', [], (_, g, x) => g.exits[x] >= 3),
  beside: one('s', ['p'], (_, g, x, of) => g.far[x][of[0]] === 1),
  fromDog: one('f', ['d'], (c, g, x, of) => g.far[x][c.dog] === of[0]),
  with: two('w', (_, __, x, y) => x === y),
  apart: two('p', (_, __, x, y) => x !== y),
  next: two('j', (_, g, x, y) => g.far[x][y] === 1),
  twoAway: two('t', (_, g, x, y) => g.far[x][y] === 2),
  north: two('N', (_, g, x, y) => g.places[x].row < g.places[y].row),
  south: two('S', (_, g, x, y) => g.places[x].row > g.places[y].row),
  east: two('E', (_, g, x, y) => g.places[x].col > g.places[y].col),
  west: two('W', (_, g, x, y) => g.places[x].col < g.places[y].col),
  closer: two('c', (c, g, x, y) => g.far[x][c.dog] < g.far[y][c.dog]),
  farther: two('r', (c, g, x, y) => g.far[x][c.dog] > g.far[y][c.dog]),
  level: two('v', (c, g, x, y) => x !== y && g.far[x][c.dog] === g.far[y][c.dog]),
  nearer: { code: 'k', args: ['w', 'w'], holds: (_, g, x, y, z) => g.far[x][y] < g.far[x][z] },
};

export const ALL_SAYS = Object.keys(RULES) as Says[];
const BY_CODE: Record<string, Says> = {};
for (const k of ALL_SAYS) BY_CODE[RULES[k].code] = k;

/** Everyone a statement is about, the speaker first. */
export const people = (s: Statement): number[] => [
  s.by,
  ...s.of.filter((_, i) => RULES[s.says].args[i] === 'w'),
];

export const fits = (c: Case, s: Statement, at: ArrayLike<number>) => {
  const who = people(s);
  return RULES[s.says].holds(c, ground(c.park), at[who[0]], at[who[1]], at[who[2]], s.of);
};

/** The place nearest Biscuit that held anyone, when exactly one person stood that near. */
export function nearest(c: Pick<Case, 'park' | 'dog' | 'counts'>): number {
  const g = ground(c.park);
  let best = -1;
  let d = 99;
  let n = 0;
  c.counts.forEach((k, i) => {
    if (!k) return;
    const f = g.far[i][c.dog];
    if (f < d) [best, d, n] = [i, f, k];
    else if (f === d) n += k;
  });
  return n === 1 ? best : -1;
}

/** Who found Biscuit, given where everyone was. */
export const finder = (c: Case, at: ArrayLike<number>) => Array.from(at).indexOf(nearest(c));

// Text form: `<park> <cast> <dog> <counts> <statements...>`
// The park is a number or a whole park written out.
// A cast member is a letter, and a statement is `<speaker><code><args>`.
const FORM = 'Write a case like: 3 abcd 0 011020 0w1 2f2 1N3';
const A = 'abcdefghijklmnopqrstuvwxyz';

export const code = (s: Statement) => `${s.by}${RULES[s.says].code}${s.of.join('')}`;

export const write = (c: Case) =>
  [c.park, c.cast.map((i) => A[i]).join(''), c.dog, c.counts.join(''), ...c.said.map(code)].join(
    ' ',
  );

export function suits(c: Case, s: Statement): boolean {
  const r = RULES[s.says];
  const n = c.cast.length;
  if (!(s.by >= 0 && s.by < n) || s.of.length !== r.args.length) return false;
  const who = people(s);
  if (new Set(who).size !== who.length) return false;
  return r.args.every((a, i) => {
    const v = s.of[i];
    if (a === 'w') return v < n;
    if (a === 'd') return v >= 1;
    return v < c.counts.length && (i === 0 || v !== s.of[0]);
  });
}

export function read(text: string): Case {
  const [p, cast, dog, counts, ...rest] = text.trim().split(/\s+/);
  const own = (p ?? '').includes(':');
  if (
    (!own && !/^\d{1,2}$/.test(p ?? '')) ||
    !cast ||
    !/^\d$/.test(dog ?? '') ||
    !/^[0-3]+$/.test(counts ?? '')
  )
    throw new Error(FORM);
  const park: ParkId = own ? p : Number(p);
  if (typeof park === 'number' && park >= PARKS.length)
    throw new Error(`There are parks 0 to ${PARKS.length - 1}`);
  const g = ground(park);
  const c: Case = {
    park,
    cast: [...cast].map((ch) => A.indexOf(ch)),
    dog: Number(dog),
    counts: [...counts].map(Number),
    said: [],
  };
  const n = c.cast.length;
  if (n < 3 || n > 6) throw new Error('A case has three to six witnesses');
  if (c.cast.some((i) => i < 0 || i >= NAMES.length) || new Set(c.cast).size !== n)
    throw new Error('Name each witness once, with a letter from a to t');
  if (c.counts.length !== g.places.length)
    throw new Error(`${g.name} has ${g.places.length} places`);
  if (c.counts.reduce((a, b) => a + b, 0) !== n) throw new Error('The counts must add up');
  if (c.dog >= c.counts.length || c.counts[c.dog] !== 0)
    throw new Error('Biscuit hides in an empty place');
  if (nearest(c) < 0) throw new Error('Exactly one witness must be nearest Biscuit');
  if (!rest.length || rest.length > 12) throw new Error('A case takes 1 to 12 statements');
  c.said = rest.map((t) => {
    const m = /^(\d)([a-zA-Z])(\d{0,2})$/.exec(t);
    const says = m && Object.hasOwn(BY_CODE, m[2]) ? BY_CODE[m[2]] : null;
    if (!m || !says) throw new Error(FORM);
    const s = { by: Number(m[1]), says, of: [...m[3]].map(Number) };
    if (!suits(c, s)) throw new Error(`The statement ${t} doesn't fit this case`);
    return s;
  });
  return c;
}

// Solving

interface Check {
  who: number[];
  /** The last witness in `who` to be placed. */
  last: number;
  ok(at: number[]): boolean;
}

function checks(c: Case): Check[] {
  const g = ground(c.park);
  return c.said.map((s) => {
    const who = people(s);
    const r = RULES[s.says];
    return {
      who,
      last: Math.max(...who),
      ok: (at) => r.holds(c, g, at[who[0]], at[who[1]], at[who[2]], s.of),
    };
  });
}

/** Up to `limit` arrangements that fit every statement and count. */
export function answers(c: Case, limit = 2): number[][] {
  const n = c.cast.length;
  const due: Check[][] = c.cast.map(() => []);
  for (const k of checks(c)) due[k.last].push(k);
  const left = c.counts.slice();
  const at: number[] = [];
  const out: number[][] = [];
  const go = (i: number) => {
    if (i === n) {
      out.push(at.slice());
      return;
    }
    for (let x = 0; x < left.length && out.length < limit; x++) {
      if (!left[x]) continue;
      at[i] = x;
      if (!due[i].every((k) => k.ok(at))) continue;
      left[x]--;
      go(i + 1);
      left[x]++;
    }
  };
  go(0);
  return out;
}

export function solve(c: Case): number[] | null {
  const a = answers(c);
  return a.length === 1 ? a[0].map((x) => x + 1) : null;
}

/** 'met' or 'broken' once everyone in a statement is placed. `at` holds -1 for the rest. */
export function judge(c: Case, s: Statement, at: number[]): 'met' | 'broken' | 'open' {
  if (people(s).some((i) => at[i] < 0)) return 'open';
  return fits(c, s, at) ? 'met' : 'broken';
}

/** The witness a hint places: whoever has the fewest places left given what is right so far. */
export function easiest(s: Case & { cells: number[]; solution: number[] }): number {
  const g = ground(s.park);
  const known = s.cells.map((v, i) => (v === s.solution[i] ? v - 1 : -1));
  const left = s.counts.slice();
  for (const x of known) if (x >= 0) left[x]--;
  let best = -1;
  let least = Infinity;
  known.forEach((k, i) => {
    if (k >= 0) return;
    let open = 0;
    let talk = 0;
    const mine = s.said.filter((t) => people(t).includes(i));
    const ready = mine.filter((t) => people(t).every((j) => j === i || known[j] >= 0));
    talk = ready.length;
    const at = known.slice();
    left.forEach((l, x) => {
      at[i] = x;
      if (
        l > 0 &&
        ready.every((t) => {
          const who = people(t);
          return RULES[t.says].holds(s, g, at[who[0]], at[who[1]], at[who[2]], t.of);
        })
      )
        open++;
    });
    const score = open * 20 - talk;
    if (score < least) [best, least] = [i, score];
  });
  return best;
}
