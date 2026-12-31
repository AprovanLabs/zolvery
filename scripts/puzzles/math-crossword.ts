// Generates Math Crossword puzzles: grow a lattice of crossing equations,
// hide numbers while reasoning alone still finds them, and keep boards where
// some equations start with more than one gap.
import { onlySolution, type Random, type Strength } from 'zolvery';
import {
  calc,
  deducer,
  flip,
  type Op,
  open,
  type Puzzle,
  type Sum,
  search,
  spell,
} from '../../games/math-crossword/sums';
import { fill } from './bank';

const LEVELS = {
  easy: { size: 3, sums: 4, hide: 5, top: 30, ops: '++--*', deep: false, hard: 1 },
  medium: { size: 4, sums: 7, hide: 9, top: 60, ops: '++--**/', deep: false, hard: 3 },
  hard: { size: 5, sums: 10, hide: 13, top: 99, ops: '++--**/', deep: true, hard: 5 },
};

function grow(n: number, want: number, random: Random): Sum[] | null {
  const all: Sum[] = [];
  for (let r = 0; r < n; r++)
    for (let c = 0; c < n; c++) {
      const i = r * n + c;
      if (c + 2 < n) all.push({ at: [i, i + 1, i + 2], op: '+', down: false });
      if (r + 2 < n) all.push({ at: [i, i + n, i + 2 * n], op: '+', down: true });
    }
  const chosen = [random.pick(all)];
  const used = new Set<number>(chosen[0].at);
  const clashes = (s: Sum) =>
    chosen.some((o) => o.down === s.down && o.at.some((i) => s.at.includes(i)));
  while (chosen.length < want) {
    const near = all.filter((s) => !clashes(s) && s.at.some((i) => used.has(i)));
    if (!near.length) return null;
    const loops = near.filter((s) => s.at.filter((i) => used.has(i)).length > 1);
    const s = random.pick(loops.length && random.next() < 0.6 ? loops : near);
    chosen.push(s);
    for (const i of s.at) used.add(i);
  }
  return chosen.sort((a, b) => a.at[0] - b.at[0] || Number(a.down) - Number(b.down));
}

function fits(a: number, op: Op, b: number, top: number) {
  const c = calc(a, op, b);
  if (!Number.isInteger(c) || c < 1 || c > top) return false;
  if (op === '*' || op === '/')
    return a > 1 && b > 1 && c > 1 && (op === '/' ? c <= 12 : a <= 12) && b <= 12;
  return a <= 60 && b <= 60;
}

function make(level: Strength, random: Random): string | null {
  const o = LEVELS[level];
  const n = o.size;
  const sums = grow(n, o.sums, random);
  if (!sums) return null;
  const ops = o.ops.split('') as Op[];
  const v = Array<number>(n * n).fill(0);
  const done = new Set<Sum>();
  const pickNum = (op: Op, k: number) => {
    if (op === '*') return k === 2 ? random.int(2, 9) * random.int(2, 9) : random.int(2, 9);
    if (op === '/') return k === 0 ? random.int(2, 9) * random.int(2, 9) : random.int(2, 9);
    return random.int(2, Math.min(o.top, 40));
  };
  while (done.size < sums.length) {
    const known = (s: Sum) => s.at.filter((i) => v[i]).length;
    const s = sums.filter((x) => !done.has(x)).sort((a, b) => known(b) - known(a))[0];
    let ok = false;
    for (let t = 0; t < 80 && !ok; t++) {
      const op = random.pick(ops);
      let [a, b, c] = s.at.map((i) => v[i]);
      if (!a && !b && !c) a = pickNum(op, 0);
      if (a && b) c = c || calc(a, op, b);
      else if (c && a) b = op === '+' ? c - a : op === '-' ? a - c : op === '*' ? c / a : a / c;
      else if (c && b) a = op === '+' ? c - b : op === '-' ? c + b : op === '*' ? c / b : c * b;
      else if (a) {
        b = op === '/' ? random.int(2, 9) : pickNum(op, 1);
        c = calc(a, op, b);
      } else if (b) {
        a = op === '/' ? b * random.int(2, 9) : op === '-' ? b + pickNum(op, 0) : pickNum(op, 0);
        c = calc(a, op, b);
      } else if (op === '*' || op === '/') {
        b = random.int(2, 9);
        a = op === '*' ? c / b : c * b;
      } else {
        b = random.int(2, Math.max(2, Math.min(30, op === '+' ? c - 2 : 20)));
        a = op === '+' ? c - b : c + b;
      }
      if (!Number.isInteger(a) || !Number.isInteger(b) || a < 1 || b < 1 || a > o.top || b > o.top)
        continue;
      if (!fits(a, op, b, o.top)) continue;
      [v[s.at[0]], v[s.at[1]], v[s.at[2]]] = [a, b, c];
      s.op = op;
      ok = true;
    }
    if (!ok) return null;
    done.add(s);
  }
  if (new Set(sums.map((s) => s.op)).size < (level === 'easy' ? 2 : 3)) return null;

  const places = v.flatMap((x, i) => (x ? [i] : []));
  const p: Puzzle = { rows: n, cols: n, sums, given: v.slice(), tiles: [] };
  const solvable = () => {
    p.tiles = places
      .filter((i) => !p.given[i])
      .map((i) => v[i])
      .sort((a, b) => a - b);
    const d = deducer(p);
    const can = d.start();
    return d.settle(can, o.deep) && !open(can);
  };
  const through = (i: number) => sums.filter((s) => s.at.includes(i));
  const gaps = (s: Sum) => s.at.filter((j) => !p.given[j]).length;
  // Give every equation a gap first, then add second gaps.
  const rank = (i: number) => {
    const g = through(i).map(gaps);
    return g.includes(0) ? g.filter((x) => !x).length * -1 : 1 + Math.max(...g);
  };
  const order = random.shuffle(places);
  let hidden = 0;
  while (hidden < o.hide) {
    const rest = order
      .filter((i) => p.given[i] && through(i).every((s) => gaps(s) < (o.deep ? 3 : 2)))
      .sort((a, b) => rank(a) - rank(b));
    const i = rest.find((j) => {
      p.given[j] = 0;
      if (solvable()) return true;
      p.given[j] = v[j];
      return false;
    });
    if (i === undefined) return null;
    hidden++;
  }
  if (sums.some((s) => !gaps(s))) return null;
  solvable();
  const hard = sums.filter((s) => s.at.filter((i) => !p.given[i]).length > 1).length;
  if (level === 'easy' ? hard > o.hard + 1 : hard < o.hard) return null;
  if (o.deep) {
    const d = deducer(p);
    const can = d.start();
    d.settle(can, false);
    if (open(can) < 2 && random.next() < 0.5) return null;
  }
  const found = onlySolution(search(p, 2, 1));
  if (!found || found.join() !== v.join()) return null;
  // Drop empty rows and columns at the top and left.
  const r0 = Math.min(...places.map((i) => Math.floor(i / n)));
  const c0 = Math.min(...places.map((i) => i % n));
  const shift = r0 * n + c0;
  const moved: Puzzle = {
    ...p,
    sums: sums.map((s) => ({ ...s, at: s.at.map((i) => i - shift) as Sum['at'] })),
    given: p.given.slice(shift),
  };
  return spell(moved, v.slice(shift));
}

await fill('math-crossword', { make, same: (p) => [p, flip(p)].sort()[0] });
