// Generates Target Number puzzles: three rounds of four numbers each, graded
// by how few of the possible calculations land on the target.
import type { Random, Strength } from 'zolvery';
import { calc, OPS, type Op, type Round, solve, spell } from '../../games/target-number/sums';
import { fill } from './bank';

interface Grade {
  high: number;
  low: number;
  top: number;
  /** Share of all calculations that reach the target, in thousandths. */
  share: [number, number];
  /** Most first steps, out of all of them, that still lead there. */
  open: number;
  /** Needs a step other than adding and multiplying. */
  twist?: boolean;
}

const G: Record<string, Grade> = {
  warm: { high: 9, low: 10, top: 30, share: [12, 60], open: 1 },
  mild: { high: 10, low: 12, top: 40, share: [6, 20], open: 0.8 },
  fair: { high: 12, low: 15, top: 60, share: [3, 9], open: 0.6 },
  firm: { high: 12, low: 18, top: 72, share: [1.5, 4.5], open: 0.4, twist: true },
  tough: { high: 13, low: 20, top: 99, share: [0.5, 2], open: 0.25, twist: true },
};
const LEVELS: Record<Strength, string[]> = {
  easy: ['warm', 'warm', 'mild'],
  medium: ['mild', 'fair', 'firm'],
  hard: ['fair', 'firm', 'tough'],
};

/** Every way to combine two of `v`, once per distinct pair of values. */
function firsts(v: number[]) {
  const out: { r: number; rest: number[]; op: Op }[] = [];
  const seen = new Set<string>();
  for (let i = 0; i < v.length; i++) {
    for (let j = i + 1; j < v.length; j++) {
      const x = Math.max(v[i], v[j]);
      const y = Math.min(v[i], v[j]);
      const rest = v.filter((_, k) => k !== i && k !== j);
      for (const op of OPS) {
        const r = calc(x, op, y);
        const key = `${x}${op}${y}`;
        if (!r || seen.has(key)) continue;
        seen.add(key);
        out.push({ r, rest: [r, ...rest], op });
      }
    }
  }
  return out;
}

/** Targets that split into factors people know, such as 36 or 45. */
const friendly = (t: number) =>
  t <= 20 || [2, 3, 4, 5, 6, 7, 8, 9].some((d) => t % d === 0 && t / d <= 12);

function round(g: Grade, random: Random): Round | null {
  const numbers = [0, 1, 2, 3].map(() => random.int(2, g.high));
  if (new Set(numbers).size < 3) return null;
  const hits = new Map<number, { n: number; from: Set<number>; plain: boolean }>();
  let all = 0;
  const starts = firsts(numbers);
  starts.forEach((a, k) => {
    for (const b of firsts(a.rest)) {
      for (const c of firsts(b.rest)) {
        all++;
        if (c.r < g.low || c.r > g.top || !friendly(c.r)) continue;
        let h = hits.get(c.r);
        if (!h) {
          h = { n: 0, from: new Set(), plain: false };
          hits.set(c.r, h);
        }
        h.n++;
        h.from.add(k);
        if ([a.op, b.op, c.op].every((o) => o === '+' || o === '*')) h.plain = true;
      }
    }
  });
  const fit = [...hits].filter(([t, h]) => {
    const share = (1000 * h.n) / all;
    return (
      share >= g.share[0] &&
      share <= g.share[1] &&
      h.from.size / starts.length <= g.open &&
      !(g.twist && h.plain) &&
      !numbers.includes(t)
    );
  });
  if (!fit.length) return null;
  const [target] = random.pick(fit);
  return solve(numbers, target) ? { numbers, target } : null;
}

function make(level: Strength, random: Random): string | null {
  const rounds: Round[] = [];
  for (const name of LEVELS[level]) {
    let r: Round | null = null;
    for (let k = 0; k < 20 && !r; k++) {
      r = round(G[name], random);
      if (r && rounds.some((o) => o.target === r!.target)) r = null;
    }
    if (!r) return null;
    rounds.push(r);
  }
  return spell({ rounds });
}

const same = (p: string) =>
  p
    .split(';')
    .map((r) => {
      const [n, t] = r.split('=');
      return `${n
        .split(' ')
        .map(Number)
        .sort((a, b) => a - b)
        .join(' ')}=${t}`;
    })
    .sort()
    .join(';');

await fill('target-number', { make, same });
