import {
  answers,
  bit,
  type Claim,
  count,
  holds,
  spell,
  valid,
} from '../../games/knights-and-knaves/claims';
import type { Random, Strength } from '../../packages/kit/src/api';
import { fill } from './bank';

const EASY = 'kkvvssddmobbnleetc';
const MEDIUM = 'kvssddmobbnlluettxhc';
const HARD = 'kvssddmobbnlluetxqqqqiijhc';

const GLOBAL = 'etxahj';

const PLAN: Record<Strength, { n: number; kinds: string; depth: [number, number]; work: number }> =
  {
    easy: { n: 3, kinds: EASY, depth: [1, 2], work: 0 },
    medium: { n: 4, kinds: MEDIUM, depth: [2, 3], work: 1 },
    hard: { n: 5, kinds: HARD, depth: [3, 4], work: 3 },
  };

function draw(kinds: string, me: number, n: number, r: Random): Claim {
  for (;;) {
    const c = { kind: r.pick(kinds.split('')), a: r.int(0, n - 1), b: r.int(0, n - 1) };
    if (c.kind === 'c') c.a = r.int(0, 2);
    if ('sdbnl'.includes(c.kind) && c.a > c.b) [c.a, c.b] = [c.b, c.a];
    if (valid(c, me, n)) return c;
  }
}

/** The smallest group of statements that settles someone new, repeated until all are known. */
function grade(claims: Claim[], most: number) {
  const n = claims.length;
  // fits[i] has a bit for each assignment consistent with statement i.
  const fits = claims.map((c, i) => {
    let f = 0;
    for (let m = 0; m < 1 << n; m++) if (holds(c, i, m, n) === (bit(m, i) === 1)) f |= 1 << m;
    return f >>> 0;
  });
  const is = (v: number, i: number) => {
    let f = 0;
    for (let m = 0; m < 1 << n; m++) if (bit(m, i) === v) f |= 1 << m;
    return f >>> 0;
  };
  const yes = claims.map((_, i) => is(1, i));
  const no = claims.map((_, i) => is(0, i));
  let world = (n === 5 ? 0xffffffff : (1 << (1 << n)) - 1) >>> 0;
  const groups: number[][][] = [[]];
  for (let g = 1; g < 1 << n; g++) {
    const k = count(g);
    groups[k] ??= [];
    groups[k].push(claims.flatMap((_, i) => (bit(g, i) ? [i] : [])));
  }
  let depth = 0;
  let work = 0;
  while (count(world) > 1) {
    let next = 0;
    for (let k = 1; k <= most && !next; k++) {
      for (const g of groups[k]) {
        let w = world;
        for (const i of g) w = (w & fits[i]) >>> 0;
        for (let i = 0; i < n; i++) {
          if ((world & yes[i]) === 0 || (world & no[i]) === 0) continue;
          if ((w & yes[i]) === 0) next = (world & no[i]) >>> 0;
          else if ((w & no[i]) === 0) next = (world & yes[i]) >>> 0;
          if (next) break;
        }
        if (next) {
          depth = Math.max(depth, k);
          if (k >= 2) work += k - 1;
          break;
        }
      }
    }
    if (!next) return null;
    world = next;
  }
  return { depth, work };
}

function make(level: Strength, r: Random): string | null {
  const { n, kinds, depth, work } = PLAN[level];
  const truth = r.int(1, (1 << n) - 2);
  const claims: Claim[] = [];
  for (let i = 0; i < n; i++) {
    let c = draw(kinds, i, n, r);
    for (let t = 0; t < 30; t++) {
      if (
        holds(c, i, truth, n) === (bit(truth, i) === 1) &&
        !claims.some((o) => o.kind === c.kind) &&
        !(GLOBAL.includes(c.kind) && claims.filter((o) => GLOBAL.includes(o.kind)).length >= 2)
      )
        break;
      c = draw(kinds, i, n, r);
    }
    if (holds(c, i, truth, n) !== (bit(truth, i) === 1)) return null;
    claims.push(c);
  }
  if (claims.filter((o) => GLOBAL.includes(o.kind)).length > 2) return null;
  if (answers(claims).length !== 1) return null;
  // Every statement should matter.
  for (let i = 0; i < n; i++) {
    let others = 0;
    for (let m = 0; m < 1 << n; m++)
      if (claims.every((c, j) => j === i || holds(c, j, m, n) === (bit(m, j) === 1))) others++;
    if (others < 2) return null;
  }
  const g = grade(claims, depth[1]);
  if (!g || g.depth < depth[0] || g.work < work) return null;
  return spell(claims);
}

await fill('knights-and-knaves', { make, same: (p) => p });
