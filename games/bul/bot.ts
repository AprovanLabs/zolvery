import { bestOf, lotOdds, type Random, type Strength, search, WIN } from 'zolvery';
import {
  advance,
  along,
  choices,
  copy,
  DICE,
  type Field,
  HOME,
  indexOf,
  landing,
  OFF,
  SPACES,
  winner,
} from './road';

const ODDS = lotOdds(DICE);
const CHANCE: number[] = [0];
for (const o of ODDS) CHANCE[o.value] = o.p;

/** Chance that the other side can land on road index `i` with one throw. */
function danger(f: Field, seat: number, i: number): number {
  const other = 1 - seat;
  const at = along(other, i);
  let p = 0;
  for (let d = 1; d <= DICE + 1 && d <= at; d++) {
    const from = at - d;
    if (from === HOME ? f.home[other] > 0 : f.road[indexOf(other, from)]?.seat === other)
      p += CHANCE[d];
  }
  return p;
}

function evaluate(f: Field, turn: number, me: number): number {
  const w = winner(f);
  if (w >= 0) return w === me ? WIN : -WIN;
  const v = [f.taken[0] * 100 + f.home[0] * 60, f.taken[1] * 100 + f.home[1] * 60];
  for (let i = 0; i < SPACES; i++) {
    const s = f.road[i];
    if (!s) continue;
    const far = along(s.seat, i) / OFF;
    // A loaded stack is worth more near the far end and is a bigger loss when caught.
    const risk = danger(f, s.seat, i) * (turn === s.seat ? 0.5 : 1);
    const cargo = s.foes * 100 + s.friends * 60;
    v[s.seat] +=
      60 +
      s.foes * (50 + 40 * far) +
      s.friends * (25 + 30 * far) +
      (s.foes ? 0 : 4 * far) -
      risk * (cargo + 50);
  }
  return v[me] - v[1 - me];
}

interface Node {
  f: Field;
  turn: number;
  /** 0 before the throw, -1 where the line stops. */
  by: number;
}

function after({ f, turn, by }: Node, from: number): Node {
  const next = copy(f);
  advance(next, turn, from, landing(next, turn, from, by));
  return { f: next, turn: 1 - turn, by: 0 };
}

export function choose(
  f: Field,
  seat: number,
  by: number,
  strength: Strength,
  random: Random,
): number {
  const all = choices(f, seat, by);
  if (all.length === 1) return all[0];
  const root = { f, turn: seat, by };
  if (strength !== 'hard') {
    const noise = strength === 'easy' ? 220 : 0;
    return bestOf(
      all,
      (from) => evaluate(after(root, from).f, 1 - seat, seat) + random.next() * noise,
      random,
    )!;
  }
  const found = search<Node, number>(root, {
    moves: (n) => (n.by > 0 ? choices(n.f, n.turn, n.by) : []),
    apply: after,
    chance: (n) =>
      n.by !== 0
        ? null
        : ODDS.map(({ value, p }) => ({
            p,
            state: choices(n.f, n.turn, value).length
              ? { f: n.f, turn: n.turn, by: value }
              : { f: n.f, turn: 1 - n.turn, by: -1 },
          })),
    score: (n) => evaluate(n.f, n.turn, seat),
    over: (n) => winner(n.f) >= 0,
    turn: (n) => n.turn,
    seat,
    nodes: 200,
    depth: 2,
    random,
  });
  return found.move ?? all[0];
}
