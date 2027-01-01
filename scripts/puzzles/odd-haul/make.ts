// Makes yards for Odd Haul: scatters a few tricks, explores what can happen,
// and puts targets where the blocks can only get with every one of those tricks.
import type { Random, Strength } from 'zolvery';
import {
  ALL_TRICKS,
  alive,
  BELT,
  BLOCK,
  BOMB,
  begin,
  build,
  CHUTE,
  CRACK,
  DOOR,
  FAN,
  FLOOR,
  FLOOR_TRICK,
  GATE,
  GLUE,
  HOPPER,
  ICE,
  KEY,
  LEVER,
  LOCK,
  MAGNET,
  PIECE_TRICK,
  PIT,
  PLATE,
  PORTAL,
  type Pos,
  PUPPET,
  ROLLER,
  type Room,
  SEESAW,
  SHY,
  SPINNER,
  SPRING,
  SWAP,
  step,
  still,
  TARGET,
  type Trick,
  TWIN,
  trace,
  WALKER,
  WALL,
  won,
} from '../../../games/odd-haul/yard';
import { explore, wayTo } from './search';

const BIT = Object.fromEntries(ALL_TRICKS.map((t, i) => [t, 1 << i])) as Record<Trick, number>;

const CLASH: [Trick, Trick][] = [
  ['plate', 'lever'],
  ['echo', 'shy'],
  ['echo', 'puppet'],
  ['twins', 'seesaw'],
  ['twins', 'plow'],
  ['seesaw', 'plow'],
  ['hopper', 'plow'],
  ['swap', 'plow'],
  ['magnet', 'shy'],
  ['magnet', 'fan'],
  ['puppet', 'shy'],
  ['ice', 'roller'],
  ['ice', 'fan'],
  ['roller', 'fan'],
];
export const clash = (a: Trick, b: Trick) =>
  a === b || CLASH.some(([x, y]) => (x === a && y === b) || (x === b && y === a));

const BARRIER: Partial<Record<Trick, number>> = {
  pit: PIT,
  portal: WALL,
  plate: GATE,
  lever: DOOR,
  key: LOCK,
  chute: CHUTE,
  bomb: WALL,
  crack: CRACK,
  spring: WALL,
  hopper: WALL,
};
const SPECIAL: Partial<Record<Trick, number[]>> = {
  roller: [ROLLER],
  glue: [GLUE],
  swap: [SWAP],
  magnet: [MAGNET],
  bomb: [BOMB],
  shy: [SHY],
  hopper: [HOPPER],
  puppet: [PUPPET],
  twins: [TWIN, TWIN],
  seesaw: [SEESAW, SEESAW],
};
/** Tricks that mostly get in the way. Taking one out may make a yard much easier. */
const HINDERS = new Set<Trick>([
  'ice',
  'roller',
  'belt',
  'spinner',
  'crack',
  'fan',
  'hopper',
  'magnet',
  'shy',
  'puppet',
]);
const REMOTE = new Set<Trick>(['twins', 'seesaw', 'puppet', 'magnet', 'echo', 'chute', 'fan']);

export const LEVELS = {
  easy: {
    sizes: [
      [6, 5],
      [5, 6],
      [6, 6],
    ],
    blocks: [2, 2],
    goals: 1,
    tricks: 2,
    explore: 1200,
    cap: 10000,
    acts: [3, 9],
    steps: [7, 30],
    nodes: [15, 3000],
    luck: 0.2,
    strict: 1,
  },
  medium: {
    sizes: [
      [7, 6],
      [6, 7],
      [7, 7],
      [8, 6],
    ],
    blocks: [2, 3],
    goals: 2,
    tricks: 3,
    explore: 2500,
    cap: 15000,
    acts: [5, 16],
    steps: [12, 48],
    nodes: [40, 8000],
    luck: 0.08,
    strict: 2,
  },
  hard: {
    sizes: [
      [7, 7],
      [8, 7],
      [8, 6],
    ],
    blocks: [2, 3],
    goals: 2,
    tricks: 3,
    explore: 4000,
    cap: 20000,
    acts: [7, 22],
    steps: [18, 64],
    nodes: [150, 20000],
    luck: 0.03,
    strict: 2,
  },
} as const;

