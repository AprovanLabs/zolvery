// Statements for Knights and Knaves. A puzzle lists one statement per person,
// split by commas, each a letter and its arguments: `k1,e2,s02`. People count
// from 0 in the order they are listed. In a mask, bit i is set when person i is a knight.

import type { Strength } from 'zolvery';

export const KNIGHT = 1;
export const KNAVE = 2;
export const TRIES = 3;

export type Mark = [person: number, kind: number];

export interface Court {
  claims: Claim[];
  names: string[];
  /** Which counts are phrased in knaves. */
  flip: number;
  cells: number[];
  /** Wrong answers given. */
  misses: number;
  done: boolean;
  level: Strength | null;
}

export function marked(c: Court, [i, v]: Mark): Court {
  const cells = c.cells.slice();
  cells[i] = v;
  return { ...c, cells };
}

export interface Claim {
  kind: string;
  a: number;
  b: number;
}

/** How many arguments each kind takes. */
const ARGS: Record<string, number> = {
  k: 1, // A is a knight
  v: 1, // A is a knave
  s: 2, // A and B are the same kind
  d: 2, // A and B are different kinds
  m: 1, // A and I are the same kind
  o: 1, // A and I are different kinds
  b: 2, // A and B are both knights
  n: 2, // A and B are both knaves
  l: 2, // at least one of A and B is a knave
  u: 1, // A and I are both knights
  e: 1, // exactly N knights
  t: 1, // at least N knights
  x: 1, // at most N knights
  a: 0, // all of us are knights
  c: 1, // exactly N of my neighbors are knights
  q: 2, // A would say that B is a knight
  i: 2, // A is a knave or B is a knight
  h: 0, // there are more knights than knaves
  j: 0, // the number of knights is odd
};

export const bit = (mask: number, i: number) => (mask >> i) & 1;
export function count(mask: number): number {
  let n = 0;
  for (let m = mask; m; m &= m - 1) n++;
  return n;
}

export function read(text: string): Claim[] {
  const parts = text.split(',');
  const n = parts.length;
  if (n < 3 || n > 6) throw new Error('A puzzle has 3 to 6 statements, like k1,e2,s02');
  return parts.map((part, me) => {
    const kind = part[0];
    if (!Object.hasOwn(ARGS, kind) || part.length !== ARGS[kind] + 1 || !/^[a-z]\d*$/.test(part)) {
      throw new Error(`"${part.slice(0, 8)}" is not a statement`);
    }
    const a = Number(part[1] ?? 0);
    const b = Number(part[2] ?? 0);
    const c = { kind, a, b };
    if (!valid(c, me, n)) throw new Error(`"${part}" doesn't fit here`);
    return c;
  });
}

export const spell = (claims: Claim[]) =>
  claims.map((c) => c.kind + [c.a, c.b].slice(0, ARGS[c.kind]).join('')).join(',');

export const arity = (kind: string) => ARGS[kind];

export function neighbors(me: number, n: number): number[] {
  return [me - 1, me + 1].filter((i) => i >= 0 && i < n);
}

export function valid({ kind, a, b }: Claim, me: number, n: number): boolean {
  if (kind === 'e') return a >= 1 && a < n;
  if (kind === 't') return a >= 2 && a < n;
  if (kind === 'x') return a >= 1 && a < n - 1;
  if (kind === 'c') return neighbors(me, n).length === 2 && a <= 2;
  if (kind === 'h') return n % 2 === 1;
  if (ARGS[kind] >= 1 && (a >= n || a === me)) return false;
  if (ARGS[kind] === 2 && (b >= n || b === me || b === a)) return false;
  return true;
}

/** Whether the statement made by `me` is true. */
export function holds({ kind, a, b }: Claim, me: number, mask: number, n: number): boolean {
  const A = bit(mask, a);
  const B = bit(mask, b);
  const M = bit(mask, me);
  switch (kind) {
    case 'k':
      return A === 1;
    case 'v':
      return A === 0;
    case 's':
      return A === B;
    case 'd':
      return A !== B;
    case 'm':
      return A === M;
    case 'o':
      return A !== M;
    case 'b':
      return A === 1 && B === 1;
    case 'n':
      return A === 0 && B === 0;
    case 'l':
      return A === 0 || B === 0;
    case 'u':
      return A === 1 && M === 1;
    case 'e':
      return count(mask) === a;
    case 't':
      return count(mask) >= a;
    case 'x':
      return count(mask) <= a;
    case 'a':
      return count(mask) === n;
    case 'c':
      return bit(mask, me - 1) + bit(mask, me + 1) === a;
    case 'q':
      return A === B;
    case 'i':
      return A === 0 || B === 1;
    case 'h':
      return count(mask) * 2 > n;
    case 'j':
      return count(mask) % 2 === 1;
  }
  return false;
}

/** Every assignment in which knights tell the truth and knaves lie. */
export function answers(claims: Claim[]): number[] {
  const n = claims.length;
  const out: number[] = [];
  for (let mask = 0; mask < 1 << n; mask++) {
    let ok = true;
    for (let i = 0; i < n && ok; i++) ok = holds(claims[i], i, mask, n) === (bit(mask, i) === 1);
    if (ok) out.push(mask);
  }
  return out;
}

export const NAMES = [
  'Ada',
  'Bram',
  'Cleo',
  'Dev',
  'Esme',
  'Finn',
  'Gus',
  'Hana',
  'Ivo',
  'Juno',
  'Kit',
  'Lena',
  'Milo',
  'Nell',
  'Otto',
  'Pia',
  'Quinn',
  'Rosa',
  'Sol',
  'Tess',
];

const NUM = ['no', 'one', 'two', 'three', 'four', 'five', 'six'];

/** The statement in words. `flip` phrases a count in knaves instead of knights. */
export function say({ kind, a, b }: Claim, names: string[], flip = false): string {
  const n = names.length;
  const A = names[a];
  const B = names[b];
  switch (kind) {
    case 'k':
      return `${A} is a knight.`;
    case 'v':
      return `${A} is a knave.`;
    case 's':
      return `${A} and ${B} are the same kind.`;
    case 'd':
      return `Exactly one of ${A} and ${B} is a knight.`;
    case 'm':
      return `${A} and I are the same kind.`;
    case 'o':
      return `${A} and I are different kinds.`;
    case 'b':
      return `${A} and ${B} are both knights.`;
    case 'n':
      return `${A} and ${B} are both knaves.`;
    case 'l':
      return `${A} is a knave, or ${B} is, or both are.`;
    case 'u':
      return `${A} and I are both knights.`;
    case 'e': {
      const k = flip ? n - a : a;
      const what = flip ? 'knave' : 'knight';
      return k === 1 ? `Exactly one of us is a ${what}.` : `Exactly ${NUM[k]} of us are ${what}s.`;
    }
    case 't':
      return `At least ${NUM[a]} of us are knights.`;
    case 'x':
      return `At most ${NUM[a]} of us ${isAre(a)} ${a === 1 ? 'a knight' : 'knights'}.`;
    case 'a':
      return 'All of us are knights.';
    case 'c':
      return [
        'Both of my neighbors are knaves.',
        'Exactly one of my neighbors is a knight.',
        'Both of my neighbors are knights.',
      ][a];
    case 'q':
      return `${A} would say that ${B} is a knight.`;
    case 'i':
      return `${A} is a knave, or ${B} is a knight, or both.`;
    case 'h':
      return 'There are more knights than knaves among us.';
    case 'j':
      return 'An odd number of us are knights.';
  }
  return '';
}

const isAre = (k: number) => (k === 1 ? 'is' : 'are');
