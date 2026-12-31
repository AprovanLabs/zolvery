// A garden crossed with a leaky watering can. Every step drips once.
import { grid, ORTHO, turnBoard } from 'zolvery';

export const N = 5;
export const g = grid(N);
export const ROCK = -1;
/** Points for a flower in bloom, by the drops it needs. */
export const WORTH = [0, 1, 3, 6];

export interface Garden {
  /** Per cell: 0 soil, ROCK, or the drops a flower needs. */
  bed: number[];
  tap: number;
  drops: number;
}

export interface Walk {
  at: number;
  wet: number[];
  left: number;
  score: number;
  blooms: number;
}

/** Where the can may go next. It never steps straight back. */
export function ahead(gd: Garden, steps: readonly number[]): number[] {
  const n = steps.length;
  if (n >= gd.drops) return [];
  const at = n ? steps[n - 1] : gd.tap;
  const back = n > 1 ? steps[n - 2] : n ? gd.tap : -1;
  return g.neighbors(at).filter((i) => i !== back && gd.bed[i] !== ROCK);
}

export function walk(gd: Garden, steps: readonly number[]): Walk {
  const wet = g.fill(0);
  for (const i of steps) wet[i]++;
  let score = 0;
  let blooms = 0;
  for (const i of g.cells)
    if (gd.bed[i] > 0 && wet[i] === gd.bed[i]) {
      score += WORTH[gd.bed[i]];
      blooms++;
    }
  return {
    at: steps.length ? steps[steps.length - 1] : gd.tap,
    wet,
    left: gd.drops - steps.length,
    score,
    blooms,
  };
}

const DIRS = 'urdl';

/** `bed drops route`: 25 characters (`.` soil, `#` rock, `T` tap, digits), then the best route. */
export function read(text: string, way = 0): Garden & { best: number[] } {
  const [cells, drops, route] = text.split(' ');
  const raw = [...cells];
  const steps: number[] = [];
  let at = raw.indexOf('T');
  for (const d of route) {
    at = g.step(at, ORTHO[DIRS.indexOf(d)]);
    steps.push(at);
  }
  const map = turnBoard(g.cells, N, N, way);
  const to = (i: number) => map.indexOf(i);
  const turned = turnBoard(raw, N, N, way);
  return {
    bed: turned.map((c) => (c === '#' ? ROCK : Number(c) || 0)),
    tap: turned.indexOf('T'),
    drops: Number(drops),
    best: steps.map(to),
  };
}

export function write(gd: Garden, route: readonly number[]): string {
  const cells = gd.bed
    .map((v, i) => (i === gd.tap ? 'T' : v === ROCK ? '#' : v ? String(v) : '.'))
    .join('');
  let at = gd.tap;
  let out = '';
  for (const i of route) {
    out += DIRS[ORTHO.findIndex((d) => g.step(at, d) === i)];
    at = i;
  }
  return `${cells} ${gd.drops} ${out}`;
}

/** Heads for the flower that pays best for the drops it takes. */
export function greedy(gd: Garden, steps: readonly number[] = []): number[] {
  const out = steps.slice();
  for (;;) {
    const w = walk(gd, out);
    if (!w.left) return out;
    // Shortest ways that flood nothing in bloom.
    const first = ahead(gd, out);
    const prev = g.fill(-2);
    const dist = g.fill(0);
    prev[w.at] = -1;
    const queue = [w.at];
    for (let k = 0; k < queue.length; k++)
      for (const j of g.neighbors(queue[k])) {
        if (prev[j] !== -2 || gd.bed[j] === ROCK) continue;
        if (k === 0 && !first.includes(j)) continue;
        if (gd.bed[j] > 0 && w.wet[j] === gd.bed[j]) continue;
        prev[j] = queue[k];
        dist[j] = dist[queue[k]] + 1;
        queue.push(j);
      }
    let goal = -1;
    let rate = 0;
    for (const i of queue) {
      const need = gd.bed[i] - w.wet[i];
      if (i === w.at || gd.bed[i] <= 0 || need <= 0) continue;
      const cost = dist[i] + 4 * (need - 1);
      if (cost > w.left) continue;
      const r = WORTH[gd.bed[i]] / cost;
      if (r > rate) [goal, rate] = [i, r];
    }
    if (goal < 0) return out;
    const way: number[] = [];
    for (let i = goal; i !== w.at; i = prev[i]) way.unshift(i);
    out.push(...way);
  }
}