interface Draft {
  cols: number;
  floor: number[];
  kinds: number[];
  start: number[];
  tricks: Set<Trick>;
}

export function draft(level: Strength, tricks: Trick[], rnd: Random): Draft | null {
  const L = LEVELS[level];
  const [rows, cols] = rnd.pick<readonly number[]>(L.sizes);
  const size = rows * cols;
  const floor: number[] = new Array(size).fill(FLOOR);
  const has = (t: Trick) => tricks.includes(t);
  const all = floor.map((_, i) => i);
  const row = (c: number) => Math.floor(c / cols);
  const col = (c: number) => c % cols;
  const nb = (c: number, d: number) => {
    if (c < 0) return -1;
    const r = row(c) + [-1, 0, 1, 0][d];
    const k = col(c) + [0, 1, 0, -1][d];
    return r < 0 || k < 0 || r >= rows || k >= cols ? -1 : r * cols + k;
  };
  const chance = (x: number) => rnd.next() < x;
  const keep = new Set<number>();

  // Walls that cut the yard in two, each with one way through or none.
  const barriers = rnd.shuffle(
    tricks.filter((t) => BARRIER[t] !== undefined && (t !== 'crack' || chance(0.5))),
  );
  let zones: number[][] = [all];
  const built = new Set<Trick>();
  let horiz = rows > cols || (rows === cols && chance(0.5));
  const split = (t: Trick | null, zone: number[]) => {
    const along = (c: number) => (horiz ? row(c) : col(c));
    const lo = Math.min(...zone.map(along));
    const hi = Math.max(...zone.map(along));
    if (hi - lo < 4) return false;
    const at = rnd.int(lo + 2, hi - 2);
    const line = zone.filter((c) => along(c) === at);
    const a = zone.filter((c) => along(c) < at);
    const b = zone.filter((c) => along(c) > at);
    for (const c of line) floor[c] = WALL;
    const flip = a.length === b.length ? chance(0.5) : b.length > a.length;
    const [near, far] = flip ? [b, a] : [a, b];
    const across = horiz ? (flip ? 0 : 2) : flip ? 3 : 1;
    const back = (across + 2) & 3;
    if (t) {
      const inner = line.slice(1, -1);
      const door = rnd.pick(inner.length && t !== 'bomb' ? inner : line);
      let fill = BARRIER[t]!;
      if ((t === 'spring' || t === 'hopper') && has('pit') && chance(0.5)) fill = PIT;
      floor[door] = fill;
      const before = nb(door, back);
      keep.add(before);
      keep.add(nb(door, across));
      keep.add(nb(before, back));
      if (t === 'spring') floor[before] = SPRING;
      keep.add(nb(nb(door, across), across));
      // Sometimes a second way through.
      if ((t === 'crack' || t === 'chute') && chance(0.3)) floor[rnd.pick(line)] = fill;
      built.add(t);
    }
    zones = zones.filter((z) => z !== zone);
    zones.push(near, far);
    return true;
  };
  const most = level === 'easy' || Math.max(rows, cols) < 7 ? 1 : 2;
  for (const t of barriers) {
    if (zones.length > most) break;
    const big = zones.slice().sort((x, y) => y.length - x.length)[0];
    if (!split(t, big)) {
      horiz = !horiz;
      split(t, big);
    }
    if (chance(0.5)) horiz = !horiz;
  }
  if (zones.length === 1 && tricks.some((t) => REMOTE.has(t) && t !== 'fan') && chance(0.6)) {
    if (!split(null, all)) {
      horiz = !horiz;
      split(null, all);
    }
  }
  const home = zones[0];
  const others = zones.slice(1).flat();
  const away = others.length ? others : all;
  const sealed = zones.length > 1 && !built.size;

  const empties = (from: number[]) => from.filter((c) => floor[c] === FLOOR && !keep.has(c));
  const take = (from = all) => {
    const e = empties(from);
    return e.length ? rnd.pick(e) : -1;
  };
  const put = (f: number, from = all) => {
    let c = take(from);
    if (c < 0) c = take(all);
    if (c >= 0) floor[c] = f;
    return c;
  };

  // Walls grow inward from the edges, leaving pockets and corridors.
  const solid = (c: number) => c < 0 || floor[c] === WALL;
  const around = (c: number) => [0, 1, 2, 3].filter((d) => solid(nb(c, d))).length;
  const joined = (zone: number[]) => {
    const open = zone.filter((c) => floor[c] !== WALL);
    const seen = new Set([open[0]]);
    const q = [open[0]];
    for (let i = 0; i < q.length; i++)
      for (let d = 0; d < 4; d++) {
        const n = nb(q[i], d);
        if (n >= 0 && !seen.has(n) && floor[n] !== WALL && zone.includes(n)) {
          seen.add(n);
          q.push(n);
        }
      }
    return seen.size === open.length;
  };
  const density = 0.1 + rnd.next() * 0.18;
  for (const z of zones) {
    let left = Math.round(z.length * density);
    for (let tries = 0; left > 0 && tries < 60; tries++) {
      const c = take(z);
      if (c < 0) break;
      if (!around(c) && chance(0.7)) continue;
      floor[c] = WALL;
      if (joined(z)) left--;
      else floor[c] = FLOOR;
    }
  }
  const run = (c: number, d: number) => {
    let n = 0;
    for (let x = nb(c, d); !solid(x); x = nb(x, d)) n++;
    return n;
  };
  const best = (from: number[], score: (c: number) => number) => {
    let top = -Infinity;
    let pick = -1;
    for (const c of empties(from)) {
      const s = score(c) + rnd.next() * 2;
      if (s > top) [top, pick] = [s, c];
    }
    return pick;
  };
  const spread = (f: number, n: number, from = all) => {
    let c = take(from);
    for (let i = n; i > 0 && c >= 0; i--) {
      floor[c] = f;
      const m = nb(c, rnd.int(0, 3));
      c = m >= 0 && floor[m] === FLOOR && !keep.has(m) && chance(0.6) ? m : take(from);
    }
  };

  for (const t of rnd.shuffle(tricks)) {
    switch (t) {
      case 'ice': {
        if (chance(0.3)) {
          for (const c of all) if (floor[c] === FLOOR && chance(0.8)) floor[c] = ICE;
          break;
        }
        for (let i = rnd.int(1, 3); i > 0; i--) {
          const c = take();
          if (c < 0) break;
          const h = rnd.int(1, 3);
          const w = rnd.int(2, 4);
          const v = chance(0.5);
          for (let a = 0; a < h; a++)
            for (let b = 0; b < w; b++) {
              const r = row(c) + (v ? b : a);
              const k = col(c) + (v ? a : b);
              if (r < rows && k < cols && floor[r * cols + k] === FLOOR) floor[r * cols + k] = ICE;
            }
        }
        break;
      }
      case 'pit':
        if (!built.has(t)) spread(PIT, rnd.int(1, 2));
        else if (chance(0.3)) spread(PIT, 1);
        break;
      case 'crack':
        spread(CRACK, built.has(t) ? rnd.int(0, 1) : rnd.int(2, 3));
        break;
      case 'portal':
        if (put(PORTAL, home) < 0 || put(PORTAL, away) < 0) return null;
        break;
      case 'plate':
        put(PLATE, home);
        if (!built.has(t)) put(GATE);
        break;
      case 'lever':
        put(LEVER, home);
        if (!built.has(t)) put(DOOR);
        break;
      case 'key':
        put(KEY, home);
        if (!built.has(t)) put(LOCK);
        break;
      case 'belt':
        for (let i = rnd.int(1, 2); i > 0; i--) {
          const d = rnd.int(0, 3);
          let c = best(all, (x) => Math.min(run(x, d), 3) + Math.min(run(x, (d + 1) & 3), 1));
          for (let k = rnd.int(1, 3); k > 0 && c >= 0 && floor[c] === FLOOR && run(c, d) > 0; k--) {
            floor[c] = BELT + d;
            c = nb(c, d);
          }
        }
        break;
      case 'fan': {
        let top = -1;
        let at = -1;
        let dir = 0;
        for (const c of empties(all))
          for (let d = 0; d < 4; d++) {
            const n = run(c, d);
            const s = n + (solid(nb(c, (d + 2) & 3)) ? 2 : 0) + rnd.next() * 2;
            if (n >= 3 && s > top) [top, at, dir] = [s, c, d];
          }
        if (at < 0) return null;
        floor[at] = FAN + dir;
        break;
      }
      case 'spring':
        for (let i = built.has(t) ? rnd.int(0, 1) : rnd.int(1, 2); i > 0; i--) {
          const c = best(all, (x) =>
            [0, 1, 2, 3].reduce((s, d) => {
              const m = nb(x, d);
              const to = nb(m, d);
              return s + (solid(to) ? 0 : solid(m) ? 3 : 1);
            }, 0),
          );
          if (c >= 0) floor[c] = SPRING;
        }
        break;
      case 'chute':
        if (!built.has(t)) put(CHUTE);
        break;
      case 'spinner':
        for (let i = rnd.int(1, 2); i > 0; i--) {
          const c = best(all, (x) => 4 - around(x));
          if (c >= 0) floor[c] = SPINNER;
        }
        break;
    }
  }

  const kinds: number[] = [];
  const start: number[] = [];
  const add = (k: number, from: number[], ok: (c: number) => boolean) => {
    const fits = (c: number) =>
      (floor[c] === FLOOR || (floor[c] === ICE && k !== ROLLER)) && !start.includes(c) && ok(c);
    let e = from.filter(fits);
    if (!e.length) e = home.filter(fits);
    if (!e.length) e = all.filter(fits);
    if (!e.length) return false;
    kinds.push(k);
    start.push(rnd.pick(e));
    return true;
  };
  const any = () => true;
  const loose = (c: number) =>
    (!solid(nb(c, 0)) && !solid(nb(c, 2))) || (!solid(nb(c, 1)) && !solid(nb(c, 3)));
  if (!add(WALKER, home, any)) return null;
  if (has('echo') && !add(WALKER, others.length && chance(0.85) ? away : all, any)) return null;

  const specials = tricks.flatMap((t) => SPECIAL[t] ?? []);
  const spare = (has('pit') ? 1 : 0) + (has('bomb') ? 1 : 0);
  const want = rnd.int(L.blocks[0], L.blocks[1]) + spare;
  const least =
    specials.length + (has('magnet') || has('plow') || has('pit') || has('bomb') ? 1 : 0);
  const total = Math.max(least, Math.min(want, 4));
  if (total > 4) return null;
  const list = specials.slice();
  while (list.length < total) list.push(BLOCK);
  let second = false;
  let far = 0;
  const walkers = kinds.length;
  const reach = tricks.some((t) => REMOTE.has(t)) || built.has('spring') || built.has('hopper');
  for (const k of list) {
    let from = home;
    if (k === TWIN || k === SEESAW) {
      from = second && others.length ? away : home;
      second = true;
    } else if (k === PUPPET) from = others.length && chance(0.8) ? away : all;
    else if (k === SHY) from = home;
    else if (k === BLOCK && others.length && reach && chance(has('echo') ? 0.7 : 0.4)) from = away;
    else if (
      k === BLOCK &&
      others.length &&
      !sealed &&
      (built.has('portal') || built.has('key')) &&
      chance(0.3)
    )
      from = away;
    if (from === away && others.length) far++;
    if (has('plow') && start.length > walkers && chance(0.8)) {
      const prev = start[start.length - 1];
      from = [0, 1, 2, 3].map((d) => nb(prev, d)).filter((c) => c >= 0);
    }
    const free = [SHY, TWIN, SEESAW, SWAP, GLUE, PUPPET].includes(k);
    const pocket = (c: number) => around(c) >= 2;
    const ok = (k === GLUE || k === SWAP) && chance(0.5) ? pocket : free ? any : loose;
    if (!add(k, from, ok) && !add(k, from, any)) return null;
  }
  if (sealed && !far) return null;
  const idx = kinds.map((_, i) => i).sort((a, b) => kinds[a] - kinds[b] || a - b);
  return {
    cols,
    floor,
    kinds: idx.map((i) => kinds[i]),
    start: idx.map((i) => start[i]),
    tricks: new Set(tricks),
  };
}

