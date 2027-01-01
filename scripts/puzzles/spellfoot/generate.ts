// Grows Spellfoot valleys: ponds first, then a planted route of everyday
// words, then more words to fill the land. Shortcuts are weeded out.
import { generate, type Random } from 'zolvery';
import {
  distances,
  endOf,
  isTop,
  LONGEST,
  NEAR,
  type Path,
  POND,
  SHORTEST,
  TALL,
  valley,
  WIDE,
} from '../../../games/spellfoot/valley';
import { type PondPlan, type Ponds, ponds } from './ponds';

export interface Grade {
  par: number;
  ponds: PondPlan;
  /** Lengths of the words planted on the route. */
  lengths: number[];
  /** Fewest everyday words out of each stop on the route. */
  exits: number;
  /** Fewest different first landings that keep par. */
  openings: number;
  /** Most different first landings that keep par. */
  widest: number;
  /** Average words a casual walker needs, beyond par. */
  slack: readonly [number, number];
}

export interface Grown {
  letters: string;
  start: number;
  route: Path[];
  /** The next landing toward the top from each square, or -1. */
  guide: number[];
  /** What playtesting found. */
  report: Report;
}

export interface Report {
  /** Fewest everyday words out of any stop on the route. */
  exits: number;
  openings: number;
  /** Average words taken by a walker who plays any word that climbs. */
  casual: number;
  /** Average words taken by a walker who plays the highest of four words noticed. */
  greedy: number;
  /** Share of reachable squares with no way up in everyday words. */
  stranded: number;
}

interface Found {
  path: Path;
  word: string;
  /** Whether it is an everyday word. */
  common: boolean;
}

interface Node {
  next: (Node | undefined)[];
  word: string;
  common: boolean;
}

/** Every accepted word in a tree for fast search, and the everyday ones to plant. */
export interface Stock {
  root: Node;
  /** Words worth building a route from, by length. */
  plant: Record<number, string[]>;
  fine(word: string): boolean;
}

const node = (): Node => ({ next: [], word: '', common: false });

export function stock(
  words: readonly string[],
  more: readonly string[],
  dull: ReadonlySet<string>,
): Stock {
  const root = node();
  const add = (w: string, common: boolean) => {
    let n = root;
    for (let k = 0; k < w.length; k++) {
      const c = w.charCodeAt(k) - 97;
      n.next[c] ??= node();
      n = n.next[c]!;
    }
    n.word = w;
    n.common = common;
  };
  for (const w of more) add(w, false);
  for (const w of words) add(w, true);
  const fine = (w: string) => !dull.has(w) && !/[jqxz]/.test(w);
  const plant: Record<number, string[]> = {};
  for (let n = SHORTEST; n <= LONGEST; n++)
    plant[n] = words.filter((w) => w.length === n && fine(w));
  return { root, plant, fine };
}

const VOWELS = 'aeiou';
const FILL = 'eeeeaaaaiiiooonnnrrrtttlllsssddccuuggmmpphhbfwy';
const vowel = (c: string) => c !== '' && VOWELS.includes(c);

function filler(cells: string[], i: number, random: Random) {
  const around = NEAR[i].map((j) => cells[j]).filter((c) => c && c !== POND);
  const v = around.filter(vowel).length;
  const pool = v === 0 ? 'aaeeio' : v > around.length / 2 ? 'nnrrttllssdcm' : FILL;
  return pool[random.int(0, pool.length - 1)];
}

/** A walk of `n` squares from one of `starts` that ends where `ends` allows. */
function walk(
  cells: string[],
  starts: number[],
  n: number,
  ends: (i: number) => boolean,
  random: Random,
): Path | null {
  const path: Path = [];
  let left = 400;
  const go = (i: number): boolean => {
    if (--left < 0 || cells[i] === POND || path.includes(i)) return false;
    path.push(i);
    if (path.length === n ? ends(i) : random.shuffle(NEAR[i]).some(go)) return true;
    path.pop();
    return false;
  };
  return random.shuffle(starts).some(go) ? path : null;
}

/** Lays `word` along squares that are free or already match. */
function lay(cells: string[], starts: number[], word: string, random: Random, level: boolean) {
  let best: Path | null = null;
  let most = -Infinity;
  let left = 120;
  const path: Path = [];
  const go = (i: number, shared: number) => {
    if (--left < 0) return;
    const c = cells[i];
    if ((c && c !== word[path.length]) || path.includes(i)) return;
    path.push(i);
    const s = shared + (c ? 1 : 0);
    if (path.length === word.length) {
      const rise = valley.row(path[0]) - valley.row(i);
      const v =
        (s === 1 || s === 2 ? 3 : s === 0 ? 2 : 0) -
        (level ? Math.max(0, rise - 1) * 2 : 0) +
        random.next() * 2;
      if (s < word.length - 1 && v > most) [best, most] = [path.slice(), v];
    } else for (const j of random.shuffle(NEAR[i])) go(j, s);
    path.pop();
  };
  for (const i of starts) go(i, 0);
  return best as Path | null;
}

