// Makes Which Pips puzzles. The same seed and difficulty give the same puzzle.
import { onlySolution, type Random, type Strength } from 'zolvery';
import {
  clear,
  counted,
  DICE,
  fitting,
  HOW,
  type How,
  RULES,
  type Rule,
  score,
  scoreBy,
  WHICH,
} from './grammar';

const LEVELS: Record<Strength, { least: number; most: number; pool: number; sharp: number }> = {
  easy: { least: 4, most: 5, pool: 60, sharp: 0.8 },
  medium: { least: 5, most: 6, pool: 60, sharp: 0.6 },
  hard: { least: 5, most: 6, pool: 80, sharp: 0.5 },
};

type Row = number[];
type Reader = (d: Row) => number;

const sum = (d: readonly number[]) => d.reduce((a, b) => a + b, 0);

/** Readings outside the grammar that a player might try. Examples rule them out too. */
const SHADOWS: Reader[] = [
  sum,
  (d) => Math.max(...d),
  (d) => Math.min(...d),
  (d) => Math.max(...d) - Math.min(...d),
  (d) => new Set(d).size,
  (d) => DICE - new Set(d).size,
  (d) => Math.max(...d.map((v) => d.filter((x) => x === v).length)),
  ...[0, 1, 2, 3, 4].map(
    (k): Reader =>
      (d) =>
        d[k],
  ),
  ...[
    (v: number) => v >= 3,
    (v: number) => v <= 4,
    (v: number) => v === 2 || v === 3,
    (v: number) => v === 4 || v === 5,
  ].flatMap((f): Reader[] => [(d) => sum(d.filter(f)), (d) => d.filter(f).length]),
  // The pips around a middle pip.
  (d) => sum(d.map((v) => (v % 2 ? v - 1 : 0))),
];

const READERS: Reader[] = RULES.map((r) => (d) => score(r, d));

interface Candidate {
  dice: Row;
  key: string;
  score: number;
  n: number;
  seen: number[];
}

function throwRow(random: Random, rule: Rule): Row {
  const d = Array.from({ length: DICE }, () => random.die());
  // Single faces and matches need a few more repeats than chance gives.
  const face = /^f(\d)$/.exec(rule.which.id);
  if (face) {
    if (random.next() < 0.8) {
      const n = random.int(1, 3);
      for (const k of random.shuffle([0, 1, 2, 3, 4]).slice(0, n)) d[k] = Number(face[1]);
    }
    return d;
  }
  if ((rule.which.id === 'pair' || rule.which.id === 'twin') && random.next() < 0.5) {
    const k = random.int(0, 3);
    d[k + 1] = d[k];
  }
  const by = rule.which.id === 'by-one' ? 1 : rule.which.id === 'by-six' ? 6 : 0;
  if (by && !d.includes(by)) d[random.int(0, 4)] = by;
  return d;
}

function candidates(random: Random, rule: Rule, size: number, used: Set<string>): Candidate[] {
  const out: Candidate[] = [];
  const me = RULES.indexOf(rule);
  for (let t = 0; t < size * 6 && out.length < size; t++) {
    const dice = throwRow(random, rule);
    const key = dice.join('');
    if (used.has(key) || !clear(rule.which, dice)) continue;
    if (dice.some((v) => dice.filter((x) => x === v).length > 3)) continue;
    used.add(key);
    const seen: number[] = [];
    for (const x of WHICH) {
      const faces = dice.filter((_, i) => x.pick(dice, i));
      for (const how of Object.keys(HOW) as How[]) {
        const r = RULES[seen.length];
        if (r && r.which === x && r.how === how) seen.push(scoreBy(how, faces));
      }
    }
    for (const s of SHADOWS) seen.push(s(dice));
    out.push({
      dice,
      key,
      score: seen[me],
      n: counted(rule.which, dice).filter(Boolean).length,
      seen,
    });
  }
  return out;
}

const agree = (c: Candidate, k: number) => c.seen[k] === c.score;