const SOLID = new Set([PIT, GATE, DOOR, LOCK, CHUTE]);

/** The same yard with one trick taken out. */
export function without(r: Room, t: Trick): Room {
  const floor = r.floor.map((f) =>
    FLOOR_TRICK[f] !== t ? f : SOLID.has(f) || t === 'fan' ? WALL : FLOOR,
  );
  let kinds = r.kinds.map((k) => (PIECE_TRICK[k] === t ? BLOCK : k));
  let start = r.start.slice();
  if (t === 'echo') {
    kinds = kinds.filter((_, i) => i !== 1);
    start = start.filter((_, i) => i !== 1);
  }
  const tricks = new Set(r.tricks);
  tricks.delete(t);
  return build(r.cols, floor, kinds, start, tricks);
}

export interface Reading {
  used: Set<Trick>;
  /** Pairs of tricks that work on the same piece, or in the same move. */
  links: Set<string>;
  /** Pairs that work in the same move. */
  together: Set<string>;
  acts: number;
  /** Runs of acts in one direction. */
  turns: number;
}

const pair = (a: Trick, b: Trick) => (a < b ? `${a}+${b}` : `${b}+${a}`);

const OPENS = new Set<Trick>(['pit', 'key', 'lever', 'plate', 'bomb', 'portal', 'crack']);

