// Makes gardens for Sun on Loan: scatters walls and mirrors, explores what
// pushing can reach, and plants flowers along a beam found deep in that search.
import {
  explorePuzzle,
  type PushPos,
  pushFloor,
  pushSteps,
  puzzleMaker,
  type Random,
  type Shove,
  type Strength,
  setbacks,
  trialWins,
  writeSteps,
} from 'zolvery';
import {
  beam,
  bend,
  board,
  FALLING,
  FLOWER,
  type Garden,
  RISING,
  SUNS,
} from '../../../games/sun-on-loan/rules';

export const FLOWERS = 3;

interface Level {
  /** [rows, cols]. Boards hold at most 64 cells. */
  sizes: [number, number][];
  walls: [number, number];
  mirrors: number[];
  pushes: [number, number];
  /** Most steps in the answer, walking included. */
  steps: number;
  /** Fewest mirrors the final beam bends off. */
  bends: number;
  /** Fewest mirrors that move. */
  moved: number;
  /** Fewest times the walker changes mirror or direction. */
  turns: number;
  /** Most arrangements of the mirrors that solve it within a push of the best. */
  answers: number;
  /** Fewest positions a search visits before solving it. */
  least: number;
  /** Most positions explored. */
  cap: number;
  /** Largest share of random games that may win. */
  luck: number;
  /** Largest share of greedy games that may win. */
  greed: number;
  /** Fewest pushes on the way that look like a step back. */
  setbacks: number;
}

export const LEVELS: Record<Strength, Level> = {
  easy: {
    sizes: [
      [6, 5],
      [6, 6],
      [5, 6],
    ],
    walls: [2, 4],
    mirrors: [2, 3],
    pushes: [3, 5],
    steps: 24,
    bends: 2,
    moved: 1,
    turns: 1,
    answers: 8,
    least: 10,
    cap: 1500,
    luck: 0.25,
    greed: 1,
    setbacks: 0,
  },
  medium: {
    sizes: [
      [7, 6],
      [6, 6],
      [7, 7],
      [8, 6],
    ],
    walls: [5, 8],
    mirrors: [3],
    pushes: [7, 10],
    steps: 44,
    bends: 3,
    moved: 2,
    turns: 3,
    answers: 5,
    least: 120,
    cap: 5000,
    luck: 0.05,
    greed: 0,
    setbacks: 0,
  },
  hard: {
    sizes: [
      [7, 7],
      [8, 7],
      [8, 6],
    ],
    walls: [7, 11],
    mirrors: [3],
    pushes: [10, 15],
    steps: 64,
    bends: 3,
    moved: 3,
    turns: 5,
    answers: 6,
    least: 400,
    cap: 8000,
    luck: 0.025,
    greed: 0,
    setbacks: 1,
  },
};

/** A garden without flowers, to see where the light can go. */
function scatter(L: Level, random: Random): Garden | null {
  const [rows, cols] = random.pick(L.sizes);
  const made = pushFloor(random, rows, cols, { walls: L.walls, clump: 0.35 });
  if (!made) return null;
  const floor = [...made];
  const at = (r: number, c: number) => r * cols + c;

  // The sun sits on the rim, away from the corners, and shines inward.
  const rim: [number, number][] = [];
  for (let c = 1; c < cols - 1; c++) rim.push([at(0, c), 2], [at(rows - 1, c), 0]);
  for (let r = 1; r < rows - 1; r++) rim.push([at(r, 0), 1], [at(r, cols - 1), 3]);
  const [sun, shine] = random.pick(rim);
  floor[sun] = SUNS[shine];
  const by = [-cols, 1, cols, -1][shine];
  for (let k = 1; k <= 3; k++) floor[sun + by * k] = '.';

  const open = random.shuffle(floor.flatMap((f, c) => (f === '.' ? [c] : [])));
  const edge = (c: number) => {
    const r = Math.floor(c / cols);
    const k = c % cols;
    return r === 0 || k === 0 || r === rows - 1 || k === cols - 1;
  };
  const count = random.pick(L.mirrors);
  const blocks = open.filter((c) => !edge(c) || random.next() < 0.2).slice(0, count);
  if (blocks.length < count) return null;
  const kinds = random.shuffle(
    blocks.map((_, i) => (i === 0 ? RISING : i === 1 ? FALLING : random.pick([RISING, FALLING]))),
  );
  const start = open.find((c) => !blocks.includes(c))!;
  // A board needs a flower to be read, so one is lent and taken away again.
  const lent = open.find((c) => c !== start && !blocks.includes(c))!;
  floor[lent] = FLOWER;
  const room = board.room(board.write(cols, floor.join(''), { at: start, blocks, kinds }));
  floor[lent] = '.';
  return { ...room, floor: floor.join(''), extra: { sun, shine, flowers: [] } };
}

