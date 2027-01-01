// Generates the example puzzles of Little Snares for every weekly set.
// `pnpm puzzles little-snares` reports; `--yes` writes games/little-snares/weeks.json.
import { writeFileSync } from 'node:fs';
import type { Random } from 'zolvery';
import {
  caught,
  type Field,
  glide,
  isImp,
  keyOf,
  NEXT,
  type Pos,
  packWay,
  readField,
  SIZE,
  sameAs,
  solve,
  solvedAt,
  type Trace,
  targets,
} from '../../games/little-snares/snare';
import { format, seeded, WRITE } from './trivia/wiki';

const WEEKS: [string, string][] = [
  ['Bog Berries', 'mb'],
  ['Tunnels by the Tarn', '~u'],
  ['Bashful Cloister', 'Sa'],
  ['Under the Mire', 'mu'],
  ['Lily Pad Larder', '~b'],
  ['Shy Shortcuts', 'Su'],
  ['Arches in the Marsh', 'ma'],
  ['Timid Appetites', 'Sb'],
  ['Pantry Passages', 'ub'],
  ['Marsh Crossing', 'm~'],
  ['The Old Cloister', 'ua'],
  ['Muddy Manners', 'Sm'],
  ['Bridges and Berries', 'ba'],
  ['Shy by the Shore', 'S~'],
  ['Moat and Gatehouse', '~a'],
];

const AMOUNT: Record<string, [number, number]> = {
  m: [1, 2],
  '~': [2, 3],
  u: [2, 2],
  b: [1, 2],
  a: [1, 2],
};

interface Grade {
  imps: number;
  least: number;
  most: number;
}
// Three examples for each day of the week, easiest first, then one kept back
// for the computer player. `games/little-snares/week.ts` reads them in this order.
const DAYS = 7;
const TIERS: Grade[][] = [
  [
    { imps: 1, least: 3, most: 3 },
    { imps: 2, least: 3, most: 4 },
  ],
  [{ imps: 2, least: 4, most: 5 }],
  [{ imps: 2, least: 5, most: 8 }],
];
const GRADES: Grade[] = [
  ...TIERS.flatMap((t) => Array.from({ length: DAYS }, (_, d) => t[d % t.length])),
  { imps: 2, least: 4, most: 6 },
];
const TRIES = 24000;

function scatter(extras: string, imps: number, r: Random): string {
  const cells = r.shuffle([...Array(36).keys()]);
  const b = Array<string>(36).fill('.');
  let at = 0;
  const put = (ch: string, n = 1) => {
    for (let i = 0; i < n; i++) b[cells[at++]] = ch;
  };
  put('W');
  put('o', imps);
  put('#', r.int(3, 6));
  let left = imps;
  for (const e of extras) {
    if (e === 'S') {
      // The first puzzle always teaches the ordinary imp.
      const n = imps === 1 ? 0 : 1;
      put('S', n);
      left -= n;
    } else put(e, r.int(...AMOUNT[e]));
  }
  put('I', left);
  return b.join('');
}

const without = (b: string, ch: string, to = '.') => b.split(ch).join(to);

/** Whether removing or swapping a piece changes the answer. */
function matters(b: string, ch: string, len: number): boolean {
  if (!b.includes(ch)) return false;
  const alt = without(b, ch, ch === 'S' ? 'I' : '.');
  const s = solve(readField(alt), undefined, len, 4000);
  if (!s.way || s.way.length !== len) return true;
  if (ch !== 'a') return false;
  // An arch earns its place when a rock there would not do.
  const t = solve(readField(without(b, ch, '#')), undefined, len, 4000);
  return !t.way || t.way.length !== len;
}

/** How many shortest solutions there are, and how likely random play is to win. */
function spread(f: Field, len: number) {
  let layer = new Map<number, { p: Pos; n: number; w: number }>([
    [keyOf(f, f.start), { p: f.start, n: 1, w: 1 }],
  ]);
  const seen = new Set(layer.keys());
  let wins = 0;
  let luck = 0;
  for (let d = 0; d < len; d++) {
    const next = new Map<number, { p: Pos; n: number; w: number }>();
    for (const { p, n, w } of layer.values()) {
      const ts = targets(f, p);
      for (const t of ts) {
        const q = glide(f, p, t);
        if (solvedAt(f, q)) {
          wins += n;
          luck += w / ts.length;
          continue;
        }
        const k = keyOf(f, q);
        const had = next.get(k);
        if (had) {
          had.n += n;
          had.w += w / ts.length;
        } else if (!seen.has(k)) next.set(k, { p: q, n, w: w / ts.length });
      }
    }
    for (const k of next.keys()) seen.add(k);
    layer = next;
  }
  return { wins, luck };
}

interface Found {
  b: string;
  way: number[];
  score: number;
  used: string;
  imps: number;
}

const axis = (a: number, b: number) =>
  Math.floor(a / SIZE) === Math.floor(b / SIZE) ? (b > a ? 1 : 3) : b > a ? 2 : 0;

