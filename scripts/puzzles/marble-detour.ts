// Generates boards for Marble Detour: pnpm puzzles marble-detour [--yes] [--count N]
// Each board is laid along one made-up run. A search then finds other runs,
// and only boards with several forgiving ones are kept. A sixth run, often a
// longer detour, is found afterward.
import { writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import type { Point, Random } from 'zolvery';
import { chance, deriveSeed } from 'zolvery/runtime';
import {
  BUMP,
  type Course,
  catching,
  type Day,
  fits,
  flipped,
  H,
  type Piece,
  pack,
  RAMP,
  type Run,
  run,
  SPRING,
  STEP,
  snap,
  spotAt,
  TURNS,
  W,
} from '../../games/marble-detour/course';

const NAMES = [
  'Attic Stairs',
  'Clockwork Lane',
  'Kettle Hill',
  'Paper Moon',
  'Bramble Steps',
  'Tin Whistle',
  'Orchard Drop',
  'Copper Kink',
  'Lazy Switchback',
  'Pebble Creek',
  'Windmill Yard',
  'Lantern Loft',
  'Crooked Chimney',
  'Saucer Shelf',
  'Fern Gully',
  'Button Box',
  'Rain Barrel',
  'Thimble Tower',
  'Maple Bend',
  'Toy Cupboard',
  'Harbor Steps',
  'Mossy Well',
  'Ribbon Road',
  'Acorn Alley',
  'Teapot Terrace',
  'Spool Street',
  'Clover Climb',
  'Biscuit Tin',
  'Lighthouse Leap',
  'Quilt Corner',
  'Pinecone Pass',
  'Weathervane',
  'Sugar Bowl',
  'Garden Gate',
  'Pocket Watch',
  'Willow Way',
  'Honeycomb',
  'Kite String',
  'Mantelpiece',
  'Cobble Court',
  'Bluebell Bank',
  'Snail Trail',
  'Music Box',
  'Hayloft Hop',
  'Dandelion Drift',
  'Brass Banister',
  'Puddle Jump',
  'Juniper Jig',
  'Seesaw Square',
  'Treetop Tumble',
  'Cider Press',
  'Boathouse',
  'Chalk Cliff',
  'Waffle Iron',
  'Sundial',
  'Cricket Cage',
  'Tulip Turn',
  'Gingerbread Row',
  'Otter Slide',
  'Starling Roost',
  'Plum Pudding',
  'Wagon Wheel',
  'Inkwell',
  'Cuckoo Clock',
  'Snow Globe',
  'Lemon Grove',
  'Bookbinder',
  'Duck Pond',
  'Pepper Mill',
  'Firefly Field',
  'Rocking Chair',
  'Salt Marsh',
  'Walnut Shell',
  'Spinning Top',
  'Rope Bridge',
  'Pantry Shelf',
  'Hedge Maze',
  'Carousel',
  'Sandcastle',
  'Rain Gutter',
  'Birdhouse',
  'Pretzel Path',
  'Gumball Globe',
  'Treehouse',
  'Trolley Line',
  'Umbrella Stand',
  'Jigsaw Table',
  'Meadow Lark',
  'Pickle Jar',
  'Sky Lantern',
  'Hopscotch',
  'Fiddle Case',
  'Berry Patch',
  'Tool Shed',
  'Moon Gate',
  'Canoe Dock',
  'Pin Cushion',
  'Kettle Drum',
  'Chess Attic',
  'Daisy Chain',
  'Water Wheel',
  'Lunch Pail',
  'Kite Loft',
  'Pebble Beach',
  'Bunk Bed',
  'Toy Train',
  'Apple Cart',
  'Seaside Pier',
  'Greenhouse',
  'Skipping Rope',
  'Cork Board',
  'Hammock',
  'Bakery Window',
  'Squirrel Run',
  'Post Office',
  'Picnic Hill',
  'Yo-Yo String',
  'Stairwell',
  'Lily Pad',
  'Compass Rose',
];

const dist = (a: Point, b: Point) => Math.hypot(a[0] - b[0], a[1] - b[1]);
const grid = (lo: number, hi: number, r: Random) => r.int(lo / 10, hi / 10) * 10;

function segGap(p: Point, l: number[]) {
  const dx = l[2] - l[0];
  const dy = l[3] - l[1];
  const k = Math.max(
    0,
    Math.min(1, ((p[0] - l[0]) * dx + (p[1] - l[1]) * dy) / (dx * dx + dy * dy)),
  );
  return Math.hypot(l[0] + dx * k - p[0], l[1] + dy * k - p[1]);
}
const room = (c: Course, p: Point) =>
  Math.min(999, ...c.ledges.map((l) => segGap(p, l)), ...c.pegs.map((q) => dist(p, q) - 9));

function obstacles(c: Course, r: Random, kind: number) {
  const left = c.start[0] < W / 2;
  const m = (x: number) => (left ? x : W - x);
  const ledge = (a: number, b: number, d: number, e: number) => c.ledges.push([m(a), b, m(d), e]);
  const y = grid(120, 200, r);
  switch (kind) {
    case 0: // open, one or two pegs
      for (let i = 0; i < 2; i++) c.pegs.push([grid(60, 260, r), grid(110, 260, r)]);
      break;
    case 1: // a shelf from the far wall
      ledge(320, y, grid(200, 240, r), y + grid(20, 40, r));
      c.pegs.push([m(grid(90, 150, r)), grid(230, 280, r)]);
      break;
    case 2: // a floating island
      ledge(120, y + 20, 160, y);
      ledge(160, y, 200, y + 20);
      break;
    case 3: // a divider
      ledge(160, y, 160, y + grid(60, 90, r));
      break;
    case 4: // a row of pegs
      for (let i = 0; i < 3; i++)
        c.pegs.push([80 + i * 80 + grid(0, 20, r) - 10, y + (i % 2) * 40]);
      break;
    case 5: // a chute under the start
      ledge(0, 90, Math.min(c.start[0], W - c.start[0]) + 40, 130);
      c.pegs.push([m(grid(200, 250, r)), grid(200, 250, r)]);
      break;
    case 6: // two shelves
      ledge(0, y + 40, grid(60, 90, r), y + 60);
      ledge(320, y - 20, grid(230, 260, r), y);
      break;
    default: // a slanted bar in the middle
      ledge(130, y + 30, 200, y);
      c.pegs.push([m(grid(60, 90, r)), y + 100]);
  }
}

function anyKind(r: Random, mix: number[]) {
  const x = r.next() * (mix[0] + mix[1] + mix[2]);
  return x < mix[0] ? RAMP : x < mix[0] + mix[1] ? BUMP : SPRING;
}

function candidate(c: Course, ps: Piece[], now: Run, r: Random, mix: number[], from: number) {
  const t = from + 0.2 + r.next() * Math.max(0.1, Math.min(1.6, now.time - from - 0.3));
  const at = spotAt(now.track, t);
  if (at[1] > H - 50 || at[1] < 60) return null;
  const kind = anyKind(r, mix);
  const goal: Point = [at[0] < 90 ? 300 : at[0] > 230 ? 20 : r.next() < 0.5 ? 0 : 320, at[1]];
  const turn = kind === BUMP ? 0 : r.int(0, TURNS[kind] - 1);
  const p = catching(kind, at, goal, turn);
  p[1] += r.int(-1, 1) * STEP;
  if (kind === BUMP) p[1] = snap(at[0] + r.int(-2, 2) * STEP);
  return fits(c, ps, p) ? p : null;
}

function grow(r: Random, kind: number): { c: Course; ps: Piece[] } | null {
  const sx = r.next() < 0.5 ? grid(50, 120, r) : grid(200, 270, r);
  const c: Course = {
    name: 'x',
    start: [sx, 30],
    cup: [-500, -500],
    bells: [],
    ledges: [],
    pegs: [],
  };
  obstacles(c, r, kind);
  if (c.pegs.some((p, i) => c.pegs.some((q, j) => i < j && dist(p, q) < 70))) return null;
  if (kind !== 5 && room(c, [sx, 80]) < 40) return null;
  const want = r.int(3, 4);
  // One flourish in each run; the rest are ramps.
  const flair = r.int(0, want - 1);
  const flavor = r.pick([BUMP, SPRING, SPRING, BUMP, RAMP]);
  const ps: Piece[] = [];
  let now = run(c, ps);
  for (let tries = 0; ps.length < want && tries < 60; tries++) {
    const from = Math.max(0, ...now.hits);
    const k = ps.length === flair ? flavor : RAMP;
    const mix = [0, 0, 0];
    mix[k] = 1;
    const p = candidate(c, ps, now, r, mix, from + 0.05);
    if (!p || p[1] < 40 || p[1] > W - 40 || p[2] > H - 60) continue;
    if (ps.some((o) => dist([o[1], o[2]], [p[1], p[2]]) < 70)) continue;
    const next = run(c, [...ps, p]);
    if (next.end !== 'out' || next.hits.some((h) => h < 0) || next.time > 6) continue;
    if (next.knocks.length / 2 > ps.length + 2) continue;
    ps.push(p);
    now = next;
  }
  if (ps.length < want || now.time < 1.9) return null;
  const last = Math.max(...now.hits);
  // The cup goes somewhere on the way down after the last piece.
  const spots: number[] = [];
  for (let i = 0; i < now.track.length; i += 3) {
    const [t, x, y] = [now.track[i], now.track[i + 1], now.track[i + 2]];
    if (t > last + 0.3 && y > 290 && y < 335 && x > 50 && x < W - 50 && now.track[i + 5] > y)
      spots.push(i);
  }
  if (!spots.length) return null;
  const i = r.pick(spots);
  c.cup = [snap(now.track[i + 1]), snap(now.track[i + 2] + 10)];
  if (room(c, c.cup) < 50 || !ps.every((p, k) => fits(c, ps, p, k))) return null;
  const end = run(c, ps);
  if (end.end !== 'cup' || end.time > 6) return null;
  // Bells spread along the run.
  const bells: Point[] = [];
  const spans = [0.32, 0.56, 0.8];
  for (const s of spans) {
    let got = false;
    for (let k = 0; k < 25 && !got; k++) {
      const at = spotAt(end.track, end.time * (s + (r.next() - 0.5) * 0.2));
      const b: Point = [snap(at[0]), snap(at[1])];
      if (b[0] < 40 || b[0] > W - 40 || b[1] < 80 || b[1] > H - 50) continue;
      if (dist(b, c.start) < 70 || dist(b, c.cup) < 70 || room(c, b) < 26) continue;
      if (bells.some((o) => dist(o, b) < 95)) continue;
      if (ps.some((p) => dist([p[1], p[2]], b) < 34)) continue;
      bells.push(b);
      got = true;
    }
    if (!got) return null;
  }
  c.bells = bells;
  const xs = bells.map((b) => b[0]).concat(c.cup[0], c.start[0]);
  if (Math.max(...xs) - Math.min(...xs) < 150) return null;
  const bare = run(c, []);
  if (bare.end === 'cup' || bare.bells.filter((t) => t >= 0).length > 1) return null;
  return run(c, ps).solved ? { c, ps } : null;
}

/** Share of one-step nudges that still solve. */
function steady(c: Course, ps: Piece[]) {
  let ok = 0;
  let all = 0;
  ps.forEach((p, i) => {
    for (const [dx, dy] of [
      [1, 0],
      [-1, 0],
      [0, 1],
      [0, -1],
    ]) {
      const q: Piece = [p[0], p[1] + dx * STEP, p[2] + dy * STEP, p[3]];
      if (!fits(c, ps, q, i)) continue;
      all++;
      if (
        run(
          c,
          ps.map((o, j) => (j === i ? q : o)),
        ).solved
      )
        ok++;
    }
  });
  return all ? ok / all : 0;
}

/** How close a run comes to working. */
function promise(c: Course, r: Run): number {
  if (r.solved) return 100;
  let s = r.end === 'cup' ? 1 : 0;
  const goals = [...c.bells.filter((_, i) => r.bells[i] < 0)];
  s += (c.bells.length - goals.length) * 3;
  if (r.end !== 'cup') goals.push(c.cup);
  for (const [x, y] of goals) {
    let near = 1e9;
    for (let i = 1; i < r.track.length; i += 6) {
      const dx = r.track[i] - x;
      const dy = r.track[i + 1] - y;
      const d = dx * dx + dy * dy;
      if (d < near) near = d;
    }
    s -= Math.min(250, Math.sqrt(near)) / 100;
  }
  return s;
}

function solve(c: Course, r: Random, mix: number[], beam = 6, width = 24, depth = 4): Piece[][] {
  const found: Piece[][] = [];
  let layer: { ps: Piece[]; now: Run; s: number }[] = [{ ps: [], now: run(c, []), s: 0 }];
  for (let d = 0; d < depth && found.length < 6; d++) {
    const next: typeof layer = [];
    for (const node of layer) {
      const from = Math.max(0, ...node.now.hits);
      for (let k = 0; k < width; k++) {
        const p = candidate(c, node.ps, node.now, r, mix, k % 4 === 3 ? 0 : from);
        if (!p) continue;
        const ps = [...node.ps, p];
        const now = run(c, ps, 7);
        if (now.hits[ps.length - 1] < 0) continue;
        if (now.solved) {
          if (now.time <= 6.5) found.push(ps);
        } else next.push({ ps, now, s: promise(c, now) + r.next() * 0.5 });
      }
    }
    next.sort((a, b) => b.s - a.s);
    layer = next.slice(0, beam);
  }
  return found;
}

/** Drops pieces the run doesn't need. */
function trim(c: Course, ps: Piece[]) {
  let out = ps;
  for (let i = out.length - 1; i >= 0; i--) {
    const less = out.filter((_, j) => j !== i);
    if (run(c, less).solved) out = less;
  }
  return out;
}

/** Nudges pieces toward the middle of where they work. */
function center(c: Course, ps: Piece[]) {
  let best = ps;
  let score = steady(c, ps);
  for (let i = 0; i < ps.length; i++)
    for (const [dx, dy] of [
      [1, 0],
      [-1, 0],
      [0, 1],
      [0, -1],
    ]) {
      const p = best[i];
      const q: Piece = [p[0], p[1] + dx * STEP, p[2] + dy * STEP, p[3]];
      if (!fits(c, best, q, i)) continue;
      const t = best.map((o, j) => (j === i ? q : o));
      if (!run(c, t).solved) continue;
      const s = steady(c, t);
      if (s > score) {
        best = t;
        score = s;
      }
    }
  return { ps: best, score };
}

/** Whether one bumper or spring keeps catching the marble. */
function loopy(c: Course, ps: Piece[]) {
  const { knocks } = run(c, ps);
  const n = ps.map(() => 0);
  for (let i = 0; i < knocks.length; i += 2) if (ps[knocks[i]][0] !== RAMP) n[knocks[i]]++;
  return n.some((k) => k > 2);
}

const shape = (c: Course, ps: Piece[]) => {
  const t = run(c, ps);
  return Array.from({ length: 12 }, (_, i) => spotAt(t.track, (t.time * (i + 0.5)) / 12));
};
const apart = (a: Point[], b: Point[]) => a.reduce((n, p, i) => n + dist(p, b[i]), 0) / a.length;

/** The same board seen in a mirror. */
function mirrored({ course: c, runs }: Day): Day {
  const m = ([x, y]: Point): Point => [W - x, y];
  return {
    course: {
      name: c.name,
      start: m(c.start),
      cup: m(c.cup),
      bells: c.bells.map(m),
      ledges: c.ledges.map(([a, b, d, e]) => [W - a, b, W - d, e]),
      pegs: c.pegs.map(m),
    },
    runs: runs.map((ps) => ps.map((p): Piece => [p[0], W - p[1], p[2], flipped(p)])),
  };
}

/** Keeps the cup out of the corner where replays put their button. */
function unhidden(g: { c: Course; ps: Piece[] }) {
  if (g.c.cup[0] <= 210) return g;
  const { course, runs } = mirrored({ course: g.c, runs: [g.ps] });
  return run(course, runs[0]).solved ? { c: course, ps: runs[0] } : null;
}

function make(r: Random, kind: number): Day | null {
  const grown = grow(r, kind);
  const g = grown && unhidden(grown);
  if (!g) return null;
  const { c } = g;
  const first = center(c, trim(c, g.ps));
  if (first.ps.length < 2 || first.score < 0.55 || loopy(c, first.ps)) return null;
  const pool: Piece[][] = [];
  const ramps = solve(c, r, [1, 0, 0], 8, 30);
  // A board ramps alone can solve is one a newcomer can reason about.
  if (!ramps.length) return null;
  pool.push(...ramps.slice(0, 4).map((ps) => trim(c, ps)));
  for (const mix of [
    [5, 2, 1],
    [3, 3, 1],
    [3, 1, 2],
    [4, 2, 2],
  ])
    for (const ps of solve(c, r, mix).slice(0, 4)) pool.push(trim(c, ps));
  if (pool.some((ps) => ps.length < 2)) return null;
  const kept: Way[] = [{ ps: first.ps, sh: shape(c, first.ps) }];
  const scored = pool
    .filter((ps) => !loopy(c, ps))
    .map((ps) => ({ ps, sh: shape(c, ps), score: steady(c, ps) }))
    .filter((x) => x.score >= 0.3)
    .sort((a, b) => b.score - a.score);
  while (kept.length < 5 && scored.length) {
    const bi = pick(kept, scored, 22);
    if (bi < 0) break;
    kept.push(scored.splice(bi, 1)[0]);
  }
  if (kept.length < 5) return null;
  return { course: c, runs: kept.map((k) => ordered(c, k.ps)) };
}

type Way = { ps: Piece[]; sh: Point[]; score?: number };
const kindsOf = (ps: Piece[]) =>
  ps
    .map((p) => p[0])
    .sort()
    .join();

/** The index of the most distinct run left in `scored`, or -1. */
function pick(kept: Way[], scored: Way[], least: number) {
  let bi = -1;
  let bv = 0;
  scored.forEach((x, i) => {
    const far = Math.min(...kept.map((k) => apart(k.sh, x.sh)));
    if (far < least) return;
    const fresh = kept.some((k) => kindsOf(k.ps) === kindsOf(x.ps)) ? 0 : 15;
    const springs = x.ps.filter((p) => p[0] === SPRING).length;
    const v = far + fresh + x.score! * 30 - Math.max(0, springs - 1) * 25;
    if (v > bv) {
      bv = v;
      bi = i;
    }
  });
  return bi;
}

/** In the order the marble meets them. */
function ordered(c: Course, ps: Piece[]) {
  const { hits } = run(c, ps);
  return ps
    .map((p, i) => ({ p, t: hits[i] }))
    .sort((a, b) => a.t - b.t)
    .map((o) => o.p);
}

/** Runs on each board, one for every rating a player gives. */
const RUNS = 6;
const MIXES = [
  [4, 2, 2],
  [2, 3, 2],
  [3, 1, 3],
  [1, 0, 0],
  [3, 3, 1],
];

/** A known run with one piece swapped for another kind, or one more in the way. */
function varied(c: Course, ps: Piece[], r: Random): Piece[] | null {
  const i = r.int(0, ps.length - 1);
  const before = ps.slice(0, i);
  const was = run(c, ps);
  const mix = r.pick(MIXES);
  const swap = r.next() < 0.6;
  const base = swap ? ps.filter((_, j) => j !== i) : ps;
  const from = swap ? Math.max(0, was.hits[i] - 0.5) : r.next() * was.time * 0.7;
  const p = candidate(c, base, run(c, swap ? before : ps), r, mix, from);
  return p ? [...base, p] : null;
}

/** Adds runs until the board has `RUNS`, easing off on how distinct they must be. */
async function more({ course: c, runs }: Day): Promise<Day> {
  const r = chance(await deriveSeed('zolvery-puzzles', 'marble-detour', c.name));
  const kept: Way[] = runs.map((ps) => ({ ps, sh: shape(c, ps) }));
  const scored: Way[] = [];
  const consider = (ps: Piece[] | null) => {
    if (!ps || ps.length < 2) return;
    const now = run(c, ps);
    if (!now.solved || now.time > 6.5 || now.hits.some((h) => h < 0) || loopy(c, ps)) return;
    scored.push({ ps, sh: shape(c, ps), score: steady(c, ps) });
  };
  for (let round = 0; kept.length < RUNS; round++) {
    if (round > 40) throw new Error(`No further run through ${c.name}`);
    for (const ps of solve(c, r, MIXES[round % MIXES.length], 8, 30, 5).slice(0, 4)) {
      consider(ps);
      consider(trim(c, ps));
    }
    for (let k = 0; k < 150; k++) consider(varied(c, r.pick(runs), r));
    const ease = Math.min(1, round / 12);
    const fair = scored.filter((x) => x.score! >= 0.3 * (1 - ease));
    while (kept.length < RUNS) {
      const bi = pick(kept, fair, Math.max(4, 22 * (1 - ease)));
      if (bi < 0) break;
      kept.push(fair.splice(bi, 1)[0]);
    }
  }
  return { course: c, runs: [...runs, ...kept.slice(runs.length).map((k) => ordered(c, k.ps))] };
}

const at = process.argv.indexOf('--count');
const trial = at < 0 ? 0 : Number(process.argv[at + 1]);
const count = trial || NAMES.length;
const r = chance(await deriveSeed('zolvery-puzzles', 'marble-detour'));
const lines: string[] = [];
let tries = 0;
const began = Date.now();
const file = resolve('games/marble-detour/boards.txt');
while (lines.length < count) {
  tries++;
  const d = make(r, lines.length % 8);
  if (!d) continue;
  d.course.name = NAMES[lines.length % NAMES.length];
  lines.push(pack(await more(d)));
  if (trial) console.log(lines.at(-1));
}
console.log(`${count} boards in ${tries} tries, ${Date.now() - began} ms`);
if (!trial && process.argv.includes('--yes')) {
  writeFileSync(file, `${lines.join('\n')}\n`);
  console.log(`Wrote ${file}`);
} else console.log(trial ? 'Trial run. Nothing written.' : `Dry run. Add --yes to write ${file}`);
