// Generates Who Found Biscuit cases: scatters witnesses through a park, adds
// true statements until one arrangement fits, trims spare ones, and keeps
// cases a person can reason through one step at a time.
import type { Random, Strength } from 'zolvery';
import {
  ALL_SAYS,
  answers,
  type Case,
  fits,
  NAMES,
  nearest,
  people,
  RULES,
  type Says,
  type Statement,
  write,
} from '../../games/who-found-biscuit/case';
import { ground } from '../../games/who-found-biscuit/parks';
import { fill } from './bank';

interface Level {
  parks: [number, number];
  groups: number[][];
  said: [number, number];
  kinds: number;
  /** Most statements that need a look ahead. */
  looks: [number, number];
  /** How many witnesses the opening statements may pin down at once. */
  opening: [number, number];
  /** Chance of keeping a statement that narrows things a lot. */
  sharp: number;
  weight: Partial<Record<Says, number>>;
}

const LEVELS: Record<Strength, Level> = {
  easy: {
    parks: [0, 7],
    groups: [
      [2, 1, 1],
      [2, 1, 1],
      [1, 1, 1, 1],
    ],
    said: [4, 5],
    kinds: 4,
    looks: [0, 0],
    opening: [1, 4],
    sharp: 0.45,
    weight: {
      at: 3,
      notAt: 1,
      either: 2,
      alone: 3,
      company: 3,
      bench: 2,
      noBench: 1,
      deadEnd: 2.5,
      beside: 2,
      fromDog: 2.5,
      with: 2.5,
      next: 1.6,
      north: 1,
      south: 1,
      east: 1,
      west: 1,
      closer: 1,
    },
  },
  medium: {
    parks: [8, 15],
    groups: [
      [2, 1, 1, 1],
      [2, 2, 1],
      [2, 2, 1],
      [3, 1, 1],
    ],
    said: [5, 7],
    kinds: 4,
    looks: [0, 1],
    opening: [0, 3],
    sharp: 0.3,
    weight: {
      notAt: 1,
      either: 1.2,
      alone: 2,
      company: 2,
      bench: 1.5,
      noBench: 1,
      deadEnd: 2.5,
      crossroads: 3,
      beside: 1.5,
      fromDog: 1.8,
      with: 1.5,
      apart: 0.6,
      next: 1.6,
      twoAway: 1,
      north: 1,
      south: 1,
      east: 1,
      west: 1,
      closer: 1,
      farther: 1,
      level: 1.2,
    },
  },
  hard: {
    parks: [16, 23],
    groups: [
      [2, 2, 1, 1],
      [2, 1, 1, 1, 1],
      [3, 2, 1],
      [2, 2, 1, 1],
    ],
    said: [6, 9],
    kinds: 5,
    looks: [1, 4],
    opening: [0, 2],
    sharp: 0.2,
    weight: {
      notAt: 1,
      either: 0.8,
      alone: 1.5,
      company: 1.5,
      bench: 1,
      noBench: 1,
      deadEnd: 2,
      crossroads: 3,
      beside: 1.2,
      fromDog: 1.5,
      with: 1,
      apart: 0.7,
      next: 1.6,
      twoAway: 1.2,
      north: 1.2,
      south: 1.2,
      east: 1.2,
      west: 1.2,
      closer: 1,
      farther: 1.2,
      level: 1.2,
      nearer: 2.5,
    },
  },
};

const family = (k: Says) =>
  ['north', 'south', 'east', 'west'].includes(k)
    ? 'compass'
    : ['closer', 'farther'].includes(k)
      ? 'closer'
      : ['alone', 'company'].includes(k)
        ? 'alone'
        : ['bench', 'noBench'].includes(k)
          ? 'bench'
          : ['deadEnd', 'crossroads'].includes(k)
            ? 'exits'
            : k;

function worlds(counts: number[], n: number): number[][] {
  const out: number[][] = [];
  const left = counts.slice();
  const at: number[] = [];
  const go = (i: number) => {
    if (i === n) {
      out.push(at.slice());
      return;
    }
    for (let x = 0; x < left.length; x++) {
      if (!left[x]) continue;
      left[x]--;
      at[i] = x;
      go(i + 1);
      left[x]++;
    }
  };
  go(0);
  return out;
}

