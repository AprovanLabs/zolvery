import { bestOf, type Random, type Strength, search, WIN } from 'zolvery';
import {
  advance,
  type Choice,
  choices,
  INN,
  remaining,
  type Sides,
  START,
  type Valley,
  winnerOf,
} from './valley';

const RISK = 1;
const TEMPO = 0.6;
const LEAD = 0.6;
/** How much of the danger is left after an extra roll of one's own. */
const LATER = 0.4;

/** The chance that `side` can land on `at` with one roll. */
function danger(v: Valley, side: number[], at: number): number {
  let n = 0;
  for (let roll = 1; roll <= 6; roll++) {
    for (const from of side) {
      if (from >= at) continue;
      if (v.walks[from][roll].some((w) => w.to === at)) {
        n++;
        break;
      }
    }
  }
  return n / 6;
}

function evaluate(v: Valley, sides: Sides, turn: number, me: number, risk = RISK): number {
  const won = winnerOf(v, sides);
  if (won >= 0) return won === me ? WIN : -WIN;
  const n = sides.length;
  let mine = 0;
  let best = Infinity;
  let sum = 0;
  for (let s = 0; s < n; s++) {
    let c = remaining(v, sides[s]) - (s === turn ? TEMPO : 0);
    const ahead = (s - turn + n) % n;
    if (risk)
      for (const at of sides[s]) {
        if (at === START || at === v.end) continue;
        let safe = 1;
        for (let o = 0; o < n; o++) {
          if (o === s) continue;
          const p = danger(v, sides[o], at);
          if (p) safe *= 1 - p * ((o - turn + n) % n < ahead ? 1 : LATER);
        }
        c += (1 - safe) * (v.cost[START] - v.cost[at]) * risk;
      }
    if (s === me) mine = c;
    else {
      sum += c;
      if (c < best) best = c;
    }
  }
  return LEAD * best + ((1 - LEAD) * sum) / (n - 1) - mine;
}

interface Node {
  sides: Sides;
  turn: number;
  /** 0 before the roll. */
  roll: number;
}

export function choose(
  v: Valley,
  sides: Sides,
  seat: number,
  roll: number,
  strength: Strength,
  random: Random,
): Choice {
  const all = choices(v, sides, seat, roll);
  if (all.length === 1) return all[0];
  const after = (n: Node, m: Choice): Node => {
    const next = n.sides.map((s) => s.slice());
    advance(v, next, n.turn, m);
    return {
      sides: next,
      turn: v.kind[m.to] === INN ? n.turn : (n.turn + 1) % next.length,
      roll: 0,
    };
  };
  const root = { sides, turn: seat, roll };
  const quick = (n: Node, m: Choice, risk = RISK) => {
    const a = after(n, m);
    return evaluate(v, a.sides, a.turn, n.turn, risk);
  };
  if (strength !== 'hard') {
    const easy = strength === 'easy';
    return bestOf(
      all,
      (m) => quick(root, m, easy ? 0.3 : RISK) + random.next() * (easy ? 5 : 0.8),
      random,
    )!;
  }
  const found = search<Node, Choice>(root, {
    moves: (n) => choices(v, n.sides, n.turn, n.roll),
    apply: after,
    chance: (n) =>
      n.roll
        ? null
        : [1, 2, 3, 4, 5, 6].map((r) => ({
            p: 1,
            state: { sides: n.sides, turn: n.turn, roll: r },
          })),
    score: (n) => evaluate(v, n.sides, n.turn, seat),
    over: (n) => winnerOf(v, n.sides) >= 0,
    turn: (n) => n.turn,
    seat,
    nodes: 240,
    depth: 3,
    random,
  });
  return found.move ?? all[0];
}
