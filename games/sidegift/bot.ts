import { type PlayingCard, type Random, rankValue, type Strength, search, WIN } from 'zolvery';
import {
  after,
  bankedFor,
  LIMIT,
  left,
  ROUNDS,
  type State,
  suitIndex,
  totals,
  worth,
} from './rules';

interface Node {
  /** Places still open, clockwise. */
  open: number[];
  /** Suit totals: the searching seat's four, then the other's. */
  sums: number[];
  mine: boolean;
  bias: number;
}

const LEVELS: Record<Strength, { nodes: number; depth: number; noise: number }> = {
  easy: { nodes: 400, depth: 2, noise: 1 },
  medium: { nodes: 1000, depth: 3, noise: 2 },
  hard: { nodes: 4000, depth: 8, noise: 0.05 },
};

export function choose(s: State, me: number, strength: Strength, random: Random): PlayingCard {
  const open = left(s);
  if (open.length === 2) return s.ring[open[0]];
  const val = s.ring.map(rankValue);
  const suit = s.ring.map(suitIndex);
  const now = totals(s);
  const root: Node = { open, sums: [...now[me], ...now[1 - me]], mine: true, bias: 0 };

  const gain = (n: Node, at: number) => {
    const gift = after(n.open, at);
    const a = n.sums[(n.mine ? 0 : 4) + suit[at]];
    const b = n.sums[(n.mine ? 4 : 0) + suit[gift]];
    return worth(a + val[at]) - worth(a) - (worth(b + val[gift]) - worth(b));
  };

  const { nodes, depth, noise } = LEVELS[strength];
  const spread = s.ring.map(() => random.next() * noise);
  const final = s.round + 1 >= ROUNDS;
  const lead = bankedFor(s, me) - bankedFor(s, 1 - me);

  // A suit is worth less while cards left in the ring could push it over.
  const judge = (n: Node) => {
    let v = 0;
    if (!n.open.length) {
      for (let i = 0; i < 4; i++) v += worth(n.sums[i]) - worth(n.sums[i + 4]);
      return final ? Math.sign(v + lead) * WIN + v : v;
    }
    for (let i = 0; i < 8; i++) {
      const t = n.sums[i];
      if (!t || t > LIMIT) continue;
      let risk = 0;
      let count = 0;
      for (const at of n.open) {
        if (suit[at] !== i % 4) continue;
        count++;
        if (t + val[at] > LIMIT) risk++;
      }
      const keep = count ? 1 - (0.6 * risk) / Math.max(count, 2) - 0.08 * (count - risk) : 1;
      v += (i < 4 ? t : -t) * keep;
    }
    return v + n.bias;
  };

  const found = search<Node, number>(root, {
    moves: (n) => n.open,
    order: gain,
    apply: (n, at) => {
      const gift = after(n.open, at);
      const sums = n.sums.slice();
      sums[(n.mine ? 0 : 4) + suit[at]] += val[at];
      sums[(n.mine ? 4 : 0) + suit[gift]] += val[gift];
      return {
        open: n.open.filter((i) => i !== at && i !== gift),
        sums,
        mine: !n.mine,
        bias: n === root ? spread[at] : n.bias,
      };
    },
    over: (n) => !n.open.length,
    score: judge,
    nodes,
    depth,
    width: 8,
    random,
  });
  return s.ring[found.move ?? open[0]];
}
