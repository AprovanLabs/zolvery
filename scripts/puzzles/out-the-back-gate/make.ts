// Makes yards for Out the Back Gate. Packs a yard at random, maps every
// position it can reach, measures each one's distance back from the exits,
// and starts at the distance the level asks for. Harder levels keep swapping
// crates for as long as that deepens the yard.
import { puzzleMaker, type Random, type Strength, setbacks, trialWins } from 'zolvery';
import {
  type Bar,
  COLS,
  g,
  ROWS,
  readBars,
  type Spots,
  track,
  unpack,
  writeBars,
  writeWay,
} from '../../../games/out-the-back-gate/yard';

export interface Level {
  /** Fewest and most moves out. */
  moves: [number, number];
  /** Cells covered by blocks. */
  cover: [number, number];
  /** Share of crates three long. */
  long: number;
  /** Fewest and most retreating moves on the way out. */
  retreats: [number, number];
  /** Fewest different blocks the way out moves. */
  used: number;
  /** Largest share of greedy games that get out in half again as many moves. */
  greedy: number;
  /** Most positions mapped. */
  nodes: number;
  /** Changes tried on one layout to deepen it. */
  climb: number;
}

export const LEVELS: Record<Strength, Level> = {
  easy: {
    moves: [4, 7],
    cover: [15, 20],
    long: 0.25,
    retreats: [0, 1],
    used: 3,
    greedy: 1,
    nodes: 3000,
    climb: 10,
  },
  medium: {
    moves: [9, 13],
    cover: [18, 23],
    long: 0.3,
    retreats: [1, 99],
    used: 5,
    greedy: 0.4,
    nodes: 6000,
    climb: 40,
  },
  hard: {
    moves: [16, 26],
    cover: [19, 24],
    long: 0.3,
    retreats: [4, 99],
    used: 7,
    greedy: 0.1,
    nodes: 8000,
    climb: 100,
  },
};

const cellsOf = (b: Bar) =>
  Array.from({ length: b.len }, (_, k) => b.at + k * (b.across ? 1 : COLS));

/** Adds one crate somewhere free, if a few tries find room. */
function addCrate(bars: Bar[], L: Level, random: Random): boolean {
  const used = new Set(bars.flatMap(cellsOf));
  const lane = g.col(bars[0].at);
  for (let t = 0; t < 30; t++) {
    const len = random.next() < L.long ? 3 : 2;
    const across = random.next() < 0.5;
    const r = random.int(0, ROWS - (across ? 1 : len));
    const c = random.int(0, COLS - (across ? len : 1));
    if (!across && c === lane) continue;
    const b = { at: g.at(r, c), len, across };
    if (cellsOf(b).some((x) => used.has(x))) continue;
    bars.push(b);
    return true;
  }
  return false;
}

const coverOf = (bars: readonly Bar[]) => bars.reduce((n, b) => n + b.len, 0);

function pack(L: Level, random: Random): Bar[] {
  const bars: Bar[] = [
    { at: g.at(random.int(1, ROWS - 2), random.int(0, COLS - 1)), len: 2, across: false },
  ];
  const want = random.int(L.cover[0], L.cover[1]);
  while (coverOf(bars) < want && bars.length < 13) if (!addCrate(bars, L, random)) break;
  return bars;
}

/** A nearby layout: one crate swapped, added, or taken away. */
function tweak(bars: readonly Bar[], L: Level, random: Random): Bar[] {
  const out = bars.slice();
  const roll = random.next();
  if (out.length > 4 && (roll < 0.8 || coverOf(out) >= L.cover[1]))
    out.splice(random.int(1, out.length - 1), 1);
  const adds = roll < 0.7 || roll >= 0.8 || coverOf(out) < L.cover[0];
  if (adds && out.length < 13) addCrate(out, L, random);
  return out;
}

export interface Mapped {
  states: number[][];
  /** Fewest moves out from each position. */
  far: Int32Array;
  /** The position and move that lead one step closer. */
  next: Int32Array;
  via: Int32Array;
  deepest: number;
}

