// Makes fields for Just Enough Grass. Each begins as a finished pen whose
// bales are pulled away. A forward search then picks the pen size that takes
// the right number of pushes, and careless players must fail to find it.
import {
  explorePuzzle,
  grid,
  type PushPos,
  pushFloor,
  pushSteps,
  puzzleMaker,
  type Random,
  type Strength,
  setbacks,
  trialWins,
  writeSteps,
} from 'zolvery';
import { board, type Field, pen } from '../../../games/just-enough-grass/field';

type Range = readonly [number, number];
interface Level {
  sides: Range[];
  hedges: Range;
  sizes: Range;
  bales: Range;
  pulls: Range;
  pushes: Range;
  /** Positions a search finds before the solution. */
  nodes: Range;
  /** Largest share of wins for random and for greedy play. */
  luck: number;
  greedy: number;
  /** Fewest bales moved, changes of bale, and pushes that look like setbacks. */
  used: number;
  turns: number;
  back: number;
  idle: number;
}

export const LEVELS: Record<Strength, Level> = {
  easy: {
    sides: [
      [6, 5],
      [6, 6],
    ],
    hedges: [5, 8],
    sizes: [3, 5],
    bales: [2, 3],
    pulls: [5, 8],
    pushes: [4, 7],
    nodes: [20, 2000],
    luck: 0.2,
    greedy: 1,
    used: 2,
    turns: 1,
    back: 0,
    idle: 0,
  },
  medium: {
    sides: [
      [7, 6],
      [7, 7],
    ],
    hedges: [8, 12],
    sizes: [4, 7],
    bales: [3, 4],
    pulls: [12, 18],
    pushes: [8, 12],
    nodes: [400, 10000],
    luck: 0.05,
    greedy: 0.2,
    used: 3,
    turns: 2,
    back: 1,
    idle: 1,
  },
  hard: {
    sides: [
      [7, 7],
      [8, 7],
    ],
    hedges: [9, 13],
    sizes: [4, 8],
    bales: [3, 4],
    pulls: [16, 24],
    pushes: [11, 18],
    nodes: [3000, 20000],
    luck: 0.025,
    greedy: 0.1,
    used: 3,
    turns: 3,
    back: 2,
    idle: 1,
  },
};

const within = (r: Random, [a, b]: Range) => r.int(a, b);
const fits = (n: number, [a, b]: Range) => n >= a && n <= b;

/** A finished pen: the floor with its sheep and the bales around it. */
function finished(r: Random, L: Level) {
  const [rows, cols] = r.pick(L.sides);
  const text = pushFloor(r, rows, cols, { walls: L.hedges, clump: 0.6 });
  if (!text) return null;
  const g = grid(rows, cols);
  const floor = [...text];
  const open = g.cells.filter((c) => floor[c] === '.');
  const rim = (inside: Set<number>) =>
    [...new Set([...inside].flatMap((c) => g.neighbors(c)))].filter(
      (c) => floor[c] === '.' && !inside.has(c),
    );
  const size = within(r, L.sizes);
  for (let t = 0; t < 12; t++) {
    const sheep = r.pick(open);
    const inside = new Set([sheep]);
    while (inside.size < size) {
      const edge = rim(inside);
      if (!edge.length) break;
      // Mostly compact pens.
      const snug = edge.filter((c) => g.neighbors(c).filter((n) => inside.has(n)).length > 1);
      inside.add(r.pick(snug.length && r.next() < 0.6 ? snug : edge));
    }
    if (inside.size < size) continue;
    const bales = rim(inside);
    if (!fits(bales.length, L.bales)) continue;
    const outside = open.filter((c) => !inside.has(c) && !bales.includes(c));
    const beside = outside.filter((c) => g.neighbors(c).some((n) => bales.includes(n)));
    if (outside.length < 8 || !beside.length) continue;
    floor[sheep] = 's';
    return { cols, floor: floor.join(''), size, bales, at: r.pick(beside) };
  }
  return null;
}

