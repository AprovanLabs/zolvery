import { bestOf, type Random, type Strength, search } from 'zolvery';
import {
  COMBO,
  OTHER,
  PILE_MAX,
  SAME,
  SIZE,
  type State,
  type Take,
  turnsLeft,
  VARIED,
} from './rules';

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
      if (kinds === 1) HOPE[key] = [0, 2.9, 3.9, 5.3, SAME][n];
      else if (kinds === 3) HOPE[key] = 3.7;
      else if (n === 2) HOPE[key] = 3.1;
      else HOPE[key] = 2.6;
    }
/** Chance that a started row gets finished, by spare turns. */
const ODDS = [0.5, 0.64, 0.78, 0.92, 0.95];

/** Bowls the bot imagines when it looks past a refill. */
const GUESSES = [
  [3, 1, 0],
  [0, 2, 2],
  [2, 1, 1],
  [0, 3, 1],
  [2, 2, 0],
  [1, 1, 2],
  [1, 0, 3],
  [1, 2, 1],
  [0, 1, 3],
  [3, 0, 1],
  [2, 0, 2],
  [1, 3, 0],
];

interface Level {
  noise: number;
  /** Moves weighed at the root. */
  width: number;
  /** Rounds played out at a table of three or four. */
  laps: number;
  /** Imagined refills tried for each move. */
  tries: number;
  nodes: number;
  depth: number;
}

const LEVELS: Record<Strength, Level> = {
  easy: { noise: 3.5, width: 0, laps: 0, tries: 0, nodes: 0, depth: 0 },
  medium: { noise: 2, width: 6, laps: 0, tries: 0, nodes: 120, depth: 3 },
  hard: { noise: 0.1, width: 6, laps: 3, tries: 2, nodes: 500, depth: 6 },
};