export function read(r: Room, way: readonly number[]): Reading {
  let p = begin(r);
  const used = new Set<Trick>();
  const links = new Set<string>();
  const together = new Set<string>();
  const own = (i: number): Trick | undefined =>
    i < r.walkers ? (i === 1 ? 'echo' : undefined) : PIECE_TRICK[r.kinds[i]];
  const past: Set<Trick>[] = r.kinds.map(() => new Set());
  // Tricks that let the walker through, and tricks used on blocks so far.
  const opened = new Set<Trick>();
  const earlier = new Set<Trick>();
  let acts = 0;
  let turns = 0;
  let last = -1;
  for (const d of way) {
    const t = trace(p);
    const q = step(r, p, d, t)!;
    const shifted = q.at.some((c, i) => i >= r.walkers && c !== p.at[i]);
    if (shifted || q.floor !== p.floor || q.lever !== p.lever) {
      acts++;
      if (d !== last) turns++;
      last = d;
    } else last = -1;
    const now = new Map<number, Set<Trick>>();
    const note = (tr: Trick, i: number) => {
      used.add(tr);
      if (!now.has(i)) now.set(i, new Set());
      now.get(i)!.add(tr);
    };
    for (const [tr, i] of t.used) {
      if (tr === 'echo') {
        used.add(tr);
        continue;
      }
      note(tr, i);
      if (tr === 'magnet') for (const m of r.magnets) note(tr, m);
      if (tr === 'twins') for (const m of r.twins) note(tr, m);
      if (tr === 'seesaw') for (const m of r.seesaws) note(tr, m);
      if (tr === 'plow')
        for (let j = r.walkers; j < q.at.length; j++) if (q.at[j] !== p.at[j]) note(tr, j);
      if (tr === 'plate')
        for (const c of r.plates) if (q.at.indexOf(c) >= 0) note(tr, q.at.indexOf(c));
    }
    if (r.walkers === 2)
      for (let j = r.walkers; j < q.at.length; j++)
        if (p.at[j] >= 0 && q.at[j] !== p.at[j] && r.next[p.at[1] * 4 + d] === p.at[j])
          note('echo', j);
    const all = new Set<Trick>();
    for (const [i, set] of now)
      for (const a of set) {
        for (const b of opened) if (a !== b) links.add(pair(a, b));
        if (i < r.walkers)
          for (const b of earlier) if (a !== b && OPENS.has(a)) links.add(pair(a, b));
      }
    for (const [i, set] of now)
      for (const a of set) (i < r.walkers || OPENS.has(a) ? opened : earlier).add(a);
    for (const [i, set] of now) {
      const here = new Set(set);
      const o = own(i);
      if (o) here.add(o);
      for (const a of here) {
        all.add(a);
        for (const b of past[i]) if (a !== b) links.add(pair(a, b));
      }
      for (const a of set) past[i].add(a);
    }
    for (const a of all) for (const b of all) if (a !== b) together.add(pair(a, b));
    p = q;
  }
  for (const l of together) links.add(l);
  return { used, links, together, acts, turns };
}