function planted(bare: Garden, flowers: number[]): Garden {
  const floor = [...bare.floor];
  for (const c of flowers) floor[c] = FLOWER;
  return board.room(board.write(bare.cols, floor.join(''), bare.start));
}

/** Calls `each` with every open cell the light crosses and the bends before it. Returns the bends. */
function tracer(room: Garden) {
  const occ = new Int8Array(room.size);
  const { sun, shine } = room.extra;
  return (pos: PushPos, each: (c: number, leg: number) => void) => {
    for (let i = 0; i < pos.blocks.length; i++) occ[pos.blocks[i]] = i + 1;
    let c = sun;
    let d = shine;
    let leg = 0;
    for (let n = 0; n < room.size * 2; n++) {
      c = room.next(c, d);
      if (room.solid(c)) break;
      if (occ[c]) {
        d = bend(pos.kinds[occ[c] - 1], d);
        leg++;
      } else each(c, leg);
    }
    for (const b of pos.blocks) occ[b] = 0;
    return leg;
  };
}

const arrangement = (pos: PushPos) =>
  pos.blocks
    .map((c, i) => pos.kinds[i] + c)
    .sort()
    .join();

/** Which cells the light reaches in each position, as two 32-bit masks. */
function lighting(room: Garden, states: readonly PushPos[]) {
  const n = states.length;
  const lo = new Int32Array(n);
  const hi = new Int32Array(n);
  const legs = new Uint8Array(n);
  const often = new Int32Array(room.size);
  const trace = tracer(room);
  let i = 0;
  const mark = (c: number) => {
    if (c < 32) lo[i] |= 1 << c;
    else hi[i] |= 1 << (c - 32);
    often[c]++;
  };
  for (; i < n; i++) legs[i] = trace(states[i], mark);
  const mask = (cells: number[]) => {
    let a = 0;
    let b = 0;
    for (const c of cells) {
      if (c < 32) a |= 1 << c;
      else b |= 1 << (c - 32);
    }
    return (j: number) => (lo[j] & a) === a && (hi[j] & b) === b;
  };
  return {
    legs,
    often,
    trace,
    lit: (j: number, c: number) => !!((c < 32 ? lo[j] >> c : hi[j] >> (c - 32)) & 1),
    /** The first position lighting all of these. */
    first(cells: number[]) {
      const all = mask(cells);
      let j = 0;
      while (j < n - 1 && !all(j)) j++;
      return j;
    },
    /** How many arrangements light all of these between `from` and `until`. */
    count(cells: number[], from: number, until: number, cap: number) {
      const all = mask(cells);
      const seen = new Set<string>();
      for (let j = from; j < until && seen.size <= cap; j++)
        if (all(j)) seen.add(arrangement(states[j]));
      return seen.size;
    },
  };
}

type Spot = { c: number; leg: number; rank: number };

/** Three flowers spread along a beam, one of them on its last stretch. */
function plant(room: Garden, spots: Spot[], legs: number, early: (c: number) => boolean) {
  const tail = spots.find((s) => s.leg === legs && !early(s.c));
  if (!tail) return null;
  const chosen = [tail];
  let lit = false;
  for (const apart of [true, false])
    for (const s of spots) {
      if (chosen.length === FLOWERS) break;
      if (chosen.some((o) => room.apart(o.c, s.c) < 2)) continue;
      if (apart && chosen.some((o) => o.leg === s.leg)) continue;
      if (early(s.c)) {
        if (lit) continue;
        lit = true;
      }
      chosen.push(s);
    }
  return chosen.length === FLOWERS ? chosen.map((s) => s.c) : null;
}

/** How many mirrors move and how often the walker changes course. */
export function effort(path: readonly Shove[]) {
  let turns = 0;
  for (let k = 1; k < path.length; k++)
    if (path[k].block !== path[k - 1].block || path[k].way !== path[k - 1].way) turns++;
  return { moved: new Set(path.map((s) => s.block)).size, turns };
}

/** How good a position looks: flowers lit, then how near the light comes to the rest. */
export function promise(room: Garden, pos: PushPos): number {
  const b = beam(room, pos);
  let score = b.lit.length * 10;
  for (const f of room.extra.flowers) {
    if (b.lit.includes(f)) continue;
    let near = 8;
    for (const c of b.cells) near = Math.min(near, room.apart(c, f));
    score -= near;
  }
  return score;
}

/** The share of greedy games won, by the better of two ways of judging. */
export function greed(room: Garden, random: Random, pushes: number, most: number): number {
  const space = board.space(room);
  const o = { random, depth: pushes * 2, tries: 4, most };
  const plain = trialWins(room.start, space, {
    ...o,
    score: (p) => beam(room, p).lit.length,
  });
  if (plain > most) return plain;
  return Math.max(plain, trialWins(room.start, space, { ...o, score: (p) => promise(room, p) }));
}

