// Makes a valley: a winding route, a landmark at each bend, and a second copy
// of the map with a few of those landmarks wrong.
import { type Dir, flood, generate, grid, ORTHO, type Random, scatter } from 'zolvery';

export const ROWS = 9;
export const COLS = 8;
export const g = grid(ROWS, COLS);

export const KINDS = [
  'pond',
  'barn',
  'windmill',
  'tower',
  'tree',
  'tent',
  'well',
  'mountain',
  'lighthouse',
  'haystack',
] as const;
export type Kind = (typeof KINDS)[number];

export interface Landmark {
  kind: Kind;
  at: number;
}

/** One difference on the followers' map. `was` and `now` are -1 where the landmark is absent. */
export interface Mistake {
  kind: Kind;
  how: 'missing' | 'moved' | 'doubled';
  was: number;
  now: number;
}

export interface Valley {
  /** The guide's route, from the start to the finish. */
  route: number[];
  /** What the guide sees. Each kind appears once. */
  marks: Landmark[];
  mistakes: Mistake[];
}

/** How many landmarks the guide's map holds. */
const MARKS = 9;
const NEAR = g.cells.map((i) => g.neighbors(i));
const BOARD = { size: g.size, neighbors: (i: number) => NEAR[i] };

export const walk = (a: number, b: number) =>
  Math.abs(g.row(a) - g.row(b)) + Math.abs(g.col(a) - g.col(b));

/** The followers' copy of the map. */
export function wrongMarks(v: Pick<Valley, 'marks' | 'mistakes'>): Landmark[] {
  const out: Landmark[] = [];
  for (const m of v.marks) {
    const x = v.mistakes.find((k) => k.kind === m.kind);
    if (!x || x.how === 'doubled') out.push(m);
    if (x && x.now >= 0) out.push({ kind: m.kind, at: x.now });
  }
  return out;
}

/** Indexes of the cells where a route turns. */
export function bends(route: readonly number[]): number[] {
  const out: number[] = [];
  for (let k = 1; k < route.length - 1; k++)
    if (route[k] - route[k - 1] !== route[k + 1] - route[k]) out.push(k);
  return out;
}

const dirOf = (a: number, b: number): Dir => [g.row(b) - g.row(a), g.col(b) - g.col(a)];

/** A route of straight legs that never runs alongside itself. */
function wander(r: Random): number[] | null {
  const start = g.at(r.int(ROWS - 2, ROWS - 1), r.int(1, COLS - 2));
  const route = [start];
  const on = new Uint8Array(g.size);
  on[start] = 1;
  const legs = r.int(4, 6);
  let d: Dir = r.next() < 0.75 ? ORTHO[0] : g.col(start) < COLS / 2 ? ORTHO[1] : ORTHO[3];
  let hooked = false;
  for (let leg = 0; leg < legs; leg++) {
    const head = route[route.length - 1];
    let options: Dir[] = [d];
    if (leg > 0) {
      const turns = r.shuffle<Dir>([
        [d[1], d[0]],
        [-d[1], -d[0]],
      ]);
      // Mostly climbs. One short hook back down keeps the finish a surprise.
      const down = (t: Dir) => t[0] === 1;
      options = turns.filter((t) => !down(t));
      if (!hooked && leg >= 2 && r.next() < 0.35) options.unshift(turns.find(down) ?? d);
      options = options.filter((t) => t !== d);
    }
    let laid = false;
    for (const t of options) {
      const most = t[0] === 1 ? 2 : t[0] ? 4 : 5;
      const want = r.int(2, most);
      const cells: number[] = [];
      let c = head;
      while (cells.length < want) {
        const n = g.step(c, t);
        if (n < 0 || on[n] || NEAR[n].some((m) => m !== c && on[m])) break;
        cells.push(n);
        c = n;
      }
      if (cells.length < 2) continue;
      for (const n of cells) {
        on[n] = 1;
        route.push(n);
      }
      if (t[0] === 1) hooked = true;
      d = t;
      laid = true;
      break;
    }
    if (!laid) break;
  }
  const steps = route.length - 1;
  if (steps < 12 || steps > 19 || bends(route).length < 3) return null;
  // A route that only hugs one edge leaves half the valley unused.
  const cols = route.map((c) => g.col(c));
  const rows = route.map((c) => g.row(c));
  if (Math.max(...cols) - Math.min(...cols) < 4 || Math.max(...rows) - Math.min(...rows) < 4)
    return null;
  return route;
}

const apart = (a: number, b: number) => g.distance(a, b);

/** Whether every open cell can be reached from the start. */
function joined(start: number, marks: readonly Landmark[]) {
  const shut = new Uint8Array(g.size);
  for (const m of marks) shut[m.at] = 1;
  return flood(BOARD, start, (i) => !shut[i]).length === g.size - marks.length - 1;
}

