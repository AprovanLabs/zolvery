import type { Random, Seat, Strength } from 'zolvery';
import { type State, TRICKS } from './rules';

// Hands are bit sets, bit c for card c, so that the search allocates nothing.
const mask = (cards: readonly number[]) => cards.reduce((m, c) => m | (1 << c), 0);
const low = (m: number) => 31 - Math.clz32(m & -m);
const high = (m: number) => 31 - Math.clz32(m);
const above = (m: number, c: number) => m & ~((1 << (c + 1)) - 1);

/**
 * How far each strength looks, in cards played, how many positions it may
 * visit, and how often it plays by feel instead.
 */
export const LEVELS: Record<Strength, { depth: number; nodes: number; slip: number }> = {
  easy: { depth: 2, nodes: 300, slip: 0.6 },
  medium: { depth: 6, nodes: 3000, slip: 0.25 },
  hard: { depth: 20, nodes: 12000, slip: 0 },
};

/** Weights of the judgment of a position, tuned by self-play. */
const EDGE = 0.5;
const CONTROL = 0.5;
const LEADING = -0.2;

let prizes: number[] = [];
let rest: number[] = [];
let nodes = 0;
let limit = 0;
let cut = false;

/** What the cards in hand `a` are worth against hand `b` over the tricks left. */
function judge(a: number, b: number, t: number): number {
  const left = TRICKS - t;
  // Only as many cards as tricks left can matter.
  let x = a;
  let y = b;
  let nx = 0;
  let ny = 0;
  let kx = 0;
  let ky = 0;
  while (x && nx < left) {
    const c = 1 << high(x);
    kx |= c;
    x ^= c;
    nx++;
  }
  while (y && ny < left) {
    const c = 1 << high(y);
    ky |= c;
    y ^= c;
    ny++;
  }
  // Walk up both hands together, counting the pairs each side wins.
  let edge = 0;
  let seenX = 0;
  let seenY = 0;
  let all = kx | ky;
  while (all) {
    const c = all & -all;
    all ^= c;
    if (c & kx) {
      edge += seenY;
      seenX++;
    } else {
      edge -= seenX;
      seenY++;
    }
  }
  let control = 0;
  for (let m = above(kx, high(ky)); m; m &= m - 1) control++;
  for (let m = above(ky, high(kx)); m; m &= m - 1) control--;
  return (
    (EDGE * edge * rest[t]) / (nx * ny) + (CONTROL * control * rest[t]) / left + LEADING * prizes[t]
  );
}

/** The best margin from here for the seat about to lead with `a`. */
function lead(a: number, b: number, t: number, depth: number, alpha: number, beta: number) {
  if (t === TRICKS) return 0;
  nodes++;
  if (nodes > limit) cut = true;
  if (depth <= 0 || cut) return judge(a, b, t);
  if (t === TRICKS - 1) return high(a) > high(b) ? prizes[t] : -prizes[t];
  let best = -1e9;
  // One card stands for each run that no card of the other hand splits.
  let m = a;
  let prev = -1;
  while (m) {
    const c = low(m);
    m &= m - 1;
    if (prev >= 0 && !(above(b, prev) & ((1 << c) - 1))) continue;
    prev = c;
    const v = -answer(b, a ^ (1 << c), c, t, depth - 1, -beta, -alpha);
    if (v > best) best = v;
    if (v > alpha) alpha = v;
    if (alpha >= beta) break;
  }
  return best;
}

/** The best margin for the seat answering `led` with `a`. That seat leads next. */
function answer(
  a: number,
  b: number,
  led: number,
  t: number,
  depth: number,
  alpha: number,
  beta: number,
) {
  nodes++;
  const p = prizes[t];
  const up = above(a, led);
  const down = a ^ up;
  if (t === TRICKS - 1) return up ? p : -p;
  let best = -1e9;
  if (up) {
    const c = low(up);
    best = p + lead(a ^ (1 << c), b | (1 << c), t + 1, depth - 1, alpha - p, beta - p);
    if (best > alpha) alpha = best;
    if (alpha >= beta) return best;
  }
  if (down) {
    const v =
      lead((a ^ (1 << low(down))) | (1 << led), b, t + 1, depth - 1, alpha + p, beta + p) - p;
    if (v > best) best = v;
  }
  return best;
}

/** Cards worth trying, each standing for those that play the same. */
function choices(a: number, b: number, led: number): number[] {
  const out: number[] = [];
  if (led) {
    const up = above(a, led);
    if (up) out.push(low(up));
    if (a ^ up) out.push(low(a ^ up));
    return out;
  }
  let prev = -1;
  for (let m = a; m; m &= m - 1) {
    const c = low(m);
    if (prev < 0 || above(b, prev) & ((1 << c) - 1)) out.push(c);
    prev = c;
  }
  return out;
}

function after(
  a: number,
  b: number,
  led: number,
  c: number,
  t: number,
  depth: number,
  floor: number,
) {
  if (!led) return -answer(b, a ^ (1 << c), c, t, depth - 1, -1e9, -floor);
  const p = prizes[t];
  if (c > led) return p + lead(a ^ (1 << c), b | (1 << c), t + 1, depth, floor - p, 1e9);
  return lead((a ^ (1 << c)) | (1 << led), b, t + 1, depth, floor + p, 1e9) - p;
}

/** A choice by feel: lead from the middle and win unless the prize is small. */
function casual(mine: number[], led: number, t: number, random: Random) {
  const avg = rest[t] / (TRICKS - t);
  if (led) return (prizes[t] >= avg - 1.5 && mine.find((c) => c > led)) || mine[0];
  return mine[Math.round((mine.length - 1) * (0.4 + random.next() * 0.4))];
}

export function choose(s: State, me: Seat, strength: Strength, random: Random): number {
  const mine = s.hands[me];
  const theirs = s.hands[1 - me];
  const t = s.done.length;
  prizes = s.prizes;
  rest = Array<number>(TRICKS + 1).fill(0);
  for (let i = TRICKS - 1; i >= 0; i--) rest[i] = rest[i + 1] + prizes[i];

  if (t === TRICKS - 1) {
    if (!s.led) return mine[mine.length - 1];
    return mine.find((c) => c > s.led) ?? mine[0];
  }
  const { depth, nodes: most, slip } = LEVELS[strength];
  if (slip && random.next() < slip) return casual(mine, s.led, t, random);

  const a = mask(mine);
  const b = mask(theirs);
  let order = random.shuffle(choices(a, b, s.led));
  if (order.length === 1) return order[0];
  nodes = 0;
  limit = most;
  cut = false;
  let pick = order[0];
  for (let d = 2; d <= depth; d += 2) {
    let best = -1e9;
    let found = order[0];
    for (const c of order) {
      const v = after(a, b, s.led, c, t, d, best);
      if (cut) break;
      if (v > best) {
        best = v;
        found = c;
      }
    }
    if (cut && d > 2) break;
    pick = found;
    if (cut || d >= 2 * (TRICKS - t)) break;
    order = [pick, ...order.filter((c) => c !== pick)];
  }
  return pick;
}
