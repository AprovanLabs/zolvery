// Generates Who Found Biscuit cases: grows a park, scatters witnesses through
// it, adds true statements until one arrangement fits, trims spare ones, and
// keeps cases a person can reason through one step at a time. New cases go
// after those of the first bank, which stay where they are.
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import {
  generate,
  grid,
  growPatch,
  linkCells,
  placeNames,
  type Random,
  type Strength,
} from 'zolvery';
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
import { FIRST_BANK } from '../../games/who-found-biscuit/daily';
import { ground, PARKS, packPark } from '../../games/who-found-biscuit/parks';
import { fill } from './bank';

type Range = [number, number];

/** The shape of the parks grown for a level. */
interface Plan {
  rows: Range;
  places: Range;
  loops: Range;
  deadEnds: Range;
  crossroads: Range;
  /** Longest walk allowed, as a least and a most. */
  far: Range;
  benches: Range;
}

interface Level {
  plan: Plan;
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
    plan: {
      rows: [2, 3],
      places: [5, 6],
      loops: [0, 1],
      deadEnds: [1, 3],
      crossroads: [0, 2],
      far: [3, 5],
      benches: [2, 3],
    },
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
    plan: {
      rows: [3, 3],
      places: [7, 7],
      loops: [1, 1],
      deadEnds: [1, 3],
      crossroads: [1, 3],
      far: [4, 5],
      benches: [2, 3],
    },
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
    plan: {
      rows: [3, 4],
      places: [8, 9],
      loops: [1, 3],
      deadEnds: [1, 3],
      crossroads: [2, 4],
      far: [4, 6],
      benches: [3, 4],
    },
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

// Parks

const within = (n: number, [lo, hi]: Range) => n >= lo && n <= hi;
const roll = (random: Random, [lo, hi]: Range) => random.int(lo, hi);

/** Kinds of park: the places they draw from, their scenery, and words for their names. */
const THEMES = [
  {
    kinds: 'abcfgklmrs',
    scene: '*',
    heads:
      'Iris Laurel Myrtle Wisteria Primrose Lilac Daisy Violet Poppy Tulip Crocus Bluebell Peony Aster',
    tails: 'Court, Gardens, Walk, Square, Green, Terrace',
  },
  {
    kinds: 'cghloswtbk',
    scene: '*',
    heads:
      'Alder Birch Hazel Rowan Aspen Beech Pine Yew Maple Chestnut Sycamore Bracken Fern Mossy Acorn',
    tails: 'Hollow, Wood, End, Rise, Dell, Grove, Chase',
  },
  {
    kinds: 'dkptbclsh',
    scene: '~',
    heads:
      'Gannet Tern Plover Driftwood Cockle Sandpiper Oyster Curlew Whelk Winkle Spindrift Puffin',
    tails: 'Point, Cove, Sands, Strand, Shore, Bay',
  },
  {
    kinds: 'pglwobckfs',
    scene: '~',
    heads:
      'Willow Kingfisher Mallard Heron Reed Moorhen Lily Osprey Teal Sedge Rush Dipper Wagtail',
    tails: 'Pond, Mere, Reach, Bend, Brook, Weir',
  },
  {
    kinds: 'htwlocsbkm',
    scene: '*',
    heads: 'Skylark Thrift Gorse Kite Lapwing Barley Clover Yarrow Sorrel Teasel Hare Mallow',
    tails: 'Down, Heath, Fields, Common, Meadow, Lea',
  },
];

/** Names given lately, so that neighbors in the bank differ. */
const recent: string[] = [];
const DRAWN = PARKS.map((p) => p.name);
/** Layouts used lately. A small grid holds only so many, so older ones may return. */
const shapes: string[] = [];

/** One text for a layout and its mirror image. */
function shapeOf(map: string[]) {
  const plain = map.join('/').toLowerCase().replace(/[a-z]/g, 'o').replace(/[~*]/g, ' ');
  const mirror = plain
    .split('/')
    .map((r) => [...r].reverse().join(''))
    .join('/');
  return [plain, mirror].sort()[0];
}
const DRAWN_SHAPES = new Set(PARKS.map((p) => shapeOf(p.map)));

function growPark(plan: Plan, random: Random): string | null {
  const size = roll(random, plan.places);
  const rows = Math.max(roll(random, plan.rows), Math.ceil(size / 3));
  const g = grid(rows, 3);
  const theme = random.pick(THEMES);
  const cells = growPatch(random, g, random.pick(g.cells), size, { rough: 0.8 }).sort(
    (a, b) => a - b,
  );
  // Every row and column holds a place.
  for (let r = 0; r < rows; r++) if (!cells.some((i) => g.row(i) === r)) return null;
  for (let c = 0; c < 3; c++) if (!cells.some((i) => g.col(i) === c)) return null;
  const loops = roll(random, plan.loops);
  const links = linkCells(random, g, cells, { loops, most: 4 });
  if (!links || links.length !== size - 1 + loops) return null;

  const map = Array.from({ length: rows * 2 - 1 }, () => [...'     ']);
  const put = (i: number, ch: string) => {
    map[g.row(i) * 2][g.col(i) * 2] = ch;
  };
  for (const [a, b] of links) {
    const [i, j] = a < b ? [a, b] : [b, a];
    if (j === i + 1) map[g.row(i) * 2][g.col(i) * 2 + 1] = '-';
    else map[g.row(i) * 2 + 1][g.col(i) * 2] = '|';
  }

  // Scenery fills a gap beside the paths, and a pier stands next to water.
  const empty = g.cells.filter((i) => !cells.includes(i));
  const touching = (i: number) => g.neighbors(i).filter((j) => cells.includes(j)).length;
  const gaps = random.shuffle(empty).sort((a, b) => touching(b) - touching(a));
  const scene = gaps.length && (theme.scene === '~' || random.next() < 0.5) ? gaps[0] : -1;
  if (scene >= 0) put(scene, theme.scene);

  const exits = (i: number) => links.filter((l) => l.includes(i)).length;
  const kinds = new Map<number, string>();
  let pool = random.shuffle([...theme.kinds]);
  if (pool.includes('p')) {
    pool = pool.filter((k) => k !== 'p');
    const shore = cells.filter((i) =>
      scene >= 0 ? g.neighbors(scene).includes(i) : g.row(i) === 0 && exits(i) <= 2,
    );
    if (shore.length) kinds.set(random.pick(shore), 'p');
  }
  // The lawn likes the middle, and the hill the north.
  const claim = (k: string, score: (i: number) => number) => {
    if (!pool.includes(k) || random.next() < 0.3) return;
    const free = random.shuffle(cells.filter((i) => !kinds.has(i)));
    free.sort((a, b) => score(b) - score(a));
    kinds.set(free[0], k);
    pool = pool.filter((x) => x !== k);
  };
  claim('l', exits);
  claim('h', (i) => -g.row(i));
  const benches = new Set(random.shuffle(cells).slice(0, roll(random, plan.benches)));
  for (const i of cells) {
    const k = kinds.get(i) ?? pool.pop()!;
    put(i, benches.has(i) ? k.toUpperCase() : k);
  }

  const lines = map.map((r) => r.join(''));
  const shape = shapeOf(lines);
  if (DRAWN_SHAPES.has(shape) || shapes.includes(shape)) return null;
  const draft = ground(packPark({ name: 'Draft', map: lines }));
  if (!within(draft.exits.filter((e) => e === 1).length, plan.deadEnds)) return null;
  if (!within(draft.exits.filter((e) => e >= 3).length, plan.crossroads)) return null;
  if (!within(Math.max(...draft.far.flat()), plan.far)) return null;
  const [name] = placeNames(random, 1, {
    heads: random.shuffle(theme.heads.split(' ')),
    tails: theme.tails.split(', ').map((t) => ` ${t}`),
    longest: 16,
    taken: [...DRAWN, ...recent],
  });
  if (name.length > 16 || /\d/.test(name)) return null;
  return packPark({ name, map: lines });
}

/** Tries at a case in one park before growing another. */
const PATIENCE = 400;
let current: string | null = null;
let grownFor: Plan | null = null;
let tries = 0;

function parkFor(plan: Plan, random: Random): string {
  if (!current || grownFor !== plan || ++tries > PATIENCE) {
    grownFor = plan;
    tries = 0;
    current = generate<string | null>(random, {
      tries: 5000,
      make: (r) => growPark(plan, r),
      fallback: null,
    });
    if (!current) throw new Error('No park fits');
  }
  return current;
}

function settle(park: string) {
  const [name, map] = park.split(':');
  recent.push(name.replaceAll('_', ' '));
  if (recent.length > 150) recent.shift();
  shapes.push(shapeOf(map.replaceAll('.', ' ').split('/')));
  if (shapes.length > 30) shapes.shift();
  current = null;
}

function make(name: Strength, random: Random): string | null {
  const level = LEVELS[name];
  const park = parkFor(level.plan, random);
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
  settle(park);
  return write(c);
}

const file = resolve('games/who-found-biscuit/puzzles.txt');
const readBank = () =>
  readFileSync(file, 'utf8')
    .trim()
    .split(/\n\s*\n/)
    .map((g) => g.trim().split('\n'));
const levels: Strength[] = ['easy', 'medium', 'hard'];
// Cases added by an earlier run are made again, so a rerun writes the same bank.
const kept = readBank().map((g, i) => g.slice(0, FIRST_BANK[levels[i]]));
if (kept.some((g, i) => g.length < FIRST_BANK[levels[i]] || g.some((c) => c.includes(':'))))
  throw new Error('The first bank of cases is missing');

await fill('who-found-biscuit', {
  make,
  same: (p) => {
    const [park, , ...rest] = p.split(' ');
    return [park, ...rest].join(' ');
  },
});

if (process.argv.includes('--yes') && !process.argv.includes('--count')) {
  const added = readBank();
  writeFileSync(file, `${kept.map((g, i) => [...g, ...added[i]].join('\n')).join('\n\n')}\n`);
  console.log('Kept the first bank ahead of the new cases');
}
