import { bestOf, type Random, type Strength, search, WIN } from 'zolvery';
import { type Course, courses, NEXT, open, remaining, type State, TURNS } from './rules';

interface Node {
  sea: number[];
  boats: number[];
  /** The searching seat's score minus the other's. */
  lead: number;
  turn: number;
  left: number;
  fish: number;
  bias: number;
  /** Courses open from here, best first. */
  list: Course[] | null;
}

const net = (c: Course) => c.gain - c.gift;

function listOf(n: Node) {
  if (!n.list)
    n.list = courses(n.sea, n.boats[n.turn], n.boats[1 - n.turn]).sort((x, y) => net(y) - net(x));
  return n.list;
}

export function choose(s: State, me: number, strength: Strength, random: Random): number {
  const all = open(s).sort((x, y) => net(y) - net(x));
  if (all.length === 1) return all[0].to;
  if (strength === 'easy') {
    if (random.next() < 0.35) return random.pick(all).to;
    return bestOf(all, (c) => c.gain - c.gift * 0.5 + random.next() * 1.5, random)!.to;
  }

  const hard = strength === 'hard';
  const spread = new Map(all.map((c) => [c, random.next() * (hard ? 0.05 : 3.5)]));
  const root: Node = {
    sea: s.sea,
    boats: s.boats,
    lead: s.scores[me] - s.scores[1 - me],
    turn: me,
    left: TURNS - s.made,
    fish: remaining(s.sea),
    bias: 0,
    list: all,
  };
  const end = (n: Node) => Math.sign(n.lead) * WIN + n.lead;

  const found = search<Node, Course>(root, {
    moves: listOf,
    apply: (n, c) => {
      const sea = n.sea.slice();
      let a = n.boats[n.turn];
      let b = n.boats[1 - n.turn];
      while (a !== c.to) {
        a = NEXT[a * 4 + c.dir];
        sea[a] = 0;
      }
      while (b !== c.drift) {
        b = NEXT[b * 4 + c.dir];
        sea[b] = 0;
      }
      return {
        sea,
        boats: n.turn ? [b, a] : [a, b],
        lead: n.lead + (n.turn === me ? net(c) : -net(c)),
        turn: 1 - n.turn,
        left: n.left - 1,
        fish: n.fish - c.gain - c.gift,
        bias: n === root ? spread.get(c)! : n.bias,
        list: null,
      };
    },
    over: (n) => !n.left || !n.fish,
    score: (n) => {
      if (!n.left || !n.fish) return end(n);
      const top = listOf(n)[0];
      if (!top) return end(n);
      // Whoever moves next usually gains something.
      const tempo = net(top);
      return n.lead + n.bias + (n.turn === me ? 0.5 : -0.5) * tempo;
    },
    nodes: hard ? 2000 : 200,
    depth: hard ? TURNS : 2,
    random,
  });
  return found.move!.to;
}
