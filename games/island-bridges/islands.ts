// Rules and solver for Island Bridges. A sea is written as a square of
// characters, one per cell: `.` for water and a digit for an island.

import { type Solutions, solutions } from 'zolvery';

export interface Sea {
  size: number;
  /** The cell of each island. */
  at: number[];
  /** Bridges each island needs. */
  need: number[];
}

export interface Span {
  a: number;
  b: number;
  /** Water between the islands. */
  over: number[];
  flat: boolean;
  crosses: number[];
}

export interface Chart {
  spans: Span[];
  /** Spans leaving each island. */
  from: number[][];
  /** Island in each cell, or -1. */
  isle: number[];
}

export function read(text: string): Sea {
  const size = Math.round(Math.sqrt(text.length));
  if (size * size !== text.length || size < 3 || size > 12 || !/^[.1-8]+$/.test(text)) {
    throw new Error('A sea is a square of 3 to 12 using . and digits 1 to 8');
  }
  const sea: Sea = { size, at: [], need: [] };
  for (let i = 0; i < text.length; i++) {
    if (text[i] === '.') continue;
    sea.at.push(i);
    sea.need.push(Number(text[i]));
  }
  if (sea.at.length < 2) throw new Error('A sea needs at least two islands');
  const { isle } = chart(sea);
  for (const i of sea.at) {
    if (((i + 1) % size && isle[i + 1] >= 0) || (i + size < text.length && isle[i + size] >= 0)) {
      throw new Error('Islands need water between them');
    }
  }
  return sea;
}

export function spell(sea: Sea): string {
  const out: string[] = new Array(sea.size * sea.size).fill('.');
  sea.at.forEach((i, k) => {
    out[i] = String(sea.need[k]);
  });
  return out.join('');
}

let last: { key: string; chart: Chart } | null = null;

export function chart(sea: Sea): Chart {
  const key = `${sea.size}:${sea.at.join()}`;
  if (last?.key === key) return last.chart;
  const n = sea.size;
  const isle: number[] = new Array(n * n).fill(-1);
  sea.at.forEach((i, k) => {
    isle[i] = k;
  });
  const spans: Span[] = [];
  const from: number[][] = sea.at.map(() => []);
  const flatOver: number[] = new Array(n * n).fill(-1);
  sea.at.forEach((i, a) => {
    const over: number[] = [];
    for (let j = i + 1; j % n; j++) {
      if (isle[j] >= 0) {
        for (const c of over) flatOver[c] = spans.length;
        spans.push({ a, b: isle[j], over, flat: true, crosses: [] });
        break;
      }
      over.push(j);
    }
  });
  sea.at.forEach((i, a) => {
    const over: number[] = [];
    const crosses: number[] = [];
    for (let j = i + n; j < n * n; j += n) {
      if (isle[j] >= 0) {
        for (const c of crosses) spans[c].crosses.push(spans.length);
        spans.push({ a, b: isle[j], over, flat: false, crosses });
        break;
      }
      over.push(j);
      if (flatOver[j] >= 0) crosses.push(flatOver[j]);
    }
  });
  spans.forEach((sp, e) => {
    from[sp.a].push(e);
    from[sp.b].push(e);
  });
  last = { key, chart: { spans, from, isle } };
  return last.chart;
}

export function totals(c: Chart, cells: readonly number[]): number[] {
  const out = c.from.map(() => 0);
  c.spans.forEach((sp, e) => {
    out[sp.a] += cells[e];
    out[sp.b] += cells[e];
  });
  return out;
}

export const blocked = (c: Chart, cells: readonly number[], e: number) =>
  c.spans[e].crosses.some((x) => cells[x] > 0);

/** Building a bridge takes down any that cross it. */
export function write(cells: number[], e: number, v: number, sea: Sea) {
  if (v) for (const x of chart(sea).spans[e].crosses) cells[x] = 0;
  cells[e] = v;
}

/** The group each island belongs to. */
export function groups(c: Chart, joined: (e: number) => boolean): number[] {
  const g = c.from.map((_, k) => k);
  const root = (k: number): number => {
    while (g[k] !== k) k = g[k] = g[g[k]];
    return k;
  };
  c.spans.forEach((sp, e) => {
    if (joined(e)) g[root(sp.a)] = root(sp.b);
  });
  return g.map((_, k) => root(k));
}

export const together = (g: number[]) => g.every((x) => x === g[0]);