function truths(c: Case, at: number[], level: Level, random: Random): Statement[] {
  const g = ground(c.park);
  const out: Statement[] = [];
  const spots = c.counts.flatMap((k, i) => (k ? [i] : []));
  const all = c.counts.map((_, i) => i);
  for (const says of ALL_SAYS) {
    if (!level.weight[says]) continue;
    at.forEach((x, by) => {
      const add = (...of: number[]) => {
        const s = { by, says, of };
        if (fits(c, s, at)) out.push(s);
      };
      const args = RULES[says].args.join('');
      if (args === '') add();
      else if (args === 'd') {
        if (g.far[x][c.dog] <= 3) add(g.far[x][c.dog]);
      } else if (args === 'p') {
        const pool = (says === 'beside' ? all.filter((p) => p !== c.dog) : spots).filter((p) =>
          fits(c, { by, says, of: [p] }, at),
        );
        if (pool.length) add(random.pick(pool));
      } else if (args === 'pp') {
        const other = random.pick(spots.filter((p) => p !== x));
        add(...random.shuffle([x, other]));
      } else if (args === 'w') {
        for (let o = 0; o < at.length; o++) if (o !== by) add(o);
      } else {
        const [o, p] = random.shuffle(at.map((_, i) => i).filter((i) => i !== by));
        add(o, p);
        add(p, o);
      }
    });
  }
  return out;
}

// Reasoning as a person does, over the set of places each witness could be in.
const bits = (m: number) => {
  let k = 0;
  for (; m; m &= m - 1) k++;
  return k;
};

function reasoner(c: Case) {
  const g = ground(c.park);
  const spots = c.counts.flatMap((k, i) => (k ? [i] : []));
  const full = spots.reduce((m, x) => m | (1 << x), 0);
  const rules = c.said.map((s) => ({ s, who: people(s), r: RULES[s.says] }));
  const list = (m: number) => spots.filter((x) => m & (1 << x));

  const narrow = (d: number[]): boolean => {
    let moved = true;
    const set = (i: number, m: number) => {
      if (m !== d[i]) {
        d[i] = m;
        moved = true;
      }
    };
    while (moved) {
      moved = false;
      for (const { s, who, r } of rules) {
        const [a, b, e] = who;
        let ma = 0;
        let mb = 0;
        let me = 0;
        for (const x of list(d[a]))
          for (const y of b === undefined ? [-1] : list(d[b])) {
            if (y === x && c.counts[x] < 2) continue;
            for (const z of e === undefined ? [-1] : list(d[e])) {
              if ((z === x && c.counts[x] < 2) || (z >= 0 && z === y && c.counts[y] < 2)) continue;
              if (z === x && z === y && c.counts[x] < 3) continue;
              if (!r.holds(c, g, x, y, z, s.of)) continue;
              ma |= 1 << x;
              if (y >= 0) mb |= 1 << y;
              if (z >= 0) me |= 1 << z;
            }
          }
        if (!ma) return false;
        set(a, ma);
        if (b !== undefined) set(b, mb);
        if (e !== undefined) set(e, me);
      }
      for (const x of spots) {
        const bit = 1 << x;
        const sure = d.filter((m) => m === bit).length;
        const maybe = d.filter((m) => m & bit).length;
        if (sure > c.counts[x] || maybe < c.counts[x]) return false;
        d.forEach((m, i) => {
          if (m === bit || !(m & bit)) return;
          if (sure === c.counts[x]) set(i, m & ~bit);
          else if (maybe === c.counts[x]) set(i, bit);
        });
        if (d.some((m) => !m)) return false;
      }
    }
    return true;
  };
  const start = () => c.cast.map(() => full);
  return { narrow, start, list };
}

/** How a person gets through: witnesses placed at once, and guesses checked. Null if it stalls. */
function grade(c: Case, most: number) {
  const { narrow, start, list } = reasoner(c);
  const d = start();
  if (!narrow(d)) return null;
  const opening = d.filter((m) => bits(m) === 1).length;
  let looks = 0;
  while (d.some((m) => bits(m) > 1)) {
    if (++looks > most) return null;
    // Suppose one witness stood in one place and see that it falls apart.
    let found = false;
    const order = d.map((_, i) => i).sort((i, j) => bits(d[i]) - bits(d[j]));
    for (const i of order) {
      if (bits(d[i]) < 2 || bits(d[i]) > 3) continue;
      for (const x of list(d[i])) {
        const t = d.slice();
        t[i] = 1 << x;
        if (!narrow(t)) {
          d[i] &= ~(1 << x);
          found = true;
          break;
        }
      }
      if (found) break;
    }
    if (!found || !narrow(d)) return null;
  }
  return { opening, looks };
}