/** Pulls bales away from a finished pen, sharing the pulls among them. */
function scatter(r: Random, f: Field, from: PushPos, pulls: number): PushPos {
  let p = from;
  let last = -1;
  const moved = p.blocks.map(() => 0);
  const seen = new Set([board.key(f, p)]);
  for (let k = 0; k < pulls; k++) {
    const reach = new Set(board.reach(f, p));
    let best: { i: number; to: PushPos; v: number; key: string } | null = null;
    for (let i = 0; i < p.blocks.length; i++) {
      const b = p.blocks[i];
      for (let d = 0; d < 4; d++) {
        const stand = f.next(b, d);
        if (!reach.has(stand)) continue;
        const back = f.next(stand, d);
        if (f.solid(back) || p.blocks.includes(back)) continue;
        const blocks = p.blocks.slice();
        blocks[i] = stand;
        const to = { at: back, blocks, kinds: p.kinds };
        const key = board.key(f, to);
        if (seen.has(key)) continue;
        const away = f.apart(stand, from.blocks[i]) - f.apart(b, from.blocks[i]);
        const v = r.next() * 3 + away * 1.5 - moved[i] * 0.5 + (i === last ? 0.8 : 0);
        if (!best || v > best.v) best = { i, to, v, key };
      }
    }
    if (!best) break;
    seen.add(best.key);
    last = best.i;
    moved[last]++;
    p = best.to;
  }
  return p;
}

/** How good a position looks to a careless player. */
export function looks(f: Field, p: PushPos) {
  const { cells, inside } = pen(f, p);
  const { sheep, size } = f.extra;
  let far = 0;
  for (const b of p.blocks) far += f.apart(b, sheep);
  return -Math.abs(cells.length - size) - (inside ? 2 : 0) - far * 0.5;
}

/** The size of a closed pen, or 0. */
const closed = (f: Field, p: PushPos) => {
  const { cells, inside } = pen(f, p);
  return inside ? 0 : cells.length;
};

export function attempt(level: Strength, r: Random) {
  const L = LEVELS[level];
  const made = finished(r, L);
  if (!made) return null;
  const { cols, floor, bales } = made;
  const f = board.room(board.write(cols, floor, { at: made.at, blocks: bales }, `${made.size}`));
  const pulled = scatter(r, f, f.start, within(r, L.pulls));
  const start: PushPos = { ...pulled, at: r.pick(board.reach(f, pulled)) };
  if (pen(f, start).cells.length <= L.sizes[1]) return null;

  // The nearest pen of each size. The search ends once every size has one.
  const nearest = new Map<number, number>();
  let found = 0;
  const e = explorePuzzle(
    start,
    board.space(f, (p) => {
      const n = closed(f, p);
      if (fits(n, L.sizes) && !nearest.has(n)) nearest.set(n, found);
      found++;
      return nearest.size > L.sizes[1] - L.sizes[0];
    }),
    { nodes: L.nodes[1], depth: L.pushes[1], stop: true },
  );
  const goals = [...nearest].filter(
    ([n, i]) => fits(n, L.sizes) && fits(e.depth[i], L.pushes) && i >= L.nodes[0],
  );

  const along = (goal: number) => e.line(goal).map((i) => e.states[i]);
  // Fields whose grass shrinks in stages come first, so the count moves as you play.
  const staged = (goal: number) => {
    const sizes = along(goal).map((p) => pen(f, p).cells.length);
    return sizes.filter((n, i) => i > 0 && sizes[i - 1] - n >= 3).length > 1 ? 0 : 1;
  };
  const order = r
    .shuffle(goals)
    .map(([size, goal]) => ({ size, goal, rank: staged(goal) }))
    .sort((a, b) => a.rank - b.rank);

  for (const { size, goal } of order) {
    const text = board.write(cols, floor, start, `${size}`);
    const room = board.room(text);
    const pushes = e.depth[goal];
    const line = e.path(goal);
    const used = new Set(line.map((m) => m.block)).size;
    const turns = line.filter((m, i) => i > 0 && m.block !== line[i - 1].block).length;
    if (used < Math.min(L.used, bales.length) || turns < L.turns) continue;

    // Most bales should hold in the pen at the end.
    const end = e.states[goal];
    const held = new Set(pen(f, end).cells);
    const idle = end.blocks.filter((b) => !f.grid.neighbors(b).some((c) => held.has(c))).length;
    if (idle > L.idle) continue;

    const score = (p: PushPos) => looks(room, p);
    const back = setbacks(along(goal), score);
    if (back < L.back) continue;
    const space = board.space(room);
    const depth = pushes * 2;
    if (trialWins(room.start, space, { random: r, depth, most: L.luck }) > L.luck) continue;
    if (
      L.greedy < 1 &&
      trialWins(room.start, space, { random: r, depth, score, most: L.greedy }) > L.greedy
    )
      continue;
    const steps = writeSteps(pushSteps(line));
    if (steps.length > 200) continue;
    return { text: `${text}=${steps}`, pushes, nodes: goal, turns, back, size };
  }
  return null;
}

/** One field with its answer for a seed and a level, or null. */
export const make = puzzleMaker((level, r) => attempt(level, r)?.text ?? null, 200);
