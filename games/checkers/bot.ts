import { type Random, type Strength, search, WIN } from 'zolvery';
import {
  apply,
  canMove,
  captures,
  count,
  crowns,
  EMPTY,
  G,
  isKing,
  legalMoves,
  type Play,
  positionKey,
  QUIET_LIMIT,
  SQUARES,
  type State,
} from './board';

// Value of each piece on each square, from seat 0's side.
const TABLE: number[][] = [[], [], [], [], []];
for (const sq of SQUARES) {
  const r = G.row(sq);
  const c = G.col(sq);
  const edge = c === 0 || c === 7;
  const center = r >= 2 && r <= 5 && c >= 2 && c <= 5;
  for (const seat of [0, 1]) {
    const ahead = seat === 0 ? 7 - r : r;
    let m = 100 + ahead * 3;
    if (ahead === 0) m += 10;
    if (ahead >= 5) m += 8;
    if (center) m += 6;
    if (edge) m -= 4;
    let k = 160;
    if (center) k += 10;
    if (edge || r === 0 || r === 7) k -= 10;
    const sign = seat === 0 ? 1 : -1;
    TABLE[seat * 2 + 1][sq] = sign * m;
    TABLE[seat * 2 + 2][sq] = sign * k;
  }
}
const WORTH = [0, 100, 160, -100, -160];

function evaluate(board: number[]) {
  let v = 0;
  let material = 0;
  let pieces = 0;
  let hunter = -1;
  let prey = -1;
  for (let k = 0; k < 32; k++) {
    const sq = SQUARES[k];
    const p = board[sq];
    if (p === EMPTY) continue;
    v += TABLE[p][sq];
    material += WORTH[p];
    pieces++;
    if (p < 3) hunter = sq;
    else prey = sq;
  }
  // The side ahead gains from trading down and from closing in at the end.
  v += Math.round((material * (24 - pieces)) / 24);
  if (pieces <= 6 && hunter >= 0 && prey >= 0 && Math.abs(material) >= 60) {
    const near = (7 - G.distance(hunter, prey)) * 6;
    v += material > 0 ? near : -near;
  }
  return v;
}

interface Node {
  board: number[];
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
  const root: Node = { board: s.board, side: me, drawn: false, bias: 0, moves: null };
  root.moves = legalMoves(s.board, me);
  if (root.moves.length === 1) return root.moves[0].path;

  const early = count(s.board, 0) + count(s.board, 1) >= 22;
  const spread = strength === 'easy' ? 60 : early ? 12 : 4;
  const bias = new Map<Play, number>(root.moves.map((m) => [m, random.int(0, spread)]));
  const settle = strength === 'easy' ? 0 : 4;
  const sign = me === 0 ? 1 : -1;

  const { move } = search<Node, Play>(root, {
    moves: (n) => {
      n.moves ??= legalMoves(n.board, n.side);
      return n.moves;
    },
    apply: (n, m) => {
      const board = apply(n.board.slice(), m);
      let drawn = false;
      if (n === root && !m.taken.length && isKing(n.board[m.path[0]]))
        drawn =
          (s.quiet + 1 >= QUIET_LIMIT || s.seen.includes(positionKey(board, 1 - me))) &&
          canMove(board, 1 - me);
      return {
        board,
        side: 1 - n.side,
        drawn,
        bias: n === root ? bias.get(m)! : n.bias,
        moves: null,
      };
    },
    over: (n) => n.drawn,
    order: (n, m) =>
      m.taken.length * 10 + (crowns(n.board[m.path[0]], m.path[m.path.length - 1]) ? 5 : 0),
    score: (n) => {
      if (n.drawn) return 0;
      let board = n.board;
      let side = n.side;
      // Play out pending captures so an exchange isn't judged halfway.
      for (let k = 0; k < settle; k++) {
        const list =
          k === 0 && n.moves ? (n.moves[0]?.taken.length ? n.moves : []) : captures(board, side);
        if (!list.length) break;
        if (board === n.board) board = board.slice();
        apply(board, longest(list));
        side = 1 - side;
      }
      if (board === n.board && n.moves ? !n.moves.length : !canMove(board, side))
        return side === me ? -WIN : WIN;
      return evaluate(board) * sign + n.bias;
    },
    nodes: 700,
    depth: strength === 'medium' ? 3 : strength === 'hard' ? 10 : undefined,
    strength,
    random,
  });
  return move!.path;
}