/** Tries once to make a puzzle hiding `rule`. */
export function makeFor(rule: Rule, level: Strength, random: Random): string | null {
  const o = LEVELS[level];
  const me = RULES.indexOf(rule);
  const used = new Set<string>();
  const pool = candidates(random, rule, o.pool, used);
  if (pool.length < o.pool / 2) return null;
  const all = pool[0].seen.map((_, k) => k).filter((k) => k !== me);
  let rivals = all;
  const shown: Candidate[] = [];
  const take = (c: Candidate) => {
    shown.push(c);
    pool.splice(pool.indexOf(c), 1);
    rivals = rivals.filter((k) => agree(c, k));
  };

  const opening = pool.filter(
    (c) => c.score > 0 && c.n >= (rule.which.same || rule.how === 'count' ? 1 : 2) && c.n < DICE,
  );
  if (!opening.length) return null;
  take(random.pick(opening));

  while (shown.length < o.least || rivals.length) {
    if (shown.length >= o.most) return null;
    const scores = shown.map((c) => c.score);
    const zeros = scores.filter((s) => !s).length;
    let best: Candidate | null = null;
    let top = -Infinity;
    for (const c of pool) {
      if (!c.score && zeros) continue;
      if (c.n === DICE) continue;
      let cut = 0;
      for (const k of rivals) if (!agree(c, k)) cut++;
      if (rivals.length && !cut && shown.length >= o.least) continue;
      const fresh = scores.includes(c.score) ? 0 : 1;
      const repeats = scores.filter((s) => s === c.score).length;
      const gain = rivals.length ? cut / rivals.length : 0;
      const v =
        gain * (shown.length >= o.least - 1 ? 2 : o.sharp) +
        fresh * 0.3 -
        repeats * 0.3 -
        (c.score ? 0 : 0.25) +
        random.next() * 0.4;
      if (v > top) {
        top = v;
        best = c;
      }
    }
    if (!best) return null;
    take(best);
  }

  const scores = shown.map((c) => c.score);
  if (new Set(scores).size < (rule.how === 'add' ? 4 : 3)) return null;
  if (!rule.which.fixed && new Set(shown.map((c) => c.n)).size < 2) return null;

  // Rules that fit all but one example are the likeliest mistakes.
  const near = all.filter(
    (k) => k < READERS.length && shown.filter((c) => agree(c, k)).length >= shown.length - 1,
  );
  const tests: Candidate[] = [];
  const left = pool.concat(candidates(random, rule, 30, used));
  for (let t = 0; t < 3; t++) {
    let best: Candidate | null = null;
    let top = -Infinity;
    for (const c of left) {
      if (!c.score || c.n === DICE || tests.includes(c)) continue;
      if (tests.some((x) => x.score === c.score)) continue;
      let split = 0;
      for (const k of near) if (!agree(c, k)) split++;
      const v =
        (near.length ? split / near.length : 0) +
        random.next() * 0.6 +
        (c.n > 1 ? 0.3 : 0) +
        (scores.includes(c.score) ? 0 : 0.2);
      if (v > top) {
        top = v;
        best = c;
      }
    }
    if (!best) return null;
    tests.push(best);
  }

  const only = onlySolution(fitting(shown));
  if (only !== rule) return null;
  const line = (list: Candidate[]) => list.map((c) => c.key).join(' ');
  return `${line(shown)} / ${line(tests)} = ${rule.id}`;
}

/** One try at a puzzle of this difficulty. Null when the try came to nothing. */
export function make(level: Strength, random: Random): string | null {
  // Choose the dice first, so that kinds of dice with many ways to score are no commoner.
  const rules = RULES.filter((r) => r.level === level);
  const kinds = [...new Set(rules.map((r) => r.which))];
  const kind = random.pick(kinds);
  return makeFor(random.pick(rules.filter((r) => r.which === kind)), level, random);
}

function seeded(seed: string): Random {
  let h = 2166136261;
  for (let i = 0; i < seed.length; i++) h = Math.imul(h ^ seed.charCodeAt(i), 16777619);
  const next = () => {
    h = (h + 0x6d2b79f5) | 0;
    let t = Math.imul(h ^ (h >>> 15), 1 | h);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const int = (a: number, b: number) => a + Math.floor(next() * (b - a + 1));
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

/** The puzzle for a seed and difficulty, as one line of text. */
export function generate(seed: string, level: Strength): string {
  const random = seeded(`${level}:${seed}`);
  for (let i = 0; i < 200; i++) {
    const p = make(level, random);
    if (p) return p;
  }
  throw new Error(`No ${level} puzzle for ${seed}`);
}
