import { bestOf, type Random, type Strength, search, WIN } from 'zolvery';
import { advance, choices, earnsThrow, HOME, landing, ODDS, START } from './track';

/** Turns one piece needs on average to get home from each station. */
const TURNS: number[] = Array<number>(HOME + 1).fill(0);
function turnsFrom(i: number): number {
  if (i === HOME || TURNS[i]) return TURNS[i];
  let t = 0;
  for (const { value, p } of ODDS)
    t += p * ((earnsThrow(value) ? 0 : 1) + turnsFrom(landing(i, value)));
  TURNS[i] = t;
  return t;
}
for (let i = 0; i < HOME; i++) turnsFrom(i);

/** Chance that `side` can land on each station with its next throw. */
function threats(side: number[]): Float64Array {
  const out = new Float64Array(HOME + 1);
  for (const { value, p } of ODDS) {
    let seen = 0;
    for (let i = 0; i < HOME; i++) {
      if (!side[i]) continue;
      const to = landing(i, value);
      if (to === HOME || seen & (1 << to)) continue;
      seen |= 1 << to;
      out[to] += p;
    }
  }
  return out;
}

const STACK = 0.55;
const RISK = 1.5;
const TEMPO = 1;
const LEAD = 0.6;

function evaluate(sides: number[][], turn: number, me: number, pieces: number): number {
  const n = sides.length;
  for (let s = 0; s < n; s++) if (sides[s][HOME] === pieces) return s === me ? WIN : -WIN;
  const hits = sides.map(threats);
  const cost: number[] = [];
  for (let s = 0; s < n; s++) {
    const side = sides[s];
    let c = side[START] * TURNS[START] - (s === turn ? TEMPO : 0);
    // How many opponents throw before this side moves again.
    const ahead = (s - turn + n) % n;
    for (let i = 1; i < HOME; i++) {
      const k = side[i];
      if (!k) continue;
      // A stack covers the distance once, though it risks more.
      c += TURNS[i] * (1 + (k - 1) * STACK);
      let safe = 1;
      for (let o = 0; o < n; o++) {
        if (o === s || !hits[o][i]) continue;
        const wait = (o - turn + n) % n;
        safe *= 1 - hits[o][i] * (wait < ahead ? 1 : 0.4);
      }
      if (safe < 1) c += (1 - safe) * k * (TURNS[START] - TURNS[i] + 1) * RISK;
    }
    cost.push(c);
  }
  let best = Infinity;
  let sum = 0;
  for (let s = 0; s < n; s++) {
    if (s === me) continue;
    sum += cost[s];
    if (cost[s] < best) best = cost[s];
  }
  // The opponent in front matters most.
  return LEAD * best + ((1 - LEAD) * sum) / (n - 1) - cost[me];
}

interface Node {
  sides: number[][];
  turn: number;
  /** 0 before the throw. */
  steps: number;
}

function after({ sides, turn, steps }: Node, from: number): Node {
  const next = sides.map((s) => s.slice());
  const hit = advance(next, turn, from, landing(from, steps));
  const again = hit > 0 || earnsThrow(steps);
  return { sides: next, turn: again ? turn : (turn + 1) % sides.length, steps: 0 };
}

export function choose(
  sides: number[][],
  seat: number,
  steps: number,
  pieces: number,
  strength: Strength,
  random: Random,
): number {
  const all = choices(sides, seat);
  if (all.length === 1) return all[0];
  const root = { sides, turn: seat, steps };
  if (strength !== 'hard') {
    const noise = strength === 'easy' ? 9 : 1;
    return bestOf(
      all,
      (from) => {
        const n = after(root, from);
        return evaluate(n.sides, n.turn, seat, pieces) + random.next() * noise;
      },
      random,
    )!;
  }
  const found = search<Node, number>(root, {
    moves: (n) => choices(n.sides, n.turn),
    apply: after,
    chance: (n) =>
      n.steps
        ? null
        : ODDS.map(({ value, p }) => ({
            p,
            state: { sides: n.sides, turn: n.turn, steps: value },
          })),
    score: (n) => evaluate(n.sides, n.turn, seat, pieces),
    over: (n) => n.sides.some((s) => s[HOME] === pieces),
    turn: (n) => n.turn,
    seat,
    nodes: 500,
    depth: 3,
    random,
  });
  return found.move ?? all[0];
}
