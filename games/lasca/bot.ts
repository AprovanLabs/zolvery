import { bestOf, type Random, type Strength, search, WIN } from 'zolvery';
import {
  apply,
  type Cells,
  canMove,
  captures,
  G,
  legalMoves,
  type Play,
  positionKey,
  promotes,
  QUIET_LIMIT,
  SQUARES,
  type State,
  top,
} from './board';

// Value of each commander on each square, from seat 0's side.
const TABLE: number[][] = [[], [], [], []];
for (const sq of SQUARES) {
  const r = G.row(sq);
  const c = G.col(sq);
  const edge = c === 0 || c === 6;
  const center = r >= 2 && r <= 4 && c >= 2 && c <= 4;
  for (const seat of [0, 1]) {
    const ahead = seat === 0 ? 6 - r : r;
    const m = 100 + ahead * 4 + (ahead === 0 ? 8 : 0) + (ahead === 5 ? 10 : 0) + (center ? 6 : 0);
    const k = 170 + (center ? 12 : 0) - (edge || r === 0 || r === 6 ? 10 : 0);
    const sign = seat === 0 ? 1 : -1;
    TABLE[seat][sq] = sign * m;
    TABLE[seat + 2][sq] = sign * k;
  }
}

function evaluate(b: Cells) {
  let v = 0;
  let material = 0;
  let columns = 0;
  let a = -1;
  let z = -1;
  for (let k = 0; k < 25; k++) {
    const sq = SQUARES[k];
    const col = b[sq];
    const n = col.length;
    if (!n) continue;
    columns++;
    const p = col[n - 1];
    const seat = p & 1;
    const sign = seat ? -1 : 1;
    if (seat) z = sq;
    else a = sq;
    v += TABLE[p][sq];
    material += sign * 100;
    for (let i = n - 2, depth = 1; i >= 0; i--, depth++) {
      const q = col[i];
      const worth = q >= 2 ? 1.5 : 1;
      // Reserves make a column sturdy. Prisoners may yet break free.
      if ((q & 1) === seat) {
        const w = sign * worth * (depth === 1 ? 75 : depth === 2 ? 60 : 45);
        v += w;
        material += w;
      } else v -= sign * worth * (depth === 1 ? 22 : depth === 2 ? 14 : 8);
    }
  }
  v += (material * (22 - columns)) / 30;
  if (columns <= 6 && a >= 0 && z >= 0 && Math.abs(material) >= 80) {
    const near = (6 - G.distance(a, z)) * 8;
    v += material > 0 ? near : -near;
  }
  return v;
}

interface Node {
  b: Cells;
  side: number;
  drawn: boolean;
  bias: number;
  moves: Play[] | null;
}

const longest = (list: Play[]) => {
  let best = list[0];
  for (let i = 1; i < list.length; i++)
    if (list[i].taken.length > best.taken.length) best = list[i];
  return best;
};

export function choose(s: State, strength: Strength, random: Random): number[] {
  const me = s.turn;
  const sign = me === 0 ? 1 : -1;
  const moves = legalMoves(s.board, me);
  if (moves.length === 1) return moves[0].path;
  if (strength === 'easy')
    return bestOf(
      moves,
      (m) => evaluate(apply(s.board.slice(), m)) * sign + random.int(0, 120),
      random,
    )!.path;

  const root: Node = { b: s.board, side: me, drawn: false, bias: 0, moves };
  const early = s.board.every((c) => c.length <= 1);
  const spread = strength === 'medium' ? 30 : early ? 14 : 4;
  const bias = new Map<Play, number>(moves.map((m) => [m, random.int(0, spread)]));

  const { move } = search<Node, Play>(root, {
    moves: (n) => {
      n.moves ??= legalMoves(n.b, n.side);
      return n.moves;
    },
    apply: (n, m) => {
      const b = apply(n.b.slice(), m);
      let drawn = false;
      if (n === root && !m.taken.length && top(n.b[m.path[0]]) >= 2)
        drawn =
          (s.quiet + 1 >= QUIET_LIMIT || s.seen.includes(positionKey(b, 1 - me))) &&
          canMove(b, 1 - me);
      return {
        b,
        side: 1 - n.side,
        drawn,
        bias: n === root ? bias.get(m)! : n.bias,
        moves: null,
      };
    },
    over: (n) => n.drawn,
    order: (n, m) =>
      m.taken.length * 10 + (promotes(top(n.b[m.path[0]]), m.path[m.path.length - 1]) ? 5 : 0),
    score: (n) => {
      if (n.drawn) return 0;
      let b = n.b;
      let side = n.side;
      // Play out pending captures so an exchange isn't judged halfway.
      for (let k = 0; k < 4; k++) {
        const list =
          k === 0 && n.moves ? (n.moves[0]?.taken.length ? n.moves : []) : captures(b, side);
        if (!list.length) break;
        if (b === n.b) b = b.slice();
        apply(b, longest(list));
        side = 1 - side;
      }
      if (b === n.b && n.moves ? !n.moves.length : !canMove(b, side))
        return side === me ? -WIN : WIN;
      return evaluate(b) * sign + n.bias;
    },
    nodes: 600,
    depth: strength === 'medium' ? 3 : 10,
    strength,
    random,
  });
  return move!.path;
}