/** What the pebbles waiting in a rack are likely to earn with `turns` to go. */
function hope(r: number[], turns: number): number {
  if (turns <= 0) return 0;
  const a = r[16];
  const b = r[17];
  const c = r[18];
  const d = r[19];
  let v = 0;
  let cost = 0;
  let need = 0;
  let below = 0;
  let paired = false;
  for (let y = 0; y < SIZE; y++) {
    let key = 0;
    let gaps = 0;
    let mask = 0;
    if (a > y) key += KEY[r[y]];
    else {
      gaps++;
      mask |= 1;
    }
    if (b > y) key += KEY[r[4 + y]];
    else {
      gaps++;
      mask |= 2;
    }
    if (c > y) key += KEY[r[8 + y]];
    else {
      gaps++;
      mask |= 4;
    }
    if (d > y) key += KEY[r[12 + y]];
    else {
      gaps++;
      mask |= 8;
    }
    if (gaps === 4) break;
    if (gaps > need) need = gaps;
    // Each gap in a row takes a turn of its own.
    const spare = turns - need;
    if (spare < 0) break;
    const p = ODDS[Math.min(spare, 4)] * (1 - 0.06 * cost);
    cost += gaps;
    v += HOPE[key] * p;
    // Two rows waiting on the same columns can clear together.
    if (!paired && mask === below) {
      v += COMBO * 0.6 * p;
      paired = true;
    }
    below = mask;
  }
  // A brimming column leaves little room to choose.
  for (let x = H; x < CELLS; x++) if (r[x] === SIZE) v -= 0.8;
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
      if (low > 1) gain += COMBO;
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

function cands(src: number[], r: number[], turns: number, scratch: number[]): Cand[] {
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

/** The move a player looking one step ahead would make. */
function quick(src: number[], r: number[], turns: number, scratch: number[]): number {
  let best = 0;
  let top = -Infinity;
  const len = src.length;
  for (let i = 0; i < len; i++) {
    const n = src[i];
    if (!n) continue;
    const k = i % 3;
    let opened = false;
    for (let x = 0; x < SIZE; x++) {
      const h = r[H + x];
      if (h >= SIZE) continue;
      let v: number;
      if (h === 0) {
        if (opened) continue;
        opened = true;
        for (let j = 0; j < CELLS; j++) scratch[j] = r[j];
        v = put(scratch, x, k, n) + hope(scratch, turns);
      } else {
        const fit = Math.min(n, SIZE - h);
        for (let j = 0; j < fit; j++) r[x * SIZE + h + j] = k;
        r[H + x] = h + fit;
        v = fit - n + hope(r, turns);
        r[H + x] = h;
      }
      if (v > top) {
        top = v;
        best = i * 4 + x;
      }
    }
  }
  return best;
}

const unpack = (m: number): Take => ({
  from: Math.floor(m / 12),
  shape: (m % 12) >> 2,
  col: m & 3,
});

/** Takes from `src` in place. Returns true when that emptied the last bowl. */
function grab(src: number[], i: number): boolean {
  const pile = src.length - 3;
  if (i >= pile) {
    src[i] = 0;
    return false;
  }
  const b = i - (i % 3);
  for (let k = 0; k < 3; k++) {
    if (b + k !== i) src[pile + k] = Math.min(PILE_MAX, src[pile + k] + src[b + k]);
    src[b + k] = 0;
  }
  for (let j = 0; j < pile; j++) if (src[j]) return false;
  return true;
}

function refill(src: number[], at: number) {
  for (let b = 0; b < src.length - 3; b += 3) {
    const g = GUESSES[(at + b / 3) % GUESSES.length];
    src[b] = g[0];
    src[b + 1] = g[1];
    src[b + 2] = g[2];
  }
}

interface Node {
  src: number[];
  racks: number[][];
  bank: number[];
  turns: number[];
  at: number;
  bias: number;
}

export function choose(s: State, me: number, strength: Strength, random: Random): Take {
  const seats = s.racks.length;
  const level = LEVELS[strength];
  const src = s.bowls.flat();
  const root: Node = {
    src,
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
  const first = cands(src, root.racks[me], root.turns[me] - 1, scratch);
  if (first.length === 1) return unpack(first[0].m);
  if (!level.width) {
    // Bigger tables blunt the cost of a careless move.
    const noise = level.noise * (seats === 2 ? 1 : 1.5);
    return unpack(bestOf(first, (c) => c.v + random.next() * noise)!.m);
  }

  const bias = new Map<number, number>();
  for (const c of first) {
    const b = random.next() * level.noise;
    bias.set(c.m, b);
    c.v += b;
  }
  first.sort((a, b) => b.v - a.v);
  const start = random.int(0, GUESSES.length - 1);

  if (seats === 2) {
    const worth = (nd: Node, i: number) => nd.bank[i] + hope(nd.racks[i], nd.turns[i]);
    const found = search<Node, number>(root, {
      moves: (nd) =>
        nd === root
          ? first.slice(0, level.width + 4).map((c) => c.m)
          : cands(nd.src, nd.racks[nd.at], nd.turns[nd.at] - 1, scratch)
              .sort((a, b) => b.v - a.v)
              .slice(0, level.width)
              .map((c) => c.m),
      over: (nd) => nd.turns[nd.at] === 0,
      apply: (nd, m) => {
        const next = nd.src.slice();
        const i = m >> 2;
        const n = next[i];
        if (grab(next, i)) refill(next, start + nd.turns[nd.at]);
        const racks = nd.racks.slice();
        const bank = nd.bank.slice();
        const turns = nd.turns.slice();
        const r = racks[nd.at].slice();
        bank[nd.at] += put(r, m & 3, i % 3, n);
        racks[nd.at] = r;
        turns[nd.at]--;
        return {
          src: next,
          racks,
          bank,
          turns,
          at: 1 - nd.at,
          bias: nd === root ? bias.get(m)! : nd.bias,
        };
      },
      score: (nd) => worth(nd, me) - worth(nd, 1 - me) + nd.bias,
      nodes: level.nodes,
      depth: level.depth,
    });
    return unpack(found.move ?? first[0].m);
  }

  if (!level.laps) return unpack(first[0].m);

  // At a bigger table each rival looks after its own rack. Every move is
  // played out a few rounds with the same imagined refills.
  const table = src.slice();
  const racks = root.racks.map((r) => r.slice());
  const bank = root.bank.slice();
  const turns = root.turns.slice();
  const playout = (m: number, guess: number): number => {
    for (let i = 0; i < src.length; i++) table[i] = src[i];
    for (let i = 0; i < seats; i++) {
      const r = racks[i];
      const from = root.racks[i];
      for (let j = 0; j < CELLS; j++) r[j] = from[j];
      bank[i] = root.bank[i];
      turns[i] = root.turns[i];
    }
    let at = me;
    let g = guess;
    const plies = level.laps * seats;
    for (let p = 0; p < plies; p++) {
      if (turns[at] === 0) break;
      turns[at]--;
      const move = p === 0 ? m : quick(table, racks[at], turns[at], scratch);
      const i = move >> 2;
      bank[at] += put(racks[at], move & 3, i % 3, table[i]);
      if (grab(table, i)) {
        refill(table, g);
        g += 5;
      }
      at = at + 1 === seats ? 0 : at + 1;
    }
    let top = -Infinity;
    let sum = 0;
    for (let i = 0; i < seats; i++) {
      if (i === me) continue;
      const v = bank[i] + hope(racks[i], turns[i]);
      sum += v;
      if (v > top) top = v;
    }
    return bank[me] + hope(racks[me], turns[me]) - 0.3 * (top + sum / (seats - 1));
  };
  let best = first[0].m;
  let high = -Infinity;
  for (let c = 0; c < level.width && c < first.length; c++) {
    const m = first[c].m;
    // Half the weight of the one-step view steadies the guesses.
    let v = bias.get(m)! + first[c].v * 0.5;
    for (let t = 0; t < level.tries; t++) v += playout(m, start + t * 7) / level.tries;
    if (v > high) {
      high = v;
      best = m;
    }
  }
  return unpack(best);
}
