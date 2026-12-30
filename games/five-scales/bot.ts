import { bestOf, type Random, type Strength, search, WIN } from 'zolvery';
import { choices, PRIZES, SCALES, type State, sum } from './rules';

interface Node {
  /** Weights taken from each scale. */
  h: number[];
  /** The searching seat's lead on each scale. */
  d: number[];
  mine: boolean;
  left: number;
  bias: number;
}

export function choose(s: State, me: number, strength: Strength, random: Random): number {
  const all = choices(s);
  if (all.length === 1) return all[0];
  const q = s.scales.map((sc) => sc.queue);
  // rest[i][k] is the weight waiting at scale i once k have been taken.
  const rest = q.map((list) => [...list.map((_, k) => sum(list.slice(k))), 0]);

  const worth = (d: number, r: number) =>
    Math.abs(d) > r ? Math.sign(d) : r ? Math.max(-1, Math.min(1, d / (r * 0.6))) : 0;
  const gain = (n: Node, i: number) => {
    const k = n.h[i];
    const d = n.d[i];
    const by = n.mine ? q[i][k] : -q[i][k];
    return PRIZES[i] * (worth(d + by, rest[i][k + 1]) - worth(d, rest[i][k]));
  };

  const root: Node = {
    h: q.map(() => 0),
    d: s.scales.map((sc) => sc.pans[me] - sc.pans[1 - me]),
    mine: true,
    left: sum(q.map((l) => l.length)),
    bias: 0,
  };
  if (strength === 'easy') {
    if (random.next() < 0.4) return random.pick(all);
    return bestOf(all, (i) => q[i][0] + gain(root, i) * 2, random)!;
  }

  const hard = strength === 'hard';
  const spread = q.map(() => random.next() * (hard ? 0.02 : 1.5));
  const found = search<Node, number>(root, {
    moves: (n) => {
      const out: number[] = [];
      for (let i = 0; i < SCALES; i++) if (n.h[i] < q[i].length) out.push(i);
      return out;
    },
    order: (n, i) => (n.mine ? gain(n, i) : -gain(n, i)) + q[i][n.h[i]] * 0.01,
    apply: (n, i) => {
      const h = n.h.slice();
      const d = n.d.slice();
      const w = q[i][h[i]++];
      d[i] += n.mine ? w : -w;
      return { h, d, mine: !n.mine, left: n.left - 1, bias: n === root ? spread[i] : n.bias };
    },
    over: (n) => !n.left,
    score: (n) => {
      let v = 0;
      for (let i = 0; i < SCALES; i++) v += PRIZES[i] * worth(n.d[i], rest[i][n.h[i]]);
      return n.left ? v + n.bias : Math.sign(v) * WIN + v;
    },
    nodes: hard ? 3000 : 300,
    depth: hard ? 20 : 3,
    random,
  });
  return found.move ?? all[0];
}
