import { bestOf, type Random, type Strength, search } from 'zolvery';
import { OTHER, SAME, SIZE, type State, type Take, turnsLeft, VARIED } from './rules';

// A rack here is 20 numbers: 16 cells by column from the bottom, then 4 heights.
const H = 16;
const CELLS = 20;

/** Worth of a started row by its counts of each shape, packed in base 5. */
const HOPE: number[] = [];
const WORTH: number[] = [];
const KEY = [1, 5, 25];
for (let a = 0; a <= 4; a++)
  for (let b = 0; a + b <= 4; b++)
    for (let c = 0; a + b + c <= 4; c++) {
      const n = a + b + c;
      const kinds = (a ? 1 : 0) + (b ? 1 : 0) + (c ? 1 : 0);
      const key = a + b * 5 + c * 25;
      WORTH[key] = kinds === 1 ? SAME : kinds === 3 ? VARIED : OTHER;
      if (kinds === 1) HOPE[key] = [0, 3.2, 4.1, 5.3, SAME][n];
      else if (kinds === 3) HOPE[key] = 3.7;
      else if (n === 2) HOPE[key] = 3.1;
      else HOPE[key] = 2.6;
    }

interface Node {
  src: number[];
  left: number;
  racks: number[][];
  /** Score banked plus the worth of the rack. */
  bank: number[];
  /** Turns left for each seat. */
  turns: number[];
  at: number;
  bias: number;
}

const LEVELS: Record<Strength, { nodes: number; depth: number; width: number; noise: number }> = {
  easy: { nodes: 0, depth: 0, width: 0, noise: 4 },
  medium: { nodes: 150, depth: 3, width: 6, noise: 1.8 },
  hard: { nodes: 700, depth: 6, width: 6, noise: 0.1 },
};

/** Noise for the easier levels at tables of three or four, where looking ahead gains less. */
const CROWDED: Partial<Record<Strength, number>> = { easy: 5, medium: 2.8 };

/** What the pebbles waiting in a rack are likely to earn with `turns` to go. */
function hope(r: number[], turns: number): number {
  if (turns <= 0) return 0;
  let v = 0;
  let cost = 0;
  let need = 0;
  let tall = 0;
  for (let x = 0; x < SIZE; x++) if (r[H + x] > tall) tall = r[H + x];
  for (let y = 0; y < tall; y++) {
    let key = 0;
    let gaps = 0;
    for (let x = 0; x < SIZE; x++)
      if (r[H + x] > y) key += KEY[r[x * SIZE + y]];
      else gaps++;
    cost += gaps;
    if (gaps > need) need = gaps;
    // Each gap in a row takes a turn of its own.
    const spare = turns - need;
    if (spare < 0) break;
    const p = Math.min(0.92, 0.5 + 0.14 * spare) * (1 - 0.06 * (cost - gaps));
    v += HOPE[key] * p;
  }
  // A brimming column leaves little room to choose.
  for (let x = 0; x < SIZE; x++) if (r[H + x] === SIZE) v -= 0.8;
  return v;
}

/** Drops pebbles into `r` in place and returns the change in score. */
function put(r: number[], col: number, k: number, n: number): number {
  const h = r[H + col];
  const fit = Math.min(n, SIZE - h);
  for (let i = 0; i < fit; i++) r[col * SIZE + h + i] = k;
  r[H + col] = h + fit;
  let gain = fit - n;
  if (h === 0) {
    const low = Math.min(r[H], r[H + 1], r[H + 2], r[H + 3]);
    if (low > 0) {
      for (let y = 0; y < low; y++)
        gain += WORTH[KEY[r[y]] + KEY[r[4 + y]] + KEY[r[8 + y]] + KEY[r[12 + y]]];
      for (let x = 0; x < SIZE; x++) {
        const b = x * SIZE;
        const left = r[H + x] - low;
        for (let y = 0; y < left; y++) r[b + y] = r[b + y + low];
        r[H + x] = left;
      }
    }
  }
  return gain;
}

interface Cand {
  /** from * 12 + shape * 4 + col */
  m: number;
  v: number;
}

function cands(nd: Node, scratch: number[]): Cand[] {
  const { src, at } = nd;
  const r = nd.racks[at];
  const turns = nd.turns[at] - 1;
  const cols: number[] = [];
  const seenCol: number[] = [];
  for (let x = 0; x < SIZE; x++) {
    const h = r[H + x];
    if (h >= SIZE) continue;
    let key = 1;
    for (let y = 0; y < h; y++) key = key * 3 + r[x * SIZE + y];
    if (seenCol.includes(key)) continue;
    seenCol.push(key);
    cols.push(x);
  }
  const out: Cand[] = [];
  const seen: number[] = [];
  const pile = src.length - 3;
  for (let b = 0; b <= pile; b += 3) {
    const key = src[b] + src[b + 1] * 5 + src[b + 2] * 25;
    if (!key) continue;
    if (b < pile) {
      if (seen.includes(key)) continue;
      seen.push(key);
    }
    for (let k = 0; k < 3; k++) {
      const n = src[b + k];
      if (!n) continue;
      for (const x of cols) {
        for (let i = 0; i < CELLS; i++) scratch[i] = r[i];
        const v = put(scratch, x, k, n) + hope(scratch, turns);
        out.push({ m: b * 4 + k * 4 + x, v });
      }
    }
  }
  return out;
}

