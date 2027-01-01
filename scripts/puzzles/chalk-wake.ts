// Generates Harbor Thief puzzles: sets lanterns patrolling, sails a skiff in
// from the edge past them, and adds thefts and barges until only that wake fits.
import type { Random, Strength } from 'zolvery';
import {
  apart,
  g,
  lanternAt,
  lit,
  NEAR,
  type Night,
  onEdge,
  options,
  reach,
  SIZE,
  search,
  type Theft,
  turn,
  write,
} from '../../games/chalk-wake/wake';
import { fill } from './bank';

// `forks` counts the hours with a choice, `tricky` those where heading straight
// for the next theft doesn't settle it, and `luck` how often guessing solves it.
const LEVELS = {
  easy: {
    hours: [7, 8],
    loops: 1,
    thefts: [2, 3],
    barges: 7,
    forks: [2, 4],
    tricky: 0,
    luck: [0.12, 0.4],
    deep: 3,
    gap: 5,
    cap: 200,
  },
  medium: {
    hours: [11, 13],
    loops: 2,
    thefts: [3, 4],
    barges: 8,
    forks: [5, 8],
    tricky: 2,
    luck: [0.015, 0.07],
    deep: 5,
    gap: 6,
    cap: 600,
  },
  hard: {
    hours: [13, 15],
    loops: 2,
    thefts: [3, 5],
    barges: 9,
    forks: [7, 12],
    tricky: 4,
    luck: [0, 0.02],
    deep: 7,
    gap: 7,
    cap: 1500,
  },
};

/** Every rectangular loop on the board, clockwise. */
const RINGS: number[][] = [];
for (const [h, w] of [
  [2, 2],
  [2, 3],
  [3, 2],
  [3, 3],
  [2, 4],
  [4, 2],
  [3, 4],
  [4, 3],
]) {
  for (let r = 0; r + h <= SIZE; r++) {
    for (let c = 0; c + w <= SIZE; c++) {
      const ring: number[] = [];
      for (let x = 0; x < w; x++) ring.push(g.at(r, c + x));
      for (let y = 1; y < h; y++) ring.push(g.at(r + y, c + w - 1));
      for (let x = w - 2; x >= 0; x--) ring.push(g.at(r + h - 1, c + x));
      for (let y = h - 2; y > 0; y--) ring.push(g.at(r + y, c));
      RINGS.push(ring);
    }
  }
}

/** Lantern loops spread over the board. */
function patrols(count: number, random: Random): number[][] {
  const loops: number[][] = [];
  for (const ring of random.shuffle(RINGS)) {
    if (loops.length === count) break;
    if (ring.length === 4 && random.next() < 0.7) continue;
    if (loops.some((l) => l.some((a) => ring.some((b) => g.distance(a, b) < 3)))) continue;
    const way = random.next() < 0.5 ? ring : ring.slice().reverse();
    const s = random.int(0, way.length - 1);
    loops.push(way.slice(s).concat(way.slice(0, s)));
  }
  return loops;
}

/** A winding wake from the edge that keeps out of the light, indexed by hour. */
function sail(hours: number, loops: number[][], random: Random): number[] | null {
  const starts = g.cells.filter((i) => onEdge(i) && !lit(loops, i, 0));
  if (!starts.length) return null;
  const route = [random.pick(starts)];
  let turns = 0;
  let close = 0;
  while (route.length <= hours) {
    const h = route.length;
    const at = route[h - 1];
    const was = h > 1 ? at - route[h - 2] : 0;
    const ways: number[] = [];
    for (const j of NEAR[at]) {
      if (route.includes(j) || lit(loops, j, h)) continue;
      let weight = onEdge(j) ? 1 : 4;
      if (j - at === was) weight += 2;
      if (loops.some((l) => g.distance(lanternAt(l, h), j) === 2)) weight += 3;
      // Keep some room around the wake.
      if (NEAR[j].filter((k) => route.includes(k)).length > 1) weight = 1;
      for (let k = 0; k < weight; k++) ways.push(j);
    }
    if (!ways.length) return null;
    const j = random.pick(ways);
    if (was && j - at !== was) turns++;
    if (loops.some((l) => g.distance(lanternAt(l, h), j) === 2)) close++;
    route.push(j);
  }
  const end = route[hours];
  if (onEdge(end) || apart(route[0], end) < 4) return null;
  if (turns < hours * 0.35 || close < hours * 0.3) return null;
  return route;
}

/** How many wakes fit, ignoring crossings. Quick to count. */
function spread(n: Night): number {
  const can = reach(n);
  let row = g.fill(0);
  row[n.caught] = can[n.hours][n.caught];
  for (let h = n.hours - 1; h >= 0; h--) {
    const next = g.fill(0);
    for (let i = 0; i < row.length; i++) {
      if (!row[i]) continue;
      for (const j of NEAR[i]) if (can[h][j]) next[j] += row[i];
    }
    row = next;
  }
  return row.reduce((a, b) => a + b, 0);
}

