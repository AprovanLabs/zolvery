import { bestOf, type Random, type Strength, search, WIN } from 'zolvery';
import { AROUND, count, EMPTY, flips, G, legal, place, type State } from './board';

// Worth of each square in one quarter of the board, mirrored to the rest.
const QUARTER = [
  [100, -20, 12, 6],
  [-20, -45, -4, -2],
  [12, -4, 8, 2],
  [6, -2, 2, 0],
];
const fold = (n: number) => (n < 4 ? n : 7 - n);
const WORTH = G.fill((_, r, c) => QUARTER[fold(r)][fold(c)]);
/** The corner each square sits beside. */
const CORNER = G.fill((_, r, c) => G.at(r < 4 ? 0 : 7, c < 4 ? 0 : 7));
const RISKY = G.cells.filter((i) => WORTH[i] < -10);
/** Squares, best first. */
const ORDER = G.cells.slice().sort((a, b) => WORTH[b] - WORTH[a]);
const RANK = G.fill((i) => ORDER.indexOf(i));

interface Node {
  b: number[];
  side: number;
  over: boolean;
  /** Empty squares beside a disc, best first. */
  edge: number[];
  /** Worth of the squares held and discs held, for seat 0. */
  worth: number;
  discs: number;
  empty: number;
  bias: number;
  list: number[];
}

function ordered(b: number[], edge: number[], side: number) {
  const out: number[] = [];
  for (let k = 0; k < edge.length; k++) if (legal(b, edge[k], side)) out.push(edge[k]);
  return out;
}

function next(n: Node, at: number, bias: number): Node {
  const b = n.b.slice();
  const sign = n.side === 0 ? 1 : -1;
  const turned = place(b, at, n.side);
  let worth = n.worth + sign * WORTH[at];
  for (let k = 0; k < turned.length; k++) worth += 2 * sign * WORTH[turned[k]];

  const edge: number[] = [];
  const near = AROUND[at];
  const fresh: number[] = [];
  for (let k = 0; k < near.length; k++) {
    const j = near[k];
    if (b[j] === EMPTY && !n.edge.includes(j)) fresh.push(j);
  }
  fresh.sort((x, y) => RANK[x] - RANK[y]);
  let f = 0;
  for (let k = 0; k < n.edge.length; k++) {
    const j = n.edge[k];
    if (j === at) continue;
    while (f < fresh.length && RANK[fresh[f]] < RANK[j]) edge.push(fresh[f++]);
    edge.push(j);
  }
  while (f < fresh.length) edge.push(fresh[f++]);

  let side = 1 - n.side;
  let list = ordered(b, edge, side);
  let over = false;
  if (!list.length) {
    side = n.side;
    list = ordered(b, edge, side);
    over = !list.length;
  }
  return {
    b,
    side,
    over,
    edge,
    worth,
    discs: n.discs + sign * (1 + 2 * turned.length),
    empty: n.empty - 1,
    bias,
    list,
  };
}

/** How good the position is for seat 0. */
function evaluate(n: Node) {
  const { b, edge } = n;
  let v = n.worth;
  // Squares beside a corner stop being risky once someone holds it.
  for (let k = 0; k < RISKY.length; k++) {
    const i = RISKY[k];
    if (b[i] !== EMPTY && b[CORNER[i]] !== EMPTY) v += (b[i] === 1 ? 1 : -1) * (4 - WORTH[i]);
  }
  // Discs beside empty squares are easy to attack.
  for (let k = 0; k < edge.length; k++) {
    const near = AROUND[edge[k]];
    for (let j = 0; j < near.length; j++) {
      const p = b[near[j]];
      if (p === 1) v -= 3;
      else if (p === 2) v += 3;
    }
  }
  const here = n.list.length;
  const there = ordered(b, edge, 1 - n.side).length;
  const d = n.side === 0 ? here - there : there - here;
  v += (d * 90) / (here + there + 2);
  if (n.empty < 16) v += n.discs * (16 - n.empty) * 0.8;
  return v;
}

export function choose(s: State, strength: Strength, random: Random): number {
  const me = s.turn;
  const b = s.board;
  const edge = ORDER.filter((i) => b[i] === EMPTY && AROUND[i].some((j) => b[j] !== EMPTY));
  const root = ordered(b, edge, me);
  if (root.length === 1) return root[0];
  const empty = 64 - count(b, 0) - count(b, 1);

  if (strength === 'easy') {
    // Plays like a newcomer: grabs discs, and now and then notices a corner.
    return bestOf(
      root,
      (at) => flips(b, at, me).length * 10 + WORTH[at] * 0.3 + random.int(0, 30),
      random,
    )!;
  }

  const spread = strength === 'medium' ? 24 : empty > 50 ? 12 : 3;
  const bias = G.fill(0);
  for (const at of root) bias[at] = random.int(0, spread);
  let worth = 0;
  for (let i = 0; i < 64; i++) if (b[i]) worth += b[i] === 1 ? WORTH[i] : -WORTH[i];
  const top: Node = {
    b,
    side: me,
    over: false,
    edge,
    worth,
    discs: count(b, 0) - count(b, 1),
    empty,
    bias: 0,
    list: root,
  };
  const ending = empty <= 10;
  const sign = me === 0 ? 1 : -1;

  const { move } = search<Node, number>(top, {
    moves: (n) => n.list,
    apply: (n, at) => next(n, at, n === top ? bias[at] : n.bias),
    over: (n) => n.over,
    turn: (n) => n.side,
    seat: me,
    score: (n) => {
      if (n.over) {
        const d = n.discs * sign;
        return d > 0 ? WIN + d : d < 0 ? -WIN + d : 0;
      }
      return evaluate(n) * sign + n.bias;
    },
    nodes: ending ? 1000 : 600,
    depth: strength === 'medium' ? 3 : ending ? 12 : 8,
    strength,
    random,
  });
  return move!;
}