const unpack = (m: number): Take => ({
  from: Math.floor(m / 12),
  shape: (m % 12) >> 2,
  col: m & 3,
});

export function choose(s: State, me: number, strength: Strength, random: Random): Take {
  const seats = s.racks.length;
  const level = LEVELS[strength];
  const noise = (seats > 2 && CROWDED[strength]) || level.noise;
  const src = s.bowls.flat();
  const root: Node = {
    src,
    left: src.reduce((a, b) => a + b, 0),
    racks: s.racks.map((rack) => {
      const r = new Array<number>(CELLS).fill(0);
      rack.forEach((c, x) => {
        c.forEach((k, y) => {
          r[x * SIZE + y] = k;
        });
        r[H + x] = c.length;
      });
      return r;
    }),
    bank: s.scores.slice(),
    turns: s.racks.map((_, i) => turnsLeft(s, i)),
    at: me,
    bias: 0,
  };
  const scratch = new Array<number>(CELLS).fill(0);
  const first = cands(root, scratch);
  if (first.length === 1) return unpack(first[0].m);
  if (!level.nodes) return unpack(bestOf(first, (c) => c.v + random.next() * noise)!.m);

  const bias = new Map<number, number>();
  for (const c of first) {
    const b = random.next() * noise;
    bias.set(c.m, b);
    c.v += b;
  }
  first.sort((a, b) => b.v - a.v);
  const pile = src.length - 3;
  const worth = (nd: Node, i: number) => nd.bank[i] + hope(nd.racks[i], nd.turns[i]);
  const ended = (nd: Node) => nd.left === 0 || nd.turns[nd.at] === 0;
  const apply = (nd: Node, m: number): Node => {
    const { from, shape, col } = unpack(m);
    const next = nd.src.slice();
    const b = from * 3;
    const n = next[b + shape];
    if (b === pile) next[b + shape] = 0;
    else
      for (let k = 0; k < 3; k++) {
        if (k !== shape) next[pile + k] += next[b + k];
        next[b + k] = 0;
      }
    const racks = nd.racks.slice();
    const bank = nd.bank.slice();
    const turns = nd.turns.slice();
    const r = racks[nd.at].slice();
    bank[nd.at] += put(r, col, shape, n);
    racks[nd.at] = r;
    turns[nd.at]--;
    return {
      src: next,
      left: nd.left - n,
      racks,
      bank,
      turns,
      at: (nd.at + 1) % seats,
      bias: nd === root ? bias.get(m)! : nd.bias,
    };
  };
  const ranked = (nd: Node, width: number) =>
    cands(nd, scratch)
      .sort((a, b) => b.v - a.v)
      .slice(0, width)
      .map((c) => c.m);

  if (seats === 2) {
    const found = search<Node, number>(root, {
      moves: (nd) =>
        nd === root ? first.slice(0, level.width + 4).map((c) => c.m) : ranked(nd, level.width),
      over: ended,
      apply,
      score: (nd) => worth(nd, me) - worth(nd, 1 - me) + nd.bias,
      nodes: level.nodes,
      depth: level.depth,
    });
    return unpack(found.move ?? first[0].m);
  }

  // At a bigger table each rival looks after its own rack.
  const rivals = (nd: Node) => {
    let top = -Infinity;
    let sum = 0;
    for (let i = 0; i < seats; i++) {
      if (i === me) continue;
      const v = worth(nd, i);
      sum += v;
      if (v > top) top = v;
    }
    return (top + sum / (seats - 1)) / 2;
  };
  const score = (nd: Node) => worth(nd, me) - 0.5 * rivals(nd) + nd.bias;
  const around = (nd: Node) => {
    while (nd.at !== me && !ended(nd)) nd = apply(nd, bestOf(cands(nd, scratch), (c) => c.v)!.m);
    return nd;
  };
  const ahead = (nd: Node, laps: number): number => {
    if (!laps || ended(nd)) return score(nd);
    let top = -Infinity;
    for (const m of ranked(nd, 3)) top = Math.max(top, ahead(around(apply(nd, m)), laps - 1));
    return top;
  };
  const laps = strength === 'hard' ? 2 : 0;
  return unpack(
    bestOf(first.slice(0, level.width), (c) => ahead(around(apply(root, c.m)), laps))!.m,
  );
}