/** Every position a yard can reach and how far each is, counted back from the exits. */
export function mapYard(bars: readonly Bar[], nodes: number): Mapped | null {
  const t = track(bars);
  // Three bits a block name a position.
  const shift = bars.map((b) => (b.across ? g.row(b.at) * COLS : g.col(b.at)));
  const stride = bars.map((b) => (b.across ? 1 : COLS));
  const weight = bars.map((_, i) => 8 ** i);
  const off = (i: number, c: number) => ((c - shift[i]) / stride[i]) * weight[i];
  const start = bars.map((b) => b.at);
  const states: number[][] = [start];
  const keys = [start.reduce((k, c, i) => k + off(i, c), 0)];
  const index = new Map([[keys[0], 0]]);
  const links: number[][] = [];
  const exits: number[] = [];
  for (let s = 0; s < states.length; s++) {
    const at = states[s];
    const out: number[] = [];
    for (const m of t.moves(at)) {
      if (m === 0) {
        exits.push(s);
        continue;
      }
      const i = m >> 5;
      const k = keys[s] - off(i, at[i]) + off(i, (m & 31) - 1);
      let j = index.get(k);
      if (j === undefined) {
        if (states.length >= nodes) return null;
        j = states.length;
        index.set(k, j);
        keys.push(k);
        states.push(t.apply(at, m));
      }
      out.push(j, i);
    }
    links.push(out);
  }
  if (!exits.length) return null;
  // Every slide runs both ways, so the same links lead back from the exits.
  const N = states.length;
  const far = new Int32Array(N);
  const next = new Int32Array(N).fill(-1);
  const via = new Int32Array(N);
  const queue = exits.slice();
  for (const s of exits) far[s] = 1;
  for (let q = 0; q < queue.length; q++) {
    const s = queue[q];
    const out = links[s];
    for (let k = 0; k < out.length; k += 2) {
      const j = out[k];
      if (far[j]) continue;
      const i = out[k + 1];
      far[j] = far[s] + 1;
      next[j] = s;
      via[j] = i * 32 + states[s][i] + 1;
      queue.push(j);
    }
  }
  return { states, far, next, via, deepest: far[queue[queue.length - 1]] };
}

export function wayFrom(m: Mapped, s: number): number[] {
  const way: number[] = [];
  for (; m.next[s] >= 0; s = m.next[s]) way.push(m.via[s]);
  way.push(0);
  return way;
}

/**
 * Moves on a way out that look like going backward: the cart backing away
 * from the gate, a crate returning the way it came, and any move that leaves
 * the way to the gate more crowded.
 */
export function retreats(bars: readonly Bar[], way: readonly number[]): number {
  const t = track(bars);
  let at: Spots = bars.map((b) => b.at);
  const last = new Map<number, number>();
  let n = 0;
  for (const m of way) {
    const [i, to] = unpack(m);
    if (to < 0) break;
    const d = Math.sign(to - at[i]);
    const next = t.apply(at, m);
    const back = i === 0 ? d > 0 : last.get(i) === -d;
    if (back || setbacks([at, next], (p) => -t.blocking(p))) n++;
    last.set(i, d);
    at = next;
  }
  return n;
}

export const usedBy = (way: readonly number[]) => new Set(way.map((m) => unpack(m)[0])).size;

/** The same bars in reading order, so equal yards are written alike. */
const tidy = (bars: readonly Bar[], at: Spots) => {
  const all = bars.map((b, i) => ({ ...b, at: at[i] }));
  return [all[0], ...all.slice(1).sort((a, b) => a.at - b.at)];
};

export function tryOnce(level: Strength, random: Random): string | null {
  const L = LEVELS[level];
  let bars = pack(L, random);
  let m = mapYard(bars, L.nodes);
  if (!m) return null;
  const want = random.int(L.moves[0], L.moves[1]);
  for (let k = 0; k < L.climb && m.deepest < want; k++) {
    const other = tweak(bars, L, random);
    const found = mapYard(other, L.nodes);
    if (found && found.deepest >= m.deepest) [bars, m] = [other, found];
  }
  // Easy yards are plentiful, so only the wanted length will do.
  if (m.deepest < (level === 'easy' ? want : L.moves[0])) return null;
  const far = Math.min(want, m.deepest);
  const starts: number[] = [];
  for (let s = 0; s < m.states.length; s++) if (m.far[s] === far) starts.push(s);
  const t = track(bars);
  for (const s of random.shuffle(starts).slice(0, 6)) {
    const way = wayFrom(m, s);
    const at = m.states[s];
    if (usedBy(way) < L.used || !t.blocking(at)) continue;
    const back = retreats(
      bars.map((b, i) => ({ ...b, at: at[i] })),
      way,
    );
    if (back < L.retreats[0] || back > L.retreats[1]) continue;
    if (
      L.greedy < 1 &&
      trialWins(at, t.space, {
        random,
        depth: Math.ceil(far * 1.5),
        score: t.promise,
        most: L.greedy,
      }) > L.greedy
    )
      continue;
    const sorted = tidy(bars, at);
    const order = at.map((c) => sorted.findIndex((x) => x.at === c));
    const out = way.map((w) => {
      const [i, to] = unpack(w);
      return order[i] * 32 + to + 1;
    });
    return `${writeBars(sorted)}=${writeWay(out)}`;
  }
  return null;
}

/** One yard and its answer for a seed and a level. */
export const make = puzzleMaker(tryOnce, 300);

/** The same text for a yard and its mirror image. */
export function same(line: string): string {
  const bars = readBars(line.split('=')[0]);
  const flipped = bars.map((b) => ({
    ...b,
    at: g.at(g.row(b.at), COLS - (b.across ? b.len : 1) - g.col(b.at)),
  }));
  const a = writeBars(
    tidy(
      bars,
      bars.map((b) => b.at),
    ),
  );
  const b = writeBars(
    tidy(
      flipped,
      flipped.map((x) => x.at),
    ),
  );
  return [a, b].sort()[0];
}