function attempt(r: Random, count: number): Valley | null {
  const route = wander(r);
  if (!route) return null;
  const on = new Uint8Array(g.size);
  for (const c of route) on[c] = 1;
  const taken: number[] = [];
  const free = (c: number, gap = 2) =>
    c >= 0 && !on[c] && taken.every((t) => apart(t, c) >= gap) && walk(c, route[0]) > 1;
  const claim = (spots: number[]) => {
    const c = spots.find((s) => free(s));
    if (c === undefined) return -1;
    taken.push(c);
    return c;
  };

  // The finish lies beside a landmark, and so does each bend.
  const end = route[route.length - 1];
  const last = dirOf(route[route.length - 2], end);
  const anchors: number[] = [];
  const stop = claim([g.step(end, last), ...r.shuffle(NEAR[end])]);
  if (stop >= 0) anchors.push(stop);
  for (const k of bends(route)) {
    const c = route[k];
    const a = dirOf(route[k - 1], c);
    const b = dirOf(c, route[k + 1]);
    const inside = g.step(c, [b[0] - a[0], b[1] - a[1]]);
    const ahead = g.step(c, a);
    const outside = g.step(c, b, -1);
    const spot = claim(r.shuffle([ahead, inside, ahead, outside]));
    if (spot >= 0) anchors.push(spot);
  }
  if (anchors.length < 3) return null;
  const open = g.cells.filter((c) => !on[c] && walk(c, route[0]) > 1);
  taken.push(...scatter(r, MARKS - taken.length, { from: open, gap: 2, apart, taken }));
  if (taken.length < MARKS) return null;

  const kinds = r.shuffle(KINDS);
  // The pond is always somewhere in Wrongpond.
  if (!kinds.slice(0, MARKS).includes('pond')) kinds[0] = 'pond';
  const marks = taken.map((at, i) => ({ kind: kinds[i], at }));
  if (!joined(route[0], marks)) return null;

  const mistakes = mislead(r, route, on, marks, anchors.length, count);
  if (!mistakes) return null;
  const v = { route, marks, mistakes };
  return joined(route[0], wrongMarks(v)) ? v : null;
}

/** Where along the route a cell is passed. */
function passedAt(route: readonly number[], c: number) {
  let best = 0;
  for (let k = 1; k < route.length; k++) if (walk(route[k], c) < walk(route[best], c)) best = k;
  return best;
}

function mislead(
  r: Random,
  route: number[],
  on: Uint8Array,
  marks: Landmark[],
  anchors: number,
  count: number,
): Mistake[] | null {
  const hows = r.shuffle<Mistake['how']>(['missing', 'moved', 'doubled']).slice(0, count);
  const targets = r.shuffle(marks.slice(0, anchors));
  const out: Mistake[] = [];
  const used = marks.map((m) => m.at);
  for (const m of targets) {
    if (out.length === count) break;
    const how = hows[out.length];
    if (how === 'missing') {
      out.push({ kind: m.kind, how, was: m.at, now: -1 });
      continue;
    }
    const k = passedAt(route, m.at);
    const pivot = route[k];
    const spots: number[] = [];
    const good: number[] = [];
    for (const c of g.cells) {
      if (on[c] || walk(c, route[0]) <= 1) continue;
      const far = walk(m.at, c);
      if (how === 'moved' ? far < 2 || far > 4 : far < 4 || far > 7) continue;
      if (used.some((u) => u !== m.at && apart(u, c) < 2) || apart(m.at, c) < 2) continue;
      spots.push(c);
      if (how === 'moved') {
        // Across the route, or further along it, where the same words lead elsewhere.
        const across =
          (g.row(m.at) - g.row(pivot)) * (g.row(c) - g.row(pivot)) +
            (g.col(m.at) - g.col(pivot)) * (g.col(c) - g.col(pivot)) <
          0;
        if (across || Math.abs(passedAt(route, c) - k) >= 2) good.push(c);
      } else {
        // A copy that looks just as likely from where the walker set off.
        const from = route[Math.max(0, k - 3)];
        if (Math.abs(walk(from, c) - walk(from, m.at)) <= 2) good.push(c);
      }
    }
    const pool = good.length ? good : spots;
    if (!pool.length) continue;
    const now = r.pick(pool);
    used.push(now);
    out.push({ kind: m.kind, how, was: how === 'doubled' ? -1 : m.at, now });
  }
  return out.length === count ? out : null;
}

/** A known good valley, for the rare case that no try works. */
export function spareValley(count: number): Valley {
  const route = [66, 58, 50, 51, 52, 53, 54, 46, 38, 30, 29, 28, 27, 19, 11];
  const at = [3, 42, 55, 22, 26, 44, 8, 68, 6];
  const mistakes: Mistake[] = [
    { kind: 'windmill', how: 'moved', was: 55, now: 39 },
    { kind: 'tree', how: 'doubled', was: -1, now: 56 },
    { kind: 'tower', how: 'missing', was: 22, now: -1 },
  ];
  return {
    route,
    marks: at.map((c, i) => ({ kind: KINDS[i], at: c })),
    mistakes: mistakes.slice(0, count),
  };
}

/** A new valley whose second map has `count` mistakes. */
export function makeValley(r: Random, count: number): Valley {
  return generate<Valley>(r, {
    make: (q) => attempt(q, count),
    tries: 30,
    fallback: () => spareValley(count),
  });
}