const put = (cells: string[], path: Path, word: string) => {
  path.forEach((i, k) => {
    cells[i] = word[k];
  });
};

function plantRoute(
  cells: string[],
  land: Ponds,
  start: number,
  g: Grade,
  s: Stock,
  fresh: (w: string) => boolean,
  random: Random,
): Path[] | null {
  const route: Path[] = [];
  const total = land.climb[start];
  let at = start;
  for (let k = 0; k < g.par; k++) {
    const n = random.pick(g.lengths);
    const goal = Math.round(total * (1 - (k + 1) / g.par));
    const here = land.climb[at];
    const ends =
      k === g.par - 1
        ? isTop
        : (i: number) =>
            !isTop(i) && land.climb[i] < here && Math.abs(land.climb[i] - Math.max(1, goal)) <= 1;
    const path = walk(cells, NEAR[at], n, ends, random);
    if (!path) return null;
    const fits = s.plant[n].filter(
      (w) => fresh(w) && path.every((i, j) => !cells[i] || cells[i] === w[j]),
    );
    if (!fits.length) return null;
    put(cells, path, random.pick(fits));
    route.push(path);
    at = endOf(path);
  }
  return route;
}

/** Every word that starts on `i`. */
function from(s: Stock, cells: string[], i: number): Found[] {
  const out: Found[] = [];
  const path: Path = [];
  const used = new Uint8Array(valley.size);
  const go = (j: number, n: Node) => {
    if (used[j] || cells[j] === POND) return;
    const m = n.next[cells[j].charCodeAt(0) - 97];
    if (!m) return;
    path.push(j);
    used[j] = 1;
    if (m.word) out.push({ path: path.slice(), word: m.word, common: m.common });
    for (const k of NEAR[j]) go(k, m);
    used[j] = 0;
    path.pop();
  };
  go(i, s.root);
  return out;
}

/** Every word in the valley, by the square it starts on. */
const survey = (s: Stock, cells: string[]) => valley.cells.map((i) => from(s, cells, i));

/** Where each square leads with the words that start on each square. */
function graph(by: Found[][], only?: (f: Found) => boolean) {
  const ends = by.map((b) => [...new Set((only ? b.filter(only) : b).map((f) => endOf(f.path)))]);
  const leads = valley.cells.map((i) =>
    [...new Set(NEAR[i].flatMap((j) => ends[j]))].filter((j) => j !== i),
  );
  return { leads, far: distances(leads) };
}

const everyday = (f: Found) => f.common;

class Survey {
  /** Everyday words out of each square. */
  readonly out: Found[][];
  readonly leads: number[][];
  /** Words to the top counting every accepted word. */
  readonly far: readonly number[];
  /** Words to the top counting everyday words only. */
  readonly plain: readonly number[];
  constructor(readonly by: Found[][]) {
    this.out = valley.cells.map((i) =>
      NEAR[i].flatMap((j) => by[j]).filter((f) => f.common && endOf(f.path) !== i),
    );
    const all = graph(by);
    this.leads = all.leads;
    this.far = all.far;
    this.plain = graph(by, everyday).far;
  }
  exits(i: number) {
    return new Set(this.out[i].map((f) => f.word)).size;
  }
  onward(i: number) {
    return this.out[i].filter((f) => this.plain[endOf(f.path)] === this.plain[i] - 1);
  }
  /** For each square, the next landing on a shortest way up, everyday words first. */
  guide(): number[] {
    const all = graph(this.by);
    return valley.cells.map((i) => {
      if (isTop(i) || all.far[i] < 0) return -1;
      if (this.plain[i] >= 0) {
        let pick = -1;
        let top = -Infinity;
        for (const f of this.onward(i)) {
          const to = endOf(f.path);
          const v = (isTop(to) ? 999 : this.out[to].length) - f.path.length;
          if (v > top) [pick, top] = [to, v];
        }
        return pick;
      }
      return all.leads[i].find((j) => all.far[j] === all.far[i] - 1) ?? -1;
    });
  }
}

