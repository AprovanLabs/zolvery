// Rules and solver for Scoop and Spill.
import { flood, grid } from 'zolvery';

export const SIZE = 6;
export const LOW = 1;
export const HIGH = 5;
export const g = grid(SIZE);
export const NEAR: readonly number[][] = g.cells.map((i) => g.neighbors(i));

export interface Hill {
  heights: number[];
  spring: number;
  fields: number[];
  cottages: number[];
  /** How many scoops the player may move. */
  scoops: number;
}

/** Earth moved from one square to another. */
export type Scoop = [from: number, to: number];

export type Dug = Hill & { steps: Scoop[] };

// A hillside is written one character per square, row by row: 1-5 for open
// ground, a-e for the spring, f-j for fields, and k-o for cottages, each run
// standing for heights 1 to 5. Then ':', the number of scoops, and optionally
// '=' with an answer, two characters of 0-9a-z per scoop.
const KINDS = ['12345', 'abcde', 'fghij', 'klmno'];
const SHAPE = /^([1-5a-o]{36}):([1-4])(?:=((?:[0-9a-z]{2})+))?$/;

export function write(h: Hill, answer?: readonly Scoop[]): string {
  const text = h.heights.map((v, i) => {
    const kind = i === h.spring ? 1 : h.fields.includes(i) ? 2 : h.cottages.includes(i) ? 3 : 0;
    return KINDS[kind][v - LOW];
  });
  const tail = answer ? `=${answer.map(([a, b]) => a.toString(36) + b.toString(36)).join('')}` : '';
  return `${text.join('')}:${h.scoops}${tail}`;
}

export function parse(text: string): { hill: Hill; answer: Scoop[] } {
  const m = SHAPE.exec(text);
  if (!m) throw new Error('A hillside is 36 squares of 1-5 and a-o, then : and 1 to 4 scoops');
  const hill: Hill = { heights: [], spring: -1, fields: [], cottages: [], scoops: Number(m[2]) };
  for (const i of g.cells) {
    const kind = KINDS.findIndex((k) => k.includes(m[1][i]));
    hill.heights.push(KINDS[kind].indexOf(m[1][i]) + LOW);
    if (kind === 1) {
      if (hill.spring >= 0) throw new Error('A hillside has one spring');
      hill.spring = i;
    } else if (kind === 2) hill.fields.push(i);
    else if (kind === 3) hill.cottages.push(i);
  }
  if (hill.spring < 0) throw new Error('A hillside has one spring');
  if (!hill.fields.length) throw new Error('A hillside needs a field');
  const answer: Scoop[] = [];
  const tail = m[3] ?? '';
  for (let k = 0; k < tail.length; k += 2) {
    answer.push([Number.parseInt(tail[k], 36), Number.parseInt(tail[k + 1], 36)]);
  }
  return { hill, answer };
}

const anywhere = () => true;

/** The squares water reaches, nearest the spring first, the spring included. */
export function flow(heights: ArrayLike<number>, spring: number): number[] {
  // Water steps only onto neighbors of the same height or lower.
  const downhill = {
    size: g.size,
    neighbors: (i: number) => NEAR[i].filter((j) => heights[j] <= heights[i]),
  };
  return [spring, ...flood(downhill, spring, anywhere)];
}

/** 1 on every wet square. */
export function wetness(heights: ArrayLike<number>, spring: number): Uint8Array {
  const wet = new Uint8Array(g.size);
  for (const i of flow(heights, spring)) wet[i] = 1;
  return wet;
}

export function heightsAfter(h: Hill, steps: readonly Scoop[]): number[] {
  const out = h.heights.slice();
  for (const [a, b] of steps) {
    out[a]--;
    out[b]++;
  }
  return out;
}

export const isOpen = (h: Hill, i: number) =>
  i !== h.spring && !h.fields.includes(i) && !h.cottages.includes(i);

/** Fields left dry plus cottages flooded. */
export function troubles(h: Hill, wet: ArrayLike<number>): number {
  let n = 0;
  for (const i of h.fields) if (!wet[i]) n++;
  for (const i of h.cottages) if (wet[i]) n++;
  return n;
}

export const finished = (s: Dug) => troubles(s, wetness(heightsAfter(s, s.steps), s.spring)) === 0;

function fixedWhy(h: Hill, i: number): string {
  if (i === h.spring) return "The spring can't be moved or filled.";
  if (h.fields.includes(i)) return "Fields can't be dug or filled.";
  if (h.cottages.includes(i)) return "Cottages can't be dug or filled.";
  return '';
}

