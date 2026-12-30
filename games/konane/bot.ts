import { bestOf, ORTHO, type Random, type Strength, search, WIN } from 'zolvery';
import { EMPTY, G, hop, JUMPS, type Jump, jumps, liftable, type State } from './board';

interface Node {
  b: number[];
  side: number;
  bias: number;
}

/** Pairs of squares on either side of each square. */
const ACROSS = G.fill((i) => {
  const out: number[] = [];
  for (const d of ORTHO.slice(0, 2)) {
    const x = G.step(i, d);
    const y = G.step(i, d, -1);
    if (x >= 0 && y >= 0) out.push(x, y);
  }
  return out;
});

/** Whether `foe` can take the stone at `at` with one jump. */
function exposed(b: number[], at: number, foe: number) {
  const a = ACROSS[at];
  for (let k = 0; k < a.length; k += 2) {
    const x = b[a[k]];
    const y = b[a[k + 1]];
    if ((x === foe && y === EMPTY) || (y === foe && x === EMPTY)) return true;
  }
  return false;
}

/**
 * Spare moves of `seat`. Every turn spends a jump, so the side with more of
 * them lasts longer. Jumps the other side can't spoil count for more.
 */
function tempo(b: number[], seat: number) {
  const me = seat + 1;
  const foe = 2 - seat;
  let v = 0;
  for (let i = 0; i < 64; i++) {
    if (b[i] !== me) continue;
    const lines = JUMPS[i];
    let open = 0;
    for (let k = 0; k < lines.length; k++) {
      const l = lines[k];
      if (b[l[0]] !== foe || b[l[1]] !== EMPTY) continue;
      open += 10;
      for (let j = 2; j < l.length && b[l[j]] === foe && b[l[j + 1]] === EMPTY; j += 2) open += 6;
    }
    if (open) v += exposed(b, i, foe) ? open / 2 : open;
  }
  return v;
}

function evaluate(n: Node, me: number) {
  const here = tempo(n.b, n.side);
  if (!here) return n.side === me ? -WIN : WIN;
  // Moving first is worth about half a jump.
  const d = here - tempo(n.b, 1 - n.side) + 5;
  return (n.side === me ? d : -d) + n.bias;
}

const length = (m: Jump) => {
  const d = Math.abs(m.to - m.from);
  return d < 8 ? d / 2 : d / 16;
};

export function chooseLift(s: State, strength: Strength, random: Random): number {
  const list = liftable(s);
  // The opening is symmetric, and the center gives a livelier game.
  const center = list.filter((i) => i > 8 && i < 55);
  return random.pick(strength !== 'easy' && center.length ? center : list);
}

export function choose(s: State, strength: Strength, random: Random): Jump {
  const me = s.turn;
  const root = jumps(s.board, me);
  if (root.length === 1) return root[0];
  if (strength === 'easy') {
    return bestOf(
      root,
      (m) => {
        const b = s.board.slice();
        hop(b, m);
        return evaluate({ b, side: 1 - me, bias: 0 }, me) * 0.5 + length(m) * 4 + random.int(0, 16);
      },
      random,
    )!;
  }
  const spread = strength === 'medium' ? 8 : 2;
  const bias = new Map(root.map((m) => [m, random.int(0, spread)]));
  const top: Node = { b: s.board, side: me, bias: 0 };
  const { move } = search<Node, Jump>(top, {
    moves: (n) => (n === top ? root : jumps(n.b, n.side)),
    apply: (n, m) => {
      const b = n.b.slice();
      hop(b, m);
      return { b, side: 1 - n.side, bias: n === top ? bias.get(m)! : n.bias };
    },
    score: (n) => evaluate(n, me),
    nodes: 1000,
    depth: strength === 'medium' ? 3 : 14,
    strength,
    random,
  });
  return move!;
}