/** The words of one shortest crossing, preferring pleasant ones. */
function best(m: Survey, start: number, s: Stock, fresh: (w: string) => boolean, random: Random) {
  const route: Path[] = [];
  for (let at = start; !isTop(at); ) {
    let pick: Found | null = null;
    let top = -Infinity;
    for (const f of m.onward(at)) {
      const to = endOf(f.path);
      const v =
        (s.fine(f.word) ? 20 : 0) +
        (fresh(f.word) ? 10 : 0) +
        (isTop(to) ? 0 : Math.min(8, m.exits(to))) +
        random.next() * 3;
      if (v > top) [pick, top] = [f, v];
    }
    if (!pick) return null;
    route.push(pick.path);
    at = endOf(pick.path);
  }
  return route;
}

/** Average length of a walk by a simulated player who climbs when able. */
function stroll(
  m: Survey,
  start: number,
  choose: (options: Found[]) => Found,
  random: Random,
  cap = 12,
) {
  let sum = 0;
  const runs = 60;
  for (let t = 0; t < runs; t++) {
    let at = start;
    let n = 0;
    while (!isTop(at) && n < cap) {
      // Players notice one way to spell each word.
      const seen = new Map<string, Found>();
      for (const f of random.shuffle(m.out[at])) {
        const to = endOf(f.path);
        if (m.far[to] >= 0 && valley.row(to) < valley.row(at) && !seen.has(f.word)) {
          seen.set(f.word, f);
        }
      }
      if (!seen.size) for (const f of m.out[at]) if (m.far[endOf(f.path)] >= 0) seen.set(f.word, f);
      if (!seen.size) {
        n = cap;
        break;
      }
      at = endOf(choose([...seen.values()]).path);
      n++;
    }
    sum += n;
  }
  return sum / runs;
}

function playtest(m: Survey, start: number, route: Path[], random: Random): Report {
  const stops = [start, ...route.slice(0, -1).map(endOf)];
  const reached = new Set([start]);
  for (const i of reached) if (!isTop(i)) for (const j of m.leads[i]) reached.add(j);
  const land = [...reached].filter((i) => !isTop(i));
  return {
    exits: Math.min(...stops.map((i) => m.exits(i))),
    openings: new Set(m.onward(start).map((f) => endOf(f.path))).size,
    casual: stroll(m, start, (o) => random.pick(o), random),
    greedy: stroll(
      m,
      start,
      (o) => o.slice(0, 4).reduce((a, b) => (endOf(b.path) < endOf(a.path) ? b : a)),
      random,
    ),
    stranded: land.filter((i) => m.plain[i] < 0).length / land.length,
  };
}

/** Words to the top from each square, looking only forward from `start`. */
function ahead(leads: number[][], start: number) {
  const d = new Array<number>(valley.size).fill(-1);
  d[start] = 0;
  const q = [start];
  for (let k = 0; k < q.length; k++) {
    const i = q[k];
    if (isTop(i)) continue;
    for (const j of leads[i]) {
      if (d[j] < 0) {
        d[j] = d[i] + 1;
        q.push(j);
      }
    }
  }
  return d;
}

/** Changes letters until no crossing beats par, sparing the planted route where it can. */
function weed(
  cells: string[],
  start: number,
  par: number,
  kept: Set<number>,
  s: Stock,
  random: Random,
): Survey | null {
  let by = survey(s, cells);
  if (graph(by, everyday).far[start] !== par) return null;
  let all = graph(by);
  for (let t = 0; t < 40; t++) {
    const now = all.far[start];
    if (now >= par) return new Survey(by);
    // The square most used by shortcuts.
    const blame = new Map<number, number>();
    const d = ahead(all.leads, start);
    for (const at of valley.cells) {
      if (d[at] < 0 || isTop(at) || d[at] + all.far[at] !== now) continue;
      for (const j of NEAR[at]) {
        for (const f of by[j]) {
          const to = endOf(f.path);
          if (to === at || all.far[to] !== all.far[at] - 1) continue;
          for (const i of f.path) blame.set(i, (blame.get(i) ?? 0) + (kept.has(i) ? 0.25 : 1));
        }
      }
    }
    const order = [...blame].sort((a, b) => b[1] - a[1]);
    const i = order[t < 15 ? 0 : random.int(0, Math.min(4, order.length - 1))][0];
    const was = cells[i];
    let pick = was;
    let score = -Infinity;
    let next = by;
    let nextAll = all;
    const pool = [...(vowel(was) ? VOWELS : 'nrtlsdcmpbghfw')].filter((c) => c !== was);
    for (const c of random.shuffle(pool).slice(0, 6)) {
      cells[i] = c;
      const n = by.map((b, j) => (valley.distance(i, j) < LONGEST ? from(s, cells, j) : b));
      if (graph(n, everyday).far[start] !== par) continue;
      const a = graph(n);
      const far = a.far[start];
      if (far < now) continue;
      // Fewer shortcuts, then more everyday words.
      const e = ahead(a.leads, start);
      let left = 0;
      for (const at of valley.cells) {
        if (e[at] < 0 || isTop(at) || e[at] + a.far[at] !== far) continue;
        for (const j of a.leads[at]) if (a.far[j] === a.far[at] - 1) left++;
      }
      let size = 0;
      for (const b of n) for (const f of b) if (f.common) size++;
      const v = far * 1e6 - left * 20 + size;
      if (v > score) [pick, score, next, nextAll] = [c, v, n, a];
    }
    cells[i] = pick;
    if (pick === was) return null;
    by = next;
    all = nextAll;
  }
  return null;
}