const blocksOf = (r: Room, p: Pos) =>
  p.at
    .slice(r.walkers)
    .filter((c) => c >= 0)
    .sort((x, y) => x - y);

const scaleOf = (r: Room) => (r.walkers === 1 && !r.shies.length && !r.puppets.length ? 1 : 6);

interface Reach {
  sets: number[][];
  cells: Uint8Array;
}

/** Arrangements of blocks a yard allows within `limit` moves. */
function arrangements(r: Room, limit: number): Reach {
  const out = new Map<string, number[]>();
  const cells = new Uint8Array(r.size);
  explore(r, limit * scaleOf(r), {
    visit: (n) => {
      const b = blocksOf(r, n.p);
      const k = b.join();
      if (out.has(k)) return;
      out.set(k, b);
      for (const c of b) cells[c] = 1;
    },
  });
  return { sets: [...out.values()], cells };
}

const reaches = (o: Reach, goal: number[]) =>
  goal.every((c) => o.cells[c]) && o.sets.some((s) => goal.every((c) => s.includes(c)));

/**
 * How a yard leans on trick t: `needs` when it can't be solved without it
 * in twice the steps,
 * `shapes` when taking it out makes the way much shorter, or '' otherwise.
 */
export function leans(r: Room, t: Trick, way: readonly number[], limit = 20000) {
  const alt = without(r, t);
  // Without a needed trick there is no way, even one far longer.
  const e = explore(alt, limit * scaleOf(alt), { stop: true, most: Math.max(60, way.length * 2) });
  if (e.cut) return '';
  if (e.goal < 0) return 'needs';
  if (!HINDERS.has(t)) return '';
  const other = wayTo(e.nodes, e.goal);
  const a = read(alt, other);
  const b = read(r, way);
  return other.length <= way.length * 0.75 || a.acts <= b.acts * 0.67 ? 'shapes' : '';
}

