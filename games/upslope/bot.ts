import { bestOf, type Random, type Strength, search, WIN } from 'zolvery';
import { choices, gain, left, STACKS, type State, step, top } from './rules';

interface Node {
  h: number[];
  at: number[];
  /** Score of the searching seat minus the other's. */
  lead: number;
  turn: number;
  left: number;
}

export function choose(s: State, me: number, strength: Strength, random: Random): number {
  const all = choices(s);
  if (all.length === 1) return all[0];
  const { stacks } = s;
  if (strength === 'easy') {
    if (random.next() < 0.5) return random.pick(all);
    const from = step(s, me);
    return bestOf(all, (i) => gain(top(stacks[i]), from) - top(stacks[i]) * 0.5, random)!;
  }

  const you = 1 - me;
  const root: Node = {
    h: stacks.map((st) => st.length),
    at: [step(s, 0), step(s, 1)],
    lead: s.scores[me] - s.scores[you],
    turn: me,
    left: left(s),
  };

  const found = search<Node, number>(root, {
    moves: (n) => {
      const out: number[] = [];
      for (let i = 0; i < STACKS; i++) if (n.h[i] > 0) out.push(i);
      return out;
    },
    order: (n, i) => {
      const t = stacks[i][n.h[i] - 1];
      return gain(t, n.at[n.turn]) - t * 0.6;
    },
    apply: (n, i) => {
      const h = n.h.slice();
      const at = n.at.slice();
      const t = stacks[i][--h[i]];
      const g = t > at[n.turn] ? t : 0;
      at[n.turn] = t;
      return { h, at, lead: n.lead + (n.turn === me ? g : -g), turn: 1 - n.turn, left: n.left - 1 };
    },
    score: (n) => {
      if (!n.left) return n.lead === 0 ? 0 : n.lead > 0 ? WIN : -WIN;
      // Standing low leaves room to climb, until the tiles run out.
      const room = Math.min(1, n.left / 4) * 0.8;
      return n.lead - room * (n.at[me] - n.at[you]);
    },
    over: (n) => !n.left,
    nodes: strength === 'hard' ? 1600 : 300,
    depth: strength === 'hard' ? 20 : 3,
    random,
  });
  return found.move ?? all[0];
}