/** Tries once to make a garden. Returns `<board>=<steps>` or null. */
export function attempt(level: Strength, random: Random): string | null {
  const L = LEVELS[level];
  const bare = scatter(L, random);
  if (!bare) return null;
  const [fewest, most] = L.pushes;
  const count = bare.start.blocks.length;
  const bends = Math.min(L.bends, count);

  const seen = explorePuzzle(
    bare.start,
    board.space(bare, () => false),
    {
      nodes: L.cap,
      depth: most + 1,
    },
  );
  const { states, depth } = seen;
  if (depth[states.length - 1] < fewest) return null;
  const light = lighting(bare, states);
  const fits = (i: number) =>
    i >= L.least && depth[i] >= fewest && depth[i] <= most && light.legs[i] >= bends;

  const deep: number[] = [];
  for (let i = L.least; i < states.length; i++) if (fits(i)) deep.push(i);
  if (!deep.length) return null;
  const early = (c: number) => light.lit(0, c);
  const taken = new Set([bare.start.at, ...bare.start.blocks]);

  const busy = (path: Shove[]) => {
    const e = effort(path);
    return e.moved >= L.moved && e.turns >= L.turns && pushSteps(path).length <= L.steps;
  };

  let tried = 0;
  const judged = new Set<number>();
  // Deeper positions come up first more often, so answers spread over the range.
  const order = deep.map((i) => ({ i, rank: random.next() + (depth[i] - fewest) * 0.12 }));
  order.sort((a, b) => b.rank - a.rank);
  for (const { i } of order.slice(0, 50)) {
    const first = seen.path(i);
    if (!busy(first)) continue;
    // Mirrors can't cross flowers, so plant them where this way never goes.
    const crossed = new Set(first.map((m) => m.to.blocks[m.block]));
    const spots: Spot[] = [];
    light.trace(states[i], (c, leg) => {
      if (leg > 0 && !taken.has(c) && !crossed.has(c) && !spots.some((s) => s.c === c))
        spots.push({ c, leg, rank: 0 });
    });
    if (spots.length < FLOWERS) continue;
    for (let t = 0; t < 6; t++) {
      // Cells the light seldom reaches make for deeper puzzles.
      for (const s of spots) s.rank = light.often[s.c] * (0.3 + random.next());
      spots.sort((a, b) => a.rank - b.rank);
      const flowers = plant(bare, spots, light.legs[i], early);
      if (!flowers) break;
      const goal = light.first(flowers);
      if (!fits(goal) || judged.has(goal)) continue;
      const path = seen.path(goal);
      if (path.some((m) => flowers.includes(m.to.blocks[m.block]))) continue;
      if (!busy(path)) {
        judged.add(goal);
        continue;
      }
      const end = beam(bare, states[goal]);
      // Every mirror earns its place, in the light or on the way.
      const idle = bare.start.blocks.some(
        (_, k) => !end.used.includes(k) && !path.some((s) => s.block === k),
      );
      if (end.used.length < bends || idle) {
        judged.add(goal);
        continue;
      }
      const pushes = depth[goal];
      let until = goal;
      while (until < states.length && depth[until] <= pushes + 1) until++;
      if (light.count(flowers, goal, until, L.answers) > L.answers) continue;
      const room = planted(bare, flowers);
      const line = seen.line(goal).map((j) => states[j]);
      if (L.setbacks && setbacks(line, (p) => promise(room, p)) < L.setbacks) continue;

      if (++tried > 4) return null;
      judged.add(goal);
      if (L.greed < 1 && greed(room, random, pushes, L.greed) > L.greed) break;
      const luck = trialWins(room.start, board.space(room), {
        random,
        depth: pushes * 3,
        most: L.luck,
      });
      if (luck > L.luck) break;
      return `${room.text}=${writeSteps(pushSteps(path))}`;
    }
  }
  return null;
}

/** One checked garden for any seed and level, as `<board>=<steps>`. */
export const make = puzzleMaker(attempt, 300);

const SWAP: Record<string, string> = { r: 'f', f: 'r' };
const ACROSS: Record<string, string> = { ...SWAP, '<': '>', '>': '<' };
const DOWN: Record<string, string> = { ...SWAP, '^': 'v', v: '^' };
const BOTH: Record<string, string> = { '<': '>', '>': '<', '^': 'v', v: '^' };

/** The same text for a garden and its mirrored copies. */
export function same(text: string): string {
  const rows = text.split('=')[0].split('/');
  const swap = (m: Record<string, string>) => rows.map((r) => [...r].map((c) => m[c] ?? c));
  const back = (r: string[][]) => r.map((x) => x.slice().reverse());
  return [swap({}), back(swap(ACROSS)), swap(DOWN).reverse(), back(swap(BOTH)).reverse()]
    .map((g) => g.map((r) => r.join('')).join('/'))
    .sort()[0];
}