function lucky(r: Room, rnd: Random, most: number, depth: number) {
  const tries = 30;
  let wins = 0;
  for (let n = 0; n < tries; n++) {
    let p = begin(r);
    for (let k = 0; k < depth; k++) {
      const q = step(r, p, rnd.int(0, 3));
      if (!q) continue;
      p = q;
      if (won(r, p)) {
        if (++wins > most * tries) return true;
        break;
      }
    }
  }
  return false;
}

export interface Made {
  room: Room;
  way: number[];
  reading: Reading;
  nodes: number;
  strict: number;
}

/** Removes a trick from a yard for good. */
function drop(r: Room, t: Trick): Room {
  const alt = without(r, t);
  const idx = alt.kinds.map((_, i) => i).sort((a, b) => alt.kinds[a] - alt.kinds[b] || a - b);
  return build(
    alt.cols,
    alt.floor,
    idx.map((i) => alt.kinds[i]),
    idx.map((i) => alt.start[i]),
    alt.tricks,
  );
}

const popcount = (m: number) => {
  let n = 0;
  for (; m; m &= m - 1) n++;
  return n;
};

/**
 * Makes a yard from some of `tricks`, keeping `first` when given. Tricks the
 * way through doesn't lean on are taken out.
 */
export function make(level: Strength, tricks: Trick[], rnd: Random, first?: Trick): Made | null {
  const L = LEVELS[level];
  const d = draft(level, tricks, rnd);
  if (!d) return null;
  const r = build(d.cols, d.floor, d.kinds, d.start, d.tricks);
  if (!still(r, begin(r))) return null;
  const must = first ? BIT[first] : 0;
  const scale = scaleOf(r);
  const good: number[] = [];
  const shapes = new Set<string>();
  const e = explore(r, L.explore * scale, {
    most: L.steps[1],
    bits: BIT,
    visit: (n, i) => {
      if ((n.used & must) !== must || popcount(n.used) < L.tricks) return;
      if (n.depth < L.steps[0] || n.depth > L.steps[1]) return;
      if (scale === 1 && (n.acts < L.acts[0] || n.acts > L.acts[1])) return;
      const k = blocksOf(r, n.p).join();
      if (shapes.has(k)) return;
      shapes.add(k);
      good.push(i);
    },
  });
  if (!good.length) return null;
  // A shallow look at what each missing trick allows guides the choice of targets.
  const others = tricks.map((t) => ({ t, o: arrangements(without(r, t), 300) }));
  const found: { goal: number[]; score: number }[] = [];
  for (const g of rnd.shuffle(good).slice(0, 250)) {
    const n = e.nodes[g];
    const spots = blocksOf(r, n.p).filter(
      (c) => r.floor[c] === FLOOR && r.start.indexOf(c) < r.walkers,
    );
    const live = alive(r, n.p);
    if (!spots.length || spots.length < live - 1 || spots.length < L.goals) continue;
    const rare = (c: number) => others.filter(({ o }) => !o.cells[c]).length;
    const goal = rnd
      .shuffle(spots)
      .sort((a, b) => rare(b) - rare(a))
      .slice(0, 3);
    let strict = 0;
    let loose = 0;
    let fine = true;
    for (const { t, o } of others) {
      if (!(n.used & BIT[t])) continue;
      if (!reaches(o, goal)) strict++;
      else if (HINDERS.has(t)) loose++;
      else if (t === first) fine = false;
    }
    if (!fine || strict < L.strict || strict + loose < L.tricks) continue;
    found.push({ goal, score: strict * 10 + (n.depth / L.steps[1]) * 8 + rnd.next() * 5 });
  }
  if (!found.length) return null;
  found.sort((a, b) => b.score - a.score);
  for (const { goal } of found.slice(0, 3)) {
    const floor = r.floor.slice();
    for (const c of goal) floor[c] = TARGET;
    const out = settle(level, build(r.cols, floor, r.kinds, r.start, r.tricks), first);
    if (out && !lucky(out.room, rnd, L.luck, out.way.length * 3)) return out;
  }
  return null;
}