/** Narrows the least and most bridges on each span. False at a dead end. */
export function narrow(sea: Sea, c: Chart, lo: number[], hi: number[]): boolean {
  const { spans, from } = c;
  const count = from.length;
  for (let moved = true; moved; ) {
    moved = false;
    for (let e = 0; e < spans.length; e++) {
      if (!lo[e]) continue;
      for (const x of spans[e].crosses) {
        if (lo[x]) return false;
        if (hi[x]) {
          hi[x] = 0;
          moved = true;
        }
      }
    }
    for (let k = 0; k < count; k++) {
      let min = 0;
      let max = 0;
      for (const e of from[k]) {
        min += lo[e];
        max += hi[e];
      }
      const need = sea.need[k];
      if (min > need || max < need) return false;
      for (const e of from[k]) {
        const most = need - (min - lo[e]);
        if (most < hi[e]) {
          max -= hi[e] - most;
          hi[e] = most;
          moved = true;
        }
        const least = need - (max - hi[e]);
        if (least > lo[e]) {
          min += least - lo[e];
          lo[e] = least;
          moved = true;
        }
      }
    }
    if (moved) continue;

    // No group may close itself off from the rest.
    const g = groups(c, (e) => lo[e] > 0);
    if (together(g)) continue;
    if (!together(groups(c, (e) => hi[e] > 0))) return false;
    const spare = g.map(() => 0);
    const size = g.map(() => 0);
    for (let k = 0; k < count; k++) {
      size[g[k]]++;
      spare[g[k]] += sea.need[k];
      for (const e of from[k]) spare[g[k]] -= lo[e];
    }
    for (let k = 0; k < count; k++) if (!spare[g[k]]) return false;
    const exits = g.map(() => -1);
    const ways = g.map(() => 0);
    for (let e = 0; e < spans.length; e++) {
      if (hi[e] === lo[e]) continue;
      const ga = g[spans[e].a];
      const gb = g[spans[e].b];
      if (ga !== gb) {
        ways[ga]++;
        ways[gb]++;
        exits[ga] = exits[gb] = e;
      }
      const add = hi[e] - lo[e];
      const closes =
        ga === gb
          ? 2 * add === spare[ga]
          : add === spare[ga] && add === spare[gb] && size[ga] + size[gb] < count;
      if (closes) {
        hi[e]--;
        moved = true;
      }
    }
    if (moved) continue;
    for (let k = 0; k < count; k++) {
      if (ways[k] === 1 && !lo[exits[k]]) {
        lo[exits[k]] = 1;
        moved = true;
      }
    }
  }
  return true;
}

export const openSea = (sea: Sea, c: Chart) => ({
  lo: c.spans.map(() => 0),
  hi: c.spans.map((sp) => Math.min(2, sea.need[sp.a], sea.need[sp.b])),
});

export function search(sea: Sea, limit = 2, nodes = 300): Solutions<number[]> {
  const c = chart(sea);
  let { lo, hi } = openSea(sea, c);
  const past: [number[], number[]][] = [];
  return solutions<number[], [number, number]>(
    {
      choices() {
        if (!narrow(sea, c, lo, hi)) return [];
        let best = -1;
        for (let e = 0; e < lo.length; e++)
          if (hi[e] > lo[e] && (best < 0 || hi[e] - lo[e] < hi[best] - lo[best])) best = e;
        if (best < 0) return null;
        const out: [number, number][] = [];
        for (let v = lo[best]; v <= hi[best]; v++) out.push([best, v]);
        return out;
      },
      play([e, v]) {
        past.push([lo.slice(), hi.slice()]);
        lo[e] = hi[e] = v;
      },
      undo() {
        [lo, hi] = past.pop()!;
      },
      answer: () => lo.slice(),
    },
    limit,
    nodes,
  );
}

/** A span the player could work out next. */
export function next(s: Sea & { cells: number[]; solution: number[] }): number {
  const c = chart(s);
  const { lo, hi } = openSea(s, c);
  for (let e = 0; e < lo.length; e++) lo[e] = Math.min(s.cells[e], s.solution[e]);
  if (!narrow(s, c, lo, hi)) return -1;
  return lo.findIndex((v, e) => v > s.cells[e] && v === s.solution[e]);
}

// The bank stores each island as the water before it and its count.
const DIGITS = '0123456789abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ';

export function pack(sea: Sea): string {
  let out = DIGITS[sea.size];
  let last = -1;
  sea.at.forEach((i, k) => {
    let gap = i - last - 1;
    for (; gap >= DIGITS.length; gap -= DIGITS.length) out += '-';
    out += DIGITS[gap] + sea.need[k];
    last = i;
  });
  return out;
}

export function unpack(text: string): Sea {
  const sea: Sea = { size: DIGITS.indexOf(text[0]), at: [], need: [] };
  let at = 0;
  for (let k = 1; k < text.length; k++) {
    if (text[k] === '-') {
      at += DIGITS.length;
      continue;
    }
    at += DIGITS.indexOf(text[k]);
    sea.at.push(at++);
    sea.need.push(Number(text[++k]));
  }
  return sea;
}
