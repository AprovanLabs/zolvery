import { grid, ORTHO, type Random } from 'zolvery';

export const SIZE = 5;
export const MOVES = 8;
export const RIPE = 16;
export const g = grid(SIZE);

const RAYS = g.cells.map((i) => ORTHO.map((d) => g.ray(i, d)));
/** The cells crossed on the way from each cell to each other, or null. */
const WAYS = g.cells.map((a) =>
  g.cells.map((b) => {
    for (const r of RAYS[a]) {
      const k = r.indexOf(b);
      if (k >= 0) return r.slice(0, k);
    }
    return null;
  }),
);

export interface Field {
  /** Crop values. Zero is bare soil. */
  crops: number[];
  at: number;
}

export interface Walk extends Field {
  /** What each move picked. */
  picked: number[];
  score: number;
}

export const grow = (v: number) => Math.min(v * 2, RIPE);
export const way = (from: number, to: number) => WAYS[from][to];
export const canGo = (f: Field, to: number) => f.crops[to] > 0 && WAYS[f.at][to] !== null;
export const targets = (f: Field) => g.cells.filter((i) => canGo(f, i));
export const finished = (w: Walk) => w.picked.length >= MOVES || !targets(w).length;

function cross(crops: number[], from: number, to: number) {
  const out = crops.slice();
  const w = WAYS[from][to]!;
  for (let k = 0; k < w.length; k++) if (out[w[k]] > 0) out[w[k]] = grow(out[w[k]]);
  out[to] = 0;
  return out;
}

export function walk(f: Field, path: readonly number[]): Walk {
  let { crops, at } = f;
  const picked: number[] = [];
  let score = 0;
  for (const to of path) {
    picked.push(crops[to]);
    score += crops[to];
    crops = cross(crops, at, to);
    at = to;
  }
  return { crops, at, picked, score };
}

export function plant(random: Random): Field {
  // Seven of each size and three bare plots, so every field holds the same.
  const crops = random.shuffle([0, 0, 0, ...Array.from({ length: 21 }, (_, i) => (i % 3) + 1)]);
  const at = random.int(0, g.size - 1);
  crops.splice(at, 0, 0);
  return { crops, at };
}

interface Line {
  crops: number[];
  at: number;
  score: number;
  worth: number;
  first: number;
}

const SIZES = [16, 12, 8, 6, 4, 3, 2, 1];
const counts = Array(RIPE + 1).fill(0);

/** What the best `n` crops still standing add up to. */
function standing(crops: number[], n: number) {
  for (let i = 0; i < SIZES.length; i++) counts[SIZES[i]] = 0;
  for (let i = 0; i < crops.length; i++) if (crops[i]) counts[crops[i]]++;
  let sum = 0;
  let need = n;
  for (let i = 0; i < SIZES.length && need > 0; i++) {
    const v = SIZES[i];
    const k = Math.min(counts[v], need);
    sum += k * v;
    need -= k;
  }
  return sum;
}

/** A strong route from here, found by keeping the `width` best partial routes. */
export function plan(f: Field, moves: number, width: number): { score: number; first: number } {
  let beam: Line[] = [{ crops: f.crops, at: f.at, score: 0, worth: 0, first: -1 }];
  let best = { score: 0, first: -1 };
  for (let left = moves - 1; left >= 0 && beam.length; left--) {
    const next: Line[] = [];
    for (const l of beam) {
      const rays = RAYS[l.at];
      for (let d = 0; d < 4; d++) {
        const r = rays[d];
        for (let k = 0; k < r.length; k++) {
          const to = r[k];
          if (!l.crops[to]) continue;
          const score = l.score + l.crops[to];
          const first = l.first < 0 ? to : l.first;
          if (score > best.score) best = { score, first };
          if (!left) continue;
          const crops = cross(l.crops, l.at, to);
          next.push({ crops, at: to, score, first, worth: score + standing(crops, left) });
        }
      }
    }
    next.sort((a, b) => b.worth - a.worth);
    const seen = new Set<string>();
    beam = [];
    for (let i = 0; i < next.length && beam.length < width; i++) {
      const key = `${next[i].at}:${next[i].crops.join()}`;
      if (seen.has(key)) continue;
      seen.add(key);
      beam.push(next[i]);
    }
  }
  return best;
}