/** How often random legal steps solve the night, and how the right wake feels. */
function feel(n: Night, steps: number[]) {
  const memo = (path: number[], depth: number): { p: number; deep: number } => {
    if (path.length === n.hours) return { p: 1, deep: depth };
    const ways = options({ ...n, steps: path });
    let p = 0;
    let deep = depth;
    for (const i of ways) {
      const r = memo([...path, i], depth + 1);
      p += r.p / ways.length;
      deep = Math.max(deep, r.deep);
    }
    return { p, deep };
  };
  let luck = 1;
  let forks = 0;
  let tricky = 0;
  let deep = 0;
  for (let k = 0; k < steps.length; k++) {
    const path = steps.slice(0, k);
    const ways = options({ ...n, steps: path });
    if (ways.length < 2) continue;
    forks++;
    for (const i of ways) {
      if (i === steps[k]) continue;
      deep = Math.max(deep, memo([...path, i], 1).deep);
    }
    luck /= ways.length;
    const next = n.thefts.filter((t) => t.hour < n.hours - k).sort((a, b) => b.hour - a.hour)[0];
    if (!next) tricky++;
    else {
      const far = ways.map((i) => apart(i, next.barge));
      const least = Math.min(...far);
      if (apart(steps[k], next.barge) > least || far.filter((d) => d === least).length > 1) {
        tricky++;
      }
    }
  }
  return { luck, forks, tricky, deep };
}

function make(level: Strength, random: Random): string | null {
  const o = LEVELS[level];
  const hours = random.int(o.hours[0], o.hours[1]);
  const loops = patrols(o.loops, random);
  if (loops.length < o.loops) return null;
  let route: number[] | null = null;
  for (let k = 0; k < 20 && !route; k++) route = sail(hours, loops, random);
  if (!route) return null;
  const n: Night = { hours, caught: route[hours], barges: [], thefts: [], loops };
  const taken = new Set([...route, ...n.loops.flat()]);
  const open = (i: number) => !taken.has(i) && !n.barges.includes(i);
  const steps = route.slice(0, hours).reverse();

  const want = random.int(o.thefts[0], o.thefts[1]);
  let left = spread(n);
  const addTheft = (): boolean => {
    let best: Theft | null = null;
    let top = Infinity;
    for (let h = 1; h < hours; h++) {
      if (n.thefts.some((t) => Math.abs(t.hour - h) < 2)) continue;
      for (const b of NEAR[route[h]]) {
        if (!open(b)) continue;
        const t = { barge: b, hour: h };
        const after = spread({ ...n, barges: [...n.barges, b], thefts: [...n.thefts, t] });
        // Cut the field down, without pinning everything at once.
        const score = Math.log(after + 1) + random.next() * 1.5;
        if (score < top) {
          top = score;
          best = t;
        }
      }
    }
    if (!best) return false;
    n.thefts.push(best);
    n.barges.push(best.barge);
    left = spread(n);
    return true;
  };
  const addBarge = (): boolean => {
    let best = -1;
    let top = left;
    for (const b of random.shuffle(g.cells)) {
      if (!open(b)) continue;
      const after = spread({ ...n, barges: [...n.barges, b] });
      if (after < top) {
        top = after;
        best = b;
      }
    }
    if (best < 0) return false;
    n.barges.push(best);
    left = top;
    return true;
  };

  for (let k = 0; k < want; k++) if (!addTheft()) return null;
  const one = () => {
    const r = search(n, 2, o.cap * 2);
    return !r.cut && r.found === 1;
  };
  while (!one()) {
    const barge = n.barges.length < o.barges && (left < 40 || n.thefts.length >= o.thefts[1]);
    if (barge && addBarge()) continue;
    if (n.thefts.length < o.thefts[1] && addTheft()) continue;
    if (n.barges.length < o.barges && addBarge()) continue;
    return null;
  }

  // Both lanterns and thefts must matter.
  for (let k = 0; k < n.loops.length; k++) {
    const r = search({ ...n, loops: n.loops.filter((_, j) => j !== k) }, 2, 2000);
    if (!r.cut && r.found < 2) return null;
  }
  let idle = 0;
  for (const t of n.thefts) {
    const r = search({ ...n, thefts: n.thefts.filter((x) => x !== t) }, 2, 2000);
    if (!r.cut && r.found < 2 && ++idle > 1) return null;
  }
  if (search(n, 2, o.cap).cut) return null;

  // A few more barges, away from the wake, fill out the flotilla.
  const spare = random.shuffle(g.cells.filter((i) => open(i) && !onEdge(i)));
  for (const b of spare) {
    if (n.barges.length >= o.barges - 2) break;
    if (NEAR[b].some((j) => n.barges.includes(j))) continue;
    n.barges.push(b);
  }

  const marks = [0, ...n.thefts.map((t) => t.hour).sort((a, b) => a - b), hours];
  if (marks.some((h, k) => k > 0 && h - marks[k - 1] > o.gap)) return null;

  const { luck, forks, tricky, deep } = feel(n, steps);
  if (forks < o.forks[0] || forks > o.forks[1] || tricky < o.tricky) return null;
  if (luck < o.luck[0] || luck > o.luck[1] || deep > o.deep) return null;
  return write(n);
}

await fill('chalk-wake', {
  make,
  same: (p) => [0, 1, 2, 3, 4, 5, 6, 7].map((w) => turn(p, w)).sort()[0],
});
