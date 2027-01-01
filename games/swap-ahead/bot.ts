import { bestOf, lotOdds, type Random, type Strength, search, WIN } from 'zolvery';
import {
  advance,
  choices,
  DICE,
  GOAL,
  home,
  LOTUS,
  landing,
  OFF,
  type Path,
  paired,
  SQUARES,
  sinks,
  WATER,
  winner,
} from './path';

const ODDS = lotOdds(DICE);
const CHANCE: number[] = [0];
for (const o of ODDS) CHANCE[o.value] = o.p;

const RISK = 0.9;
const SPARE = 0.6;
const TEMPO = 2.2;

/** Half of what a swap on square i gains over a plain move. */
const gain = (i: number, d: number) => (sinks(i) ? (i - LOTUS + d) / 2 : d);

/** What the piece on i can expect to lose to a swap on the next throw. */
function danger(p: Path, i: number): number {
  const other = 1 - p[i];
  let n = 0;
  for (let d = 1; d <= DICE + 1 && d <= i; d++) if (p[i - d] === other) n += CHANCE[d] * gain(i, d);
  return n;
}

function worth(p: Path, seat: number, turn: number): number {
  let v = home(p, seat) * (OFF + 2);
  let need = GOAL - home(p, seat);
  const exposed = 2 * RISK * (seat === turn ? 0.4 : 1);
  for (let i = SQUARES - 1; i >= 0; i--) {
    if (p[i] !== seat) continue;
    const risk = paired(p, i) ? 0 : exposed * danger(p, i);
    // The rearmost piece needn't finish, but it still guards and ambushes.
    v += need-- > 0 ? i + 1 - risk : SPARE * (i + 1) - 0.6 * risk;
  }
  return v;
}

function evaluate(p: Path, turn: number, me: number): number {
  const w = winner(p);
  if (w >= 0) return w === me ? WIN : -WIN;
  return worth(p, me, turn) - worth(p, 1 - me, turn) + (turn === me ? TEMPO : -TEMPO);
}

interface Node {
  p: Path;
  turn: number;
  /** 0 before the throw, -1 where the line stops. */
  by: number;
}

function after({ p, turn, by }: Node, from: number): Node {
  const next = p.slice();
  const hit = advance(next, from, landing(next, turn, from, by));
  return { p: next, turn: hit ? turn : 1 - turn, by: 0 };
}

export function choose(
  p: Path,
  seat: number,
  by: number,
  strength: Strength,
  random: Random,
): number {
  const all = choices(p, seat, by);
  if (all.length === 1) return all[0];
  if (strength === 'easy' && random.next() < 0.15) {
    const dry = all.filter((from) => landing(p, seat, from, by) !== WATER);
    return random.pick(dry.length ? dry : all);
  }
  const root = { p, turn: seat, by };
  if (strength !== 'hard') {
    const noise = strength === 'easy' ? 5 : 2.5;
    return bestOf(
      all,
      (from) => {
        const n = after(root, from);
        return evaluate(n.p, n.turn, seat) + random.next() * noise;
      },
      random,
    )!;
  }
  const found = search<Node, number>(root, {
    moves: (n) => (n.by > 0 ? choices(n.p, n.turn, n.by) : []),
    apply: after,
    chance: (n) =>
      n.by !== 0
        ? null
        : ODDS.map(({ value, p: odds }) => ({
            p: odds,
            state: choices(n.p, n.turn, value).length
              ? { p: n.p, turn: n.turn, by: value }
              : { p: n.p, turn: 1 - n.turn, by: -1 },
          })),
    score: (n) => evaluate(n.p, n.turn, seat),
    over: (n) => winner(n.p) >= 0,
    turn: (n) => n.turn,
    seat,
    nodes: 800,
    depth: 3,
    random,
  });
  return found.move ?? all[0];
}