let turn = 0;

function make(name: Strength, random: Random): string | null {
  const level = LEVELS[name];
  const park = level.parks[0] + (turn % (level.parks[1] - level.parks[0] + 1));
  const g = ground(park);
  const groups = random.pick(level.groups);
  const n = groups.reduce((a, b) => a + b, 0);
  const order = random.shuffle(g.places.map((_, i) => i));
  const counts = g.places.map(() => 0);
  groups.forEach((k, i) => {
    counts[order[i + 1]] = k;
  });
  const c: Case = {
    park,
    cast: random
      .shuffle(NAMES.map((_, i) => i))
      .slice(0, n)
      .sort((a, b) => a - b),
    dog: order[0],
    counts,
    said: [],
  };
  const spot = nearest(c);
  if (spot < 0) return null;
  let open = worlds(counts, n);
  const at = random.pick(open);
  const hero = at.indexOf(spot);

  let pool = truths(c, at, level, random);
  const used: Record<string, number> = {};
  const spoke = at.map(() => 0);
  const pairs = new Set<string>();
  const key = (s: Statement) => people(s).slice().sort().join();
  while (open.length > 1) {
    if (c.said.length > level.said[1]) return null;
    let pick: Statement | null = null;
    let kept: number[][] = [];
    let top = 0;
    for (const s of pool.length > 60 ? random.shuffle(pool).slice(0, 60) : pool) {
      const f = family(s.says);
      if ((used[f] ?? 0) >= (f === 'compass' || (f === 'next' && name !== 'easy') ? 2 : 1))
        continue;
      if (spoke[s.by] >= 2) continue;
      const who = people(s);
      if (who.length > 1 && pairs.has(key(s))) continue;
      if (who.length === 1 && pairs.has(`${s.by}`)) continue;
      // The finder should take some working out.
      if (s.by === hero && (s.says === 'at' || (s.says === 'fromDog' && name !== 'easy'))) continue;
      const left = open.filter((w) => fits(c, s, w));
      const share = left.length / open.length;
      if (share > 0.9) continue;
      const want = 0.75 - level.sharp * 0.5;
      const fit = 1 / (0.08 + Math.abs(share - want));
      const score = fit * level.weight[s.says]! * (spoke[s.by] ? 0.4 : 1) * (0.3 + random.next());
      if (score > top) [top, pick, kept] = [score, s, left];
    }
    if (!pick) return null;
    c.said.push(pick);
    open = kept;
    const f = family(pick.says);
    used[f] = (used[f] ?? 0) + 1;
    spoke[pick.by]++;
    pairs.add(key(pick));
    pool = pool.filter((s) => s !== pick);
  }
  // Drop statements nothing depends on.
  for (const s of random.shuffle(c.said)) {
    // Gentle cases keep a spare statement to lean on.
    if (name !== 'hard' && c.said.length <= level.said[0]) break;
    const less = { ...c, said: c.said.filter((t) => t !== s) };
    if (answers(less).length === 1) c.said = less.said;
  }
  if (c.said.length < level.said[0] || c.said.length > level.said[1]) return null;
  if (new Set(c.said.map((s) => family(s.says))).size < level.kinds) return null;
  const voices = new Set(c.said.map((s) => s.by)).size;
  if (voices < Math.min(n - 1, c.said.length - 1)) return null;
  const how = grade(c, level.looks[1]);
  if (!how || how.looks < level.looks[0]) return null;
  if (how.opening < level.opening[0] || how.opening > level.opening[1]) return null;
  c.said.sort((a, b) => a.by - b.by);
  turn++;
  return write(c);
}

await fill('who-found-biscuit', {
  make,
  same: (p) => {
    const [park, , ...rest] = p.split(' ');
    return [park, ...rest].join(' ');
  },
});
