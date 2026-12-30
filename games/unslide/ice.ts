// Rules and solver for Unslide. A pond is written one character per square:
// '.' ice, '#' a rock, 'o' a mark where some stone started, and a digit for a
// stone that slid that many squares to get there.
import { type GridShape, grid, ORTHO, type Solutions, sharedSteps, solutions } from 'zolvery';

export interface Pond {
  size: number;
  rocks: number[];
  /** Where each stone stopped. */
  stops: number[];
  /** How far each stone slid. */
  far: number[];
  /** Squares where some stone is known to have started. */
  marks: number[];
}

export type Pull = [stone: number, to: number];

export interface Ice extends Pond {
  steps: Pull[];
}

const shapes = new Map<number, GridShape>();
export function shapeOf(n: number): GridShape {
  let g = shapes.get(n);
  if (!g) {
    g = grid(n);
    shapes.set(n, g);
  }
  return g;
}

export function read(text: string): Pond {
  const size = Math.round(Math.sqrt(text.length));
  if (size * size !== text.length || size < 3 || size > 9 || !/^[.#o1-8]+$/.test(text)) {
    throw new Error('A pond is a square of 3 to 9 using . # o and digits');
  }
  const pond: Pond = { size, rocks: [], stops: [], far: [], marks: [] };
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (c === '#') pond.rocks.push(i);
    else if (c === 'o') pond.marks.push(i);
    else if (c !== '.') {
      pond.stops.push(i);
      pond.far.push(Number(c));
    }
  }
  if (!pond.stops.length || pond.stops.length > 12) throw new Error('A pond has 1 to 12 stones');
  return pond;
}

/** Where every stone is now. */
export function places({ stops, steps }: Ice): number[] {
  const at = stops.slice();
  for (const [k, to] of steps) at[k] = to;
  return at;
}

export const pulled = ({ steps }: Ice, k: number) => steps.some((p) => p[0] === k);

function blocked(p: Pond, at: number[]): number[] {
  const b = shapeOf(p.size).fill(0);
  for (const r of p.rocks) b[r] = 1;
  for (const c of at) b[c] = 1;
  return b;
}

/** Squares a stone could have come from, given what blocks the ice now. */
function origins(g: GridShape, b: number[], from: number, far: number): number[] {
  const out: number[] = [];
  for (let d = 0; d < 4; d++) {
    // It slid in direction d, so whatever stopped it lies that way.
    const wall = g.step(from, ORTHO[d]);
    if (wall >= 0 && !b[wall]) continue;
    const back = ORTHO[(d + 2) % 4];
    let c = from;
    for (let s = 0; s < far; s++) {
      c = g.step(c, back);
      if (c < 0 || b[c]) {
        c = -1;
        break;
      }
    }
    if (c >= 0) out.push(c);
  }
  return out;
}

export function options(ice: Ice): Pull[] {
  const g = shapeOf(ice.size);
  const at = places(ice);
  const b = blocked(ice, at);
  const out: Pull[] = [];
  for (let k = 0; k < at.length; k++) {
    if (pulled(ice, k)) continue;
    for (const to of origins(g, b, at[k], ice.far[k])) out.push([k, to]);
  }
  return out;
}

export function problem(ice: Ice, pull: unknown): string {
  if (!Array.isArray(pull) || pull.length !== 2) return 'Choose a stone';
  const [k, to] = pull;
  if (!Number.isInteger(k) || k < 0 || k >= ice.stops.length) return 'Choose a stone';
  if (pulled(ice, k)) return 'That stone is already back';
  if (!options(ice).some((p) => p[0] === k && p[1] === to)) {
    return "That stone couldn't have come from there";
  }
  return '';
}

/** Marks no stone has gone back to. */
export function bare(ice: Ice): number[] {
  return ice.marks.filter((m) => !ice.steps.some((p) => p[1] === m));
}

export const finished = (ice: Ice) => ice.steps.length === ice.stops.length && !bare(ice).length;

/** Looks for ways to rewind the rest, counting each starting arrangement once. */
export function search(ice: Ice, limit = 2, most = 3000): Solutions<Pull[]> & { tried: number } {
  const g = shapeOf(ice.size);
  const at = places(ice);
  const b = blocked(ice, at);
  const n = at.length;
  const done = at.map((_, k) => pulled(ice, k));
  const marked = b.map(() => 0);
  for (const m of ice.marks) marked[m] = 1;
  let missing = bare(ice).length;
  const seq: Pull[] = [];
  const seen = new Set<string>();
  const found = solutions<Pull[], Pull>(
    {
      choices() {
        const left = n - ice.steps.length - seq.length;
        if (missing > left) return [];
        // The same stones in the same places lead to the same answers.
        let key = '';
        for (let k = 0; k < n; k++) key += done[k] ? `${at[k]},` : '.,';
        if (seen.has(key)) return [];
        seen.add(key);
        if (!left) return null;
        const out: Pull[] = [];
        for (let k = 0; k < n; k++) {
          if (done[k]) continue;
          for (const to of origins(g, b, at[k], ice.far[k])) out.push([k, to]);
        }
        return out;
      },
      play(p) {
        const [k, to] = p;
        b[at[k]] = 0;
        b[to] = 1;
        at[k] = to;
        done[k] = true;
        missing -= marked[to];
        seq.push(p);
      },
      undo([k, to]) {
        seq.pop();
        missing += marked[to];
        done[k] = false;
        at[k] = ice.stops[k];
        b[to] = 0;
        b[at[k]] = 1;
      },
      answer: () => seq.slice(),
    },
    limit,
    most,
  );
  return { ...found, tried: seen.size };
}

/** One more rewind toward the answer, taking back wrong ones first. */
export function help(ice: Ice & { solution: Pull[] }): Pull[] {
  const { solution } = ice;
  const goal = places({ ...ice, steps: solution });
  let keep = 0;
  while (keep < ice.steps.length && goal[ice.steps[keep][0]] === ice.steps[keep][1]) keep++;
  const kept = ice.steps.slice(0, keep);
  const same = sharedSteps(kept, solution);
  if (same === keep) return solution.slice(0, keep + 1);
  // Stones can often go back in another order.
  const [next] = search({ ...ice, steps: kept }, 1, 600).list;
  if (next) return [...kept, next[0]];
  return solution.slice(0, same + 1);
}