function judge(b: string, extras: string): Found | null {
  const f = readField(b);
  const imps = f.start.imps.length;
  const s = solve(f, f.start, imps === 1 ? 3 : 8, 3000);
  if (!s.way || s.way.length < 3) return null;
  const len = s.way.length;
  let p = f.start;
  let idle = 0;
  let doubles = 0;
  let turns = 0;
  let repeats = 0;
  let firstCatch = 0;
  let lastCatch = 0;
  let blocks = 0;
  const moved = [0, 0];
  const last = [-1, -1];
  for (let i = 0; i < len; i++) {
    const tr: Trace = { to: 0, runs: [] };
    const q = glide(f, p, s.way[i], tr);
    if (!tr.runs.length) idle++;
    if (tr.runs.length > 1) doubles++;
    for (const r of tr.runs) {
      moved[r.imp]++;
      const d = axis(r.path[0], r.path[1]);
      if (last[r.imp] === d) repeats++;
      else if (last[r.imp] >= 0) turns++;
      last[r.imp] = d;
      const end = r.path[r.path.length - 1];
      const other = q.imps[1 - r.imp];
      if (imps === 2 && end !== tr.to && b[end] === '.' && NEXT[end].includes(other)) blocks++;
    }
    q.imps.forEach((_, k) => {
      if (caught(f, q, k) && !caught(f, p, k)) {
        if (!firstCatch) firstCatch = i + 1;
        lastCatch = i + 1;
      }
    });
    p = q;
  }
  if (idle > (len > 5 ? 1 : 0) || repeats > (len > 5 ? 2 : 1)) return null;
  if (turns < (imps === 1 ? 1 : 2)) return null;
  if (imps === 2 && (firstCatch === 1 || Math.min(...moved) < 2)) return null;
  const used = [...extras].filter((e) => matters(b, e, len));
  // Pieces the solution touches teach better than ones that only close a shortcut.
  let touched = '';
  let q0 = f.start;
  for (const t of s.way) {
    const tr: Trace = { to: 0, runs: [] };
    q0 = glide(f, q0, t, tr);
    for (const r of tr.runs) {
      if (f.shy[r.imp]) touched += 'S';
      for (const c of r.path.slice(1)) touched += b[c];
      const end = r.path[r.path.length - 1];
      const ahead = NEXT[end][axis(r.path[0], r.path[1])];
      if (ahead >= 0 && b[ahead] === '~') touched += '~';
    }
    if (b[t] === '~') touched += '~';
  }
  const shown = used.filter((e) => touched.includes(e)).length;
  if (!used.length) return null;
  const { wins, luck } = spread(f, len);
  if (wins > (imps === 1 ? 3 : 6)) return null;
  let score =
    used.length * 6 + shown * 6 - idle * 2 - repeats * 2.5 - Math.log2(wins) * 1.5 - luck * 150;
  score += Math.min(doubles, 2) + Math.min(blocks, 2) * 1.5 + Math.min(turns, 4) * 0.5;
  if (imps === 2 && lastCatch === firstCatch) score += 1;
  score -= [...b].filter((c) => c !== '.' && !isImp(c)).length * 0.15;
  return { b, way: s.way, score, used: used.join(''), imps };
}

/** Drops extras and spare rocks that change nothing. */
function tidy(b: string, len: number): string {
  let cur = b;
  let rocks = cur.split('#').length - 1;
  for (let i = 0; i < 36; i++) {
    const ch = cur[i];
    if (!'#m~ba'.includes(ch) || (ch === '#' && rocks <= 3)) continue;
    const alt = `${cur.slice(0, i)}.${cur.slice(i + 1)}`;
    const s = solve(readField(alt), undefined, len, 3000);
    if (s.way && s.way.length === len) {
      cur = alt;
      if (ch === '#') rocks--;
    }
  }
  return cur;
}

const show = (b: string) =>
  Array.from({ length: SIZE }, (_, r) => b.slice(r * SIZE, r * SIZE + SIZE)).join('\n');

const out: { name: string; extras: string; puzzles: string[] }[] = [];
const known = new Set<string>();
for (const [name, extras] of WEEKS) {
  const r = await seeded('little-snares', extras);
  const pool: Found[] = [];
  for (let t = 0; t < TRIES; t++) {
    const j = judge(scatter(extras, t % 4 === 0 ? 1 : 2, r), extras);
    if (j && !known.has(sameAs(j.b))) pool.push(j);
  }
  const puzzles: string[] = [];
  const leads: string[] = [];
  for (const [gi, g] of GRADES.entries()) {
    const fit = pool.filter(
      (j) => j.imps === g.imps && j.way.length >= g.least && j.way.length <= g.most,
    );
    // Each day's second puzzle teaches whatever its first left out.
    const lead = gi >= DAYS && gi < 2 * DAYS ? leads[gi - DAYS] : '';
    const rank = (j: Found) =>
      j.score + (lead && [...extras].every((e) => (lead + j.used).includes(e)) ? 6 : 0);
    fit.sort((x, y) => rank(y) - rank(x));
    let best: Found | null = null;
    let from: Found | null = null;
    for (const j of fit.slice(0, 4)) {
      const t = judge(tidy(j.b, j.way.length), extras);
      const c = t && t.used.length >= j.used.length ? t : j;
      if (!best || rank(c) > rank(best)) [best, from] = [c, j];
    }
    if (!best || !from) throw new Error(`No puzzle ${gi} for ${name}`);
    leads.push(best.used);
    known.add(sameAs(best.b));
    pool.splice(pool.indexOf(from), 1);
    puzzles.push(`${best.b} ${packWay(best.way)}`);
    console.log(
      `${name} #${gi} len ${best.way.length} uses ${best.used} of ${fit.length}\n${show(best.b)}`,
    );
  }
  out.push({ name, extras, puzzles });
}
const file = 'games/little-snares/weeks.json';
if (WRITE) {
  writeFileSync(file, `${JSON.stringify(out, null, 2)}\n`);
  format(file);
  console.log(`Wrote ${file}`);
} else console.log(`Dry run. Add --yes to write ${file}`);