function balanced(cells: string[]) {
  const land = cells.filter((c) => c !== POND);
  const v = land.filter(vowel).length / land.length;
  if (v < 0.32 || v > 0.5) return false;
  const tally = new Map<string, number>();
  for (const c of land) {
    const n = (tally.get(c) ?? 0) + 1;
    if (n > (vowel(c) ? 7 : 5)) return false;
    tally.set(c, n);
  }
  return true;
}

function attempt(g: Grade, s: Stock, fresh: (w: string) => boolean, random: Random): Grown | null {
  const land = ponds(valley, g.ponds, random);
  if (!land.water.includes(true)) return null;
  const cells: string[] = land.water.map((w) => (w ? POND : ''));
  const bottom = valley.cells.slice((TALL - 1) * WIDE);
  // Start where the way round the ponds is longest.
  const deepest = Math.max(...bottom.map((i) => land.climb[i]));
  const start = random.pick(bottom.filter((i) => land.climb[i] >= deepest - 1));
  let planted: Path[] | null = null;
  for (let t = 0; t < 8 && !planted; t++) {
    const trial = cells.slice();
    planted = plantRoute(trial, land, start, g, s, fresh, random);
    if (planted) cells.splice(0, cells.length, ...trial);
  }
  if (!planted) return null;
  const kept = new Set(planted.flat());

  // A few more ways out of every stop, then words wherever land is bare.
  for (const at of [start, ...planted.slice(0, -1).map(endOf)]) {
    for (let k = 0, made = 0; k < 30 && made < 3; k++) {
      const w = random.pick(s.plant[random.pick([4, 4, 5])]);
      const p = lay(cells, random.shuffle(NEAR[at]).slice(0, 4), w, random, true);
      if (p) {
        put(cells, p, w);
        made++;
      }
    }
  }
  for (let k = 0; k < 60; k++) {
    const bare = valley.cells.filter((i) => !cells[i]);
    if (!bare.length) break;
    const w = random.pick(s.plant[random.pick([4, 5, 5])]);
    const near = [
      ...new Set(
        random
          .shuffle(bare)
          .slice(0, 3)
          .flatMap((i) => [i, ...NEAR[i]]),
      ),
    ];
    const p = lay(cells, near.slice(0, 8), w, random, true);
    if (p) put(cells, p, w);
  }
  for (const i of valley.cells) if (!cells[i]) cells[i] = filler(cells, i, random);

  if (!balanced(cells)) return null;
  const m = weed(cells, start, g.par, kept, s, random);
  if (!m || !balanced(cells)) return null;
  const route = best(m, start, s, fresh, random);
  if (!route) return null;
  const letters = cells.join('');
  const words = route.map((p) => p.map((i) => letters[i]).join(''));
  if (!words.every((w) => s.fine(w) && fresh(w)) || new Set(words).size < words.length) return null;

  const stops = [start, ...route.slice(0, -1).map(endOf)];
  if (stops.some((i) => m.exits(i) < g.exits)) return null;
  const openings = new Set(m.onward(start).map((f) => endOf(f.path))).size;
  if (openings < g.openings || openings > g.widest) return null;
  // At least two different opening words keep par.
  if (new Set(m.onward(start).map((f) => f.word)).size < 2) return null;
  const report = playtest(m, start, route, random);
  const slack = report.casual - g.par;
  if (slack < g.slack[0] || slack > g.slack[1] || report.stranded > 0.1) return null;
  return { letters, start, route, guide: m.guide(), report };
}

/** Grows one valley of the given grade, or null when none comes out well. */
export function grow(
  g: Grade,
  s: Stock,
  random: Random,
  fresh: (w: string) => boolean = () => true,
  tries = 200,
): Grown | null {
  return generate<Grown | null>(random, {
    make: (r) => attempt(g, s, fresh, r),
    tries,
    fallback: null,
  });
}