/** Why no earth can be taken from `i`, or ''. */
export function cantDig(h: Hill, heights: readonly number[], i: number): string {
  return fixedWhy(h, i) || (heights[i] <= LOW ? 'That square is as low as it goes.' : '');
}

/** Why no earth can be put on `i`, or ''. */
export function cantFill(h: Hill, heights: readonly number[], i: number): string {
  return fixedWhy(h, i) || (heights[i] >= HIGH ? 'That square is as high as it goes.' : '');
}

export function problem(s: Dug, step: unknown): string {
  if (!Array.isArray(step) || step.length !== 2 || !g.isCell(step[0]) || !g.isCell(step[1])) {
    return 'Choose two squares';
  }
  const [a, b] = step as Scoop;
  if (a === b) return 'Move the earth to another square';
  if (s.steps.length >= s.scoops) return 'No scoops left. Undo one to try again.';
  const now = heightsAfter(s, s.steps);
  return cantDig(s, now, a) || cantFill(s, now, b);
}

export const apart = (a: number, b: number) =>
  Math.abs(g.row(a) - g.row(b)) + Math.abs(g.col(a) - g.col(b));

/** Turns net changes into scoops, carrying each lowering to the nearest raising. */
function pair(change: ArrayLike<number>): Scoop[] {
  const down: number[] = [];
  const up: number[] = [];
  for (const i of g.cells) {
    for (let k = change[i]; k < 0; k++) down.push(i);
    for (let k = change[i]; k > 0; k--) up.push(i);
  }
  return down.map((a) => {
    let best = 0;
    for (let k = 1; k < up.length; k++) if (apart(a, up[k]) < apart(a, up[best])) best = k;
    return [a, up.splice(best, 1)[0]];
  });
}

function changes(steps: readonly Scoop[]): number[] {
  const out = g.fill(0);
  for (const [a, b] of steps) {
    out[a]--;
    out[b]++;
  }
  return out;
}

/** Keeps whatever the player has right and adds one more scoop. */
export function help(s: Dug & { solution: Scoop[] }): Scoop[] {
  const want = changes(s.solution);
  const kept: Scoop[] = [];
  for (const [a, b] of s.steps) {
    if (want[a] < 0 && want[b] > 0) {
      want[a]++;
      want[b]--;
      kept.push([a, b]);
    }
  }
  return [...kept, pair(want)[0]];
}

// Solving

export interface Answer {
  steps: Scoop[];
  /** How many of the lowerings and raisings the water depends on. */
  needed: number;
  wet: Uint8Array;
}

export interface Found {
  list: Answer[];
  /** True when the search ran out of budget. */
  cut: boolean;
  tried: number;
}

/**
 * Finds up to `limit` ways to solve a hillside with at most `most` scoops.
 * Each way holds only the changes the water depends on, with any spare earth
 * taken from or left on a square where it changes nothing.
 */
