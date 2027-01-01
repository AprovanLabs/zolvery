import { bestOf, type Random, type Strength, search, WIN } from 'zolvery';
import {
  captures,
  firstPrey,
  g,
  keyOf,
  NEAR,
  QUIET_LIMIT,
  type State,
  sweep,
  WORTH,
} from './board';

const VALUE = [0, 3, 6.6];
/** Worth of each point for seat 0's pieces, then seat 1's. Leaving the back rows helps. */
const PLACE = [0, 1].map((seat) =>
  Float64Array.from(g.cells, (i) => {
    const ahead = seat ? g.row(i) : 5 - g.row(i);
    return VALUE[WORTH[i]] + Math.min(ahead, 3) * 2;
  }),
);

interface Node {
  b: Int8Array;
  side: number;
  taken: number[];
  quiet: number;
  stalled: boolean;
  bias: number;
}

const hit = new Int32Array(36);
const threats = [0, 0];
let stamp = 0;
let hunter = 0;
const mark = (p: number) => {
  if (hit[p] === stamp) return;
  hit[p] = stamp;
  threats[hunter]++;
};

/** How good the position is for seat 0. */
function evaluate(n: Node, goal: number): number {
  const { b, side, taken } = n;
  if (taken[0] >= goal) return WIN;
  if (taken[1] >= goal) return -WIN;
  const lead = taken[0] - taken[1];
  if (n.stalled) return lead * 400;
  let v = lead * (100 + (200 * n.quiet) / QUIET_LIMIT);
  stamp++;
  threats[0] = threats[1] = 0;
  for (let i = 0; i < 36; i++) {
    const p = b[i];
    if (!p) continue;
    hunter = p - 1;
    let x = PLACE[hunter][i];
    if (WORTH[i]) x += 2 * sweep(b, i, mark);
    v += p === 1 ? x : -x;
  }
  const sign = side ? -1 : 1;
  const now = threats[side];
  if (now) {
    if (taken[side] + 1 >= goal) return sign * WIN * 0.4;
    v += sign * (85 + Math.min(now - 1, 2) * 20);
  }
  return v - sign * Math.min(threats[1 - side], 3) * 12;
}

const code = (from: number, to: number) => from * 36 + to;

function movesOf({ b, side }: Node): number[] {
  const out: number[] = [];
  const me = side + 1;
  for (let i = 0; i < 36; i++)
    if (b[i] === me && WORTH[i] && firstPrey(b, i) >= 0)
      for (const m of captures(b, i)) out.push(code(i, m.to));
  for (let i = 0; i < 36; i++)
    if (b[i] === me) for (const to of NEAR[i]) if (!b[to]) out.push(code(i, to));
  return out;
}

function apply(n: Node, m: number): Node {
  const from = (m / 36) | 0;
  const to = m % 36;
  const b = n.b.slice();
  const took = b[to] !== 0;
  b[to] = b[from];
  b[from] = 0;
  const taken = took ? n.taken.slice() : n.taken;
  if (took) taken[n.side]++;
  const quiet = took ? 0 : n.quiet + 1;
  return {
    b,
    side: 1 - n.side,
    taken,
    quiet,
    stalled: quiet >= QUIET_LIMIT,
    bias: n.bias,
  };
}

export function choose(s: State, strength: Strength, random: Random): [number, number] {
  const sign = s.turn ? -1 : 1;
  const top: Node = {
    b: Int8Array.from(s.board),
    side: s.turn,
    taken: s.taken,
    quiet: s.quiet,
    stalled: false,
    bias: 0,
  };
  const root = movesOf(top);
  const out = (m: number): [number, number] => [(m / 36) | 0, m % 36];
  if (root.length === 1) return out(root[0]);

  const after = new Map<number, Node>();
  const again = new Set<number>();
  for (const m of root) {
    const n = apply(top, m);
    if (n.quiet && !n.stalled) {
      const key = keyOf(n.b, n.side);
      const times = s.seen.filter((k) => k === key).length;
      n.stalled = times >= 2;
      if (times) again.add(m);
    }
    after.set(m, n);
  }

  if (strength === 'easy')
    return out(
      bestOf(root, (m) => evaluate(after.get(m)!, s.goal) * sign + random.int(0, 110), random)!,
    );

  const medium = strength === 'medium';
  const spread = medium ? 25 : s.taken[0] + s.taken[1] < 2 ? 12 : 5;
  for (const [m, n] of after) n.bias = random.int(0, spread) - (again.has(m) ? 8 : 0);
  const { move } = search<Node, number>(top, {
    moves: (n) => (n === top ? root : movesOf(n)),
    apply: (n, m) => (n === top ? after.get(m)! : apply(n, m)),
    over: (n) => n.stalled || n.taken[0] >= s.goal || n.taken[1] >= s.goal,
    order: (n, m) => {
      const to = m % 36;
      if (n.b[to]) return 100;
      const place = PLACE[n.side];
      return place[to] - place[(m / 36) | 0];
    },
    score: (n) => {
      const v = evaluate(n, s.goal) * sign;
      return Math.abs(v) >= WIN ? v : v + n.bias;
    },
    nodes: medium ? 250 : 500,
    depth: medium ? 2 : 8,
    width: 8,
    random,
  });
  return out(move!);
}
