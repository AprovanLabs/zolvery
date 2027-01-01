import { bestOf, type Random, type Strength, search, WIN } from 'zolvery';
import {
  FORECAST,
  g,
  growth,
  landing,
  NEXT,
  OFFER,
  OPEN,
  type State,
  TURNS,
  treeOf,
} from './rules';

const N = g.size;
/** What an open cell beside a grove is worth, in trees. */
const ROOM = 0.8;

interface Option {
  slot: number;
  gain: number;
}
interface Node {
  board: number[];
  offer: number[];
  made: number;
  /** The searching seat's lead. */
  lead: number;
  bias: number;
  list: Option[] | null;
}

/** Open cells beside the first seat's trees minus those beside the second's. */
function room(board: number[]) {
  let v = 0;
  for (let i = 0; i < N; i++) {
    if (board[i] !== OPEN) continue;
    let a = 0;
    let b = 0;
    for (let d = 0; d < 4; d++) {
      const j = NEXT[i * 4 + d];
      if (j < 0) continue;
      if (board[j] === 1) a = 1;
      else if (board[j] === 2) b = 1;
    }
    v += a - b;
  }
  return v;
}

function options(board: number[], seat: number, offer: number[]): Option[] {
  const all: Option[] = [];
  for (let k = 0; k < OFFER; k++) {
    if (offer.indexOf(offer[k]) < k) continue;
    all.push({ slot: k, gain: growth(board, seat, offer[k]) });
  }
  const live = all.filter((o) => o.gain > 0).sort((x, y) => y.gain - x.gain);
  return live.length ? live : [all[0]];
}

export function choose(s: State, strength: Strength, random: Random): number {
  const me = s.turn;
  const list = options(s.board, me, s.offer);
  if (list.length === 1) return list[0].slot;
  if (strength === 'easy') {
    if (random.next() < 0.15) return random.pick(list).slot;
    return bestOf(list, (o) => o.gain + random.next() * 1.5, random)!.slot;
  }
  const hard = strength === 'hard';
  const noise = list.map(() => random.next() * (hard ? 0.05 : 2.5));
  const root: Node = {
    board: s.board,
    offer: s.offer,
    made: s.made,
    lead: s.scores[me] - s.scores[1 - me],
    bias: 0,
    list,
  };
  const listOf = (n: Node) => (n.list ??= options(n.board, n.made & 1, n.offer));
  // Looks only as far as the forecast reaches.
  const sight = FORECAST + 1;
  return search<Node, Option>(root, {
    moves: listOf,
    apply: (n, o) => {
      const seat = n.made & 1;
      const tree = treeOf(seat);
      const gust = n.offer[o.slot];
      const board = n.board.slice();
      for (let i = 0; i < N; i++) {
        if (n.board[i] !== tree) continue;
        const to = landing(n.board, i, gust);
        if (to >= 0) board[to] = tree;
      }
      const offer = n.offer.slice();
      const next = s.forecast[n.made - s.made];
      if (next !== undefined) offer[o.slot] = next;
      return {
        board,
        offer,
        made: n.made + 1,
        lead: n.lead + (seat === me ? o.gain : -o.gain),
        bias: n === root ? noise[list.indexOf(o)] : n.bias,
        list: null,
      };
    },
    over: (n) => n.made >= TURNS,
    score: (n) => {
      if (n.made >= TURNS) return Math.sign(n.lead) * WIN + n.lead + n.bias;
      return n.lead + n.bias + (me ? -ROOM : ROOM) * room(n.board);
    },
    nodes: hard ? 400 : 60,
    depth: hard ? sight : 2,
    random,
  }).move!.slot;
}
