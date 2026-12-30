// Combining four numbers, two at a time, to reach a target.

export type Op = '+' | '-' | '*' | '/';
export const OPS: readonly Op[] = ['+', '-', '*', '/'];

/** `a op b` between two places. The answer lands in `b` and `a` empties. */
export type Step = [a: number, op: Op, b: number];

export const COUNT = 4;
export const ROUNDS = 3;
/** Steps in one round. */
export const PER = COUNT - 1;
export const MOST = 9999;

export interface Round {
  numbers: number[];
  target: number;
}
export interface Puzzle {
  rounds: Round[];
}

/** `3 4 6 8=26`, rounds split by `;`. */
export function read(text: string): Puzzle {
  const parts = text.split(';').map((p) => p.trim());
  const bad = () =>
    new Error(`A puzzle is ${ROUNDS} rounds like "3 4 6 8=26", split by semicolons`);
  if (parts.length !== ROUNDS) throw bad();
  return {
    rounds: parts.map((p) => {
      const m = /^(\d{1,2}) (\d{1,2}) (\d{1,2}) (\d{1,2})=(\d{1,3})$/.exec(p);
      if (!m) throw bad();
      const [a, b, c, d, target] = m.slice(1).map(Number);
      if (!a || !b || !c || !d || !target) throw bad();
      return { numbers: [a, b, c, d], target };
    }),
  };
}

export const spell = (p: Puzzle) =>
  p.rounds.map((r) => `${r.numbers.join(' ')}=${r.target}`).join(';');

/** The answer, or 0 when it isn't a whole number from 1 to MOST. */
export function calc(x: number, op: Op, y: number): number {
  let v = 0;
  if (op === '+') v = x + y;
  else if (op === '-') v = x - y;
  else if (op === '*') v = x * y;
  else if (op === '/' && y && x % y === 0) v = x / y;
  return v > 0 && v <= MOST ? v : 0;
}

export function why(x: number, op: Op, y: number): string {
  if (calc(x, op, y)) return '';
  if (op === '-')
    return x === y ? 'Every answer must stay above zero' : 'Put the larger number first';
  if (op === '/') return `${x} doesn't divide evenly by ${y}`;
  return 'That number is too big';
}

/** The value in each place after `steps`. 0 is empty. */
export function places(numbers: readonly number[], steps: readonly Step[]): number[] {
  const out = numbers.slice();
  for (const [a, op, b] of steps) {
    out[b] = calc(out[a], op, out[b]);
    out[a] = 0;
  }
  return out;
}

// Solving

/** Whether two numbers make `t` in one step, as [x, op, y]. */
function pair(x: number, y: number, t: number): [number, Op, number] | null {
  if (x + y === t) return [x, '+', y];
  if (x * y === t) return [x, '*', y];
  if (x < y) [x, y] = [y, x];
  if (x - y === t) return [x, '-', y];
  if (x === t * y) return [x, '/', y];
  return null;
}

type Sum = [number, Op, number];

/** Sums that turn `values` into `t`, or null. Works in place on a copy. */
function find(values: readonly number[], t: number): Sum[] | null {
  const n = values.length;
  if (n === 2) {
    const s = pair(values[0], values[1], t);
    return s ? [s] : null;
  }
  if (n < 2) return null;
  const out: Sum[] = [];
  const v = values;

  // With three left, each pair leaves one number beside its answer.
  const three = (a: number, b: number, c: number): boolean => {
    for (let k = 0; k < 3; k++) {
      let x = k === 2 ? b : a;
      let y = k === 0 ? b : c;
      const z = k === 0 ? c : k === 1 ? b : a;
      if (x < y) {
        const w = x;
        x = y;
        y = w;
      }
      for (let o = 0; o < 4; o++) {
        let r: number;
        if (o === 0) r = x * y;
        else if (o === 1) r = x + y;
        else if (o === 2) r = x - y;
        else r = x % y === 0 ? x / y : 0;
        if (r <= 0 || r > MOST) continue;
        const last = pair(r, z, t);
        if (last) {
          out.push([x, ORDER[o], y], last);
          return true;
        }
      }
    }
    return false;
  };
  if (n === 3) return three(v[0], v[1], v[2]) ? out : null;

  for (let o = 0; o < 4; o++) {
    for (let i = 0; i < 4; i++) {
      for (let j = i + 1; j < 4; j++) {
        const x = Math.max(v[i], v[j]);
        const y = Math.min(v[i], v[j]);
        const op = ORDER[o];
        const r = calc(x, op, y);
        if (!r) continue;
        const rest: number[] = [];
        for (let k = 0; k < 4; k++) if (k !== i && k !== j) rest.push(v[k]);
        if (three(r, rest[0], rest[1])) {
          out.unshift([x, op, y]);
          return out;
        }
      }
    }
  }
  return null;
}
const ORDER: readonly Op[] = ['*', '+', '-', '/'];