function settle(level: Strength, room: Room, first?: Trick): Made | null {
  const L = LEVELS[level];
  for (let round = 0; round < 3; round++) {
    const scale = scaleOf(room);
    const f = explore(room, L.nodes[1] * scale, { stop: true });
    if (f.goal < 0) return null;
    const way = wayTo(f.nodes, f.goal);
    const nodes = Math.round(f.nodes.length / scale);
    if (way.length < L.steps[0] || way.length > L.steps[1] || nodes < L.nodes[0]) return null;
    const reading = read(room, way);
    if (reading.acts < L.acts[0] || reading.turns < Math.ceil(L.acts[0] * 0.6)) return null;
    const tricks = [...room.tricks];
    if (first && !reading.used.has(first)) return null;
    if (reading.used.size < L.tricks) return null;
    if (!reading.links.size) return null;
    const kept: Trick[] = [];
    const gone: Trick[] = [];
    let strict = 0;
    for (const t of tricks) {
      const how = reading.used.has(t) ? leans(room, t, way, L.cap) : '';
      if (how === 'needs') strict++;
      if (how) kept.push(t);
      else gone.push(t);
      if (!how && t === first) return null;
      if (tricks.length - gone.length < L.tricks) return null;
    }
    if (strict < L.strict) return null;
    if (!gone.length) {
      if (kept.length > L.tricks) return null;
      if (!tidy(room)) return null;
      return { room, way, reading, nodes, strict };
    }
    for (const t of gone) room = drop(room, t);
  }
  return null;
}

/** Whether each trick in a yard has what it needs to work, and nothing else is there. */
export function tidy(r: Room): boolean {
  const count = (f: number) => r.floor.filter((x) => x === f).length;
  for (const f of r.floor) if (FLOOR_TRICK[f] && !r.tricks.has(FLOOR_TRICK[f])) return false;
  if (r.tricks.has('plate') && !(count(PLATE) && count(GATE))) return false;
  if (r.tricks.has('lever') && !(count(LEVER) && count(DOOR))) return false;
  if (r.tricks.has('key') && !(count(KEY) && count(LOCK))) return false;
  return r.tricks.has('echo') === (r.walkers === 2);
}