export function search(h: Hill, most = h.scoops, limit = 20, nodes = 20000): Found {
  const base = h.heights;
  const now = base.slice();
  const open = g.cells.map((i) => isOpen(h, i));
  const out: Found = { list: [], cut: false, tried: 0 };
  const seen = new Set<string>();
  const edits: number[] = [];
  const wet = new Uint8Array(g.size);
  // Spare earth goes as far from the water as it can.
  const start = flow(base, h.spring);
  const away = g.cells.map((i) => Math.min(...start.map((j) => apart(i, j))));
  const quiet = g.cells.slice().sort((a, b) => away[b] - away[a] || a - b);
  const back = new Int8Array(g.size);
  const queue = new Int8Array(g.size);

  const spread = () => {
    wet.fill(0);
    wet[h.spring] = 1;
    back[h.spring] = -1;
    queue[0] = h.spring;
    let n = 1;
    for (let k = 0; k < n; k++) {
      const i = queue[k];
      for (const j of NEAR[i]) {
        if (wet[j] || now[j] > now[i]) continue;
        wet[j] = 1;
        back[j] = i;
        queue[n++] = j;
      }
    }
  };
  const canLower = (i: number) => open[i] && now[i] > LOW && now[i] <= base[i];
  const canRaise = (i: number) => open[i] && now[i] < HIGH && now[i] >= base[i];

  /** Places `count` spare changes of `by` where they spoil nothing. */
  const spare = (count: number, by: number): boolean => {
    if (!count) return true;
    const before = wet.slice();
    let fallback = -1;
    for (const i of quiet) {
      if (now[i] !== base[i] || !(by < 0 ? canLower(i) : canRaise(i))) continue;
      now[i] += by;
      spread();
      const same = wet.every((w, j) => w === before[j]);
      if (!same && fallback < 0 && !troubles(h, wet)) fallback = i;
      if (same) {
        if (spare(count - 1, by)) return true;
        now[i] -= by;
        break;
      }
      now[i] -= by;
    }
    if (fallback >= 0) {
      now[fallback] += by;
      spread();
      if (spare(count - 1, by)) return true;
      now[fallback] -= by;
    }
    spread();
    return false;
  };

  const record = (down: number, up: number) => {
    const saved = now.slice();
    if (spare(Math.abs(down - up), down < up ? -1 : 1)) {
      out.list.push({
        steps: pair(now.map((v, i) => v - base[i])),
        needed: down + up,
        wet: wet.slice(),
      });
    }
    for (const i of g.cells) now[i] = saved[i];
  };

  const walk = (down: number, up: number) => {
    if (out.tried >= nodes) {
      out.cut = true;
      return;
    }
    out.tried++;
    spread();
    // Every way on must change at least one square in the chosen set.
    let best: Set<number> | null = null;
    const offer = (set: Set<number>) => {
      if (!best || set.size < best.size) best = set;
      return set.size > 0;
    };
    for (const c of h.cottages) {
      if (!wet[c]) continue;
      // Some step on this path has to be cut.
      const set = new Set<number>();
      for (let v = c; back[v] >= 0; v = back[v]) {
        const u = back[v];
        if (up < most && canRaise(v)) set.add(v * 2 + 1);
        if (down < most && canLower(u)) set.add(u * 2);
      }
      if (!offer(set)) return;
    }
    if (h.fields.some((f) => !wet[f])) {
      // Some step out of the water has to be opened.
      const set = new Set<number>();
      for (const u of g.cells) {
        if (!wet[u]) continue;
        for (const v of NEAR[u]) {
          if (wet[v]) continue;
          if (up < most && canRaise(u)) set.add(u * 2 + 1);
          if (down < most && canLower(v)) set.add(v * 2);
        }
      }
      if (!offer(set)) return;
    }
    if (!best) {
      record(down, up);
      return;
    }
    for (const e of best as Set<number>) {
      if (out.cut || out.list.length >= limit) return;
      const i = e >> 1;
      const by = e & 1 ? 1 : -1;
      edits.push(e);
      const key = edits
        .slice()
        .sort((a, b) => a - b)
        .join();
      if (!seen.has(key)) {
        seen.add(key);
        now[i] += by;
        walk(down + (by < 0 ? 1 : 0), up + (by > 0 ? 1 : 0));
        now[i] -= by;
      }
      edits.pop();
    }
  };
  walk(0, 0);
  return out;
}

/** The fewest scoops that solve a hillside, or null. */
export function shortest(h: Hill, nodes = 4000): Scoop[] | null {
  for (let k = 1; k <= h.scoops; k++) {
    const found = search(h, k, 1, nodes);
    if (found.list.length) return found.list[0].steps;
    if (found.cut) return null;
  }
  return null;
}

const known = new WeakMap<Hill, Scoop[]>();

function valid(h: Hill, steps: Scoop[]): boolean {
  const s: Dug = { ...h, steps: [] };
  for (const step of steps) {
    if (problem(s, step)) return false;
    s.steps.push(step);
  }
  return finished(s);
}

/** Reads hillsides and recalls the answers stored with them. */
export function solver(bank: string) {
  const read = (text: string): Hill => {
    const { hill, answer } = parse(text);
    if (finished({ ...hill, steps: [] })) throw new Error('This hillside is solved already');
    if (answer.length) {
      if (!valid(hill, answer)) throw new Error("The answer after = doesn't solve this hillside");
      known.set(hill, answer);
    }
    return hill;
  };
  const solve = (h: Hill): Scoop[] | null => {
    const hit = known.get(h);
    if (hit) return hit;
    const key = `${write(h)}=`;
    const at = bank.startsWith(key) ? 0 : bank.indexOf(`\n${key}`) + 1;
    if (at > 0 || bank.startsWith(key)) {
      const end = bank.indexOf('\n', at);
      return parse(bank.slice(at, end < 0 ? undefined : end)).answer;
    }
    return shortest(h);
  };
  return { read, solve };
}