/** Steps from the numbers in `at` to `t`, or null when out of reach. */
export function solve(at: readonly number[], t: number): Step[] | null {
  const now = at.slice();
  const sums = find(
    now.filter((v) => v > 0),
    t,
  );
  if (!sums) return null;
  return sums.map(([x, op, y]) => {
    const a = now.indexOf(x);
    now[a] = 0;
    const b = now.indexOf(y);
    now[b] = calc(x, op, y);
    return [a, op, b] as Step;
  });
}

export function solveAll({ rounds }: Puzzle): Step[] | null {
  const out: Step[] = [];
  for (const r of rounds) {
    const s = solve(r.numbers, r.target);
    if (!s) return null;
    out.push(...s);
  }
  return out;
}

// Play

type Played = Puzzle & { steps: readonly Step[] };

export const stepsIn = (s: Played, r: number) => s.steps.slice(r * PER, r * PER + PER);
export const reached = (r: Round, steps: readonly Step[]) =>
  steps.length === PER && places(r.numbers, steps).includes(r.target);
/** How many targets are reached. */
export function cleared(s: Played): number {
  const full = Math.floor(s.steps.length / PER);
  return full && !reached(s.rounds[full - 1], stepsIn(s, full - 1)) ? full - 1 : full;
}
/** The round on screen. The last one stays up once solved. */
export const roundOf = (s: Played) => Math.min(cleared(s), ROUNDS - 1);

export function problem(s: Played, step: Step): string {
  if (!Array.isArray(step) || step.length !== 3) return 'Choose two numbers';
  const [a, op, b] = step;
  const ok = (i: number) => Number.isInteger(i) && i >= 0 && i < COUNT;
  if (!ok(a) || !ok(b) || a === b) return 'Choose two different numbers';
  if (!OPS.includes(op)) return 'Add, subtract, multiply, or divide';
  const r = Math.floor(s.steps.length / PER);
  if (cleared(s) < r) return 'Undo a step and try again';
  if (r >= ROUNDS) return 'Every target is reached';
  const at = places(s.rounds[r].numbers, s.steps.slice(r * PER));
  if (!at[a] || !at[b]) return 'That number is used up';
  return why(at[a], op, at[b]);
}

export const done = (s: Played) =>
  s.steps.length === ROUNDS * PER && reached(s.rounds[ROUNDS - 1], stepsIn(s, ROUNDS - 1));

/** Keeps the steps that still lead to the target and adds the next. */
export function help(s: Played & { solution: Step[] }): Step[] {
  const r = roundOf(s);
  const { numbers, target } = s.rounds[r];
  const before = s.steps.slice(0, r * PER);
  const mine = stepsIn(s, r);
  for (let k = Math.min(mine.length, PER - 1); k > 0; k--) {
    const kept = mine.slice(0, k);
    const rest = solve(places(numbers, kept), target);
    if (rest) return [...before, ...kept, rest[0]];
  }
  return [...before, s.solution[r * PER]];
}

// Showing

export const SIGN: Record<Op, string> = { '+': '+', '-': '−', '*': '×', '/': '÷' };
const rank = (op: Op) => (op === '+' || op === '-' ? 1 : 2);

/** Each step written out, and the expression held in each place. */
export function written(numbers: readonly number[], steps: readonly Step[]) {
  const at = numbers.slice();
  const text = numbers.map(String);
  const top: (Op | null)[] = numbers.map(() => null);
  const lines: string[] = [];
  const wrap = (i: number, op: Op, right: boolean) => {
    const inner = top[i];
    if (!inner) return text[i];
    const need =
      rank(inner) < rank(op) || (right && rank(inner) === rank(op) && (op === '-' || op === '/'));
    return need ? `(${text[i]})` : text[i];
  };
  for (const [a, op, b] of steps) {
    const v = calc(at[a], op, at[b]);
    lines.push(`${at[a]} ${SIGN[op]} ${at[b]} = ${v}`);
    text[b] = `${wrap(a, op, false)} ${SIGN[op]} ${wrap(b, op, true)}`;
    top[b] = op;
    at[b] = v;
    at[a] = 0;
    text[a] = '';
  }
  return { lines, text };
}
