import {
  BINARY,
  bestOf,
  chanceOf,
  diceTotals,
  distanceLeft,
  type Random,
  type Strength,
  search,
  WIN,
} from 'zolvery';
import { advance, choices, DICE, HOME, isRosette, isSafe, PIECES, retreat } from './track';

const ODDS = diceTotals(DICE, BINARY);

/** Chance that `other` can capture a piece standing at `at` on its next throw. */
function danger(other: number[], at: number): number {
  const rolls: number[] = [];
  for (let d = 1; d <= DICE; d++) if (other[at - d] > 0) rolls.push(d);
  return rolls.length ? chanceOf(ODDS, rolls) : 0;
}

function worth(mine: number[], other: number[], exposed: number): number {
  let v = -distanceLeft(mine);
  v += mine[HOME] * 3;
  if (mine[8]) v += 5;
  for (let at = 5; at <= 12; at++) {
    if (mine[at] && !isSafe(at)) v -= danger(other, at) * (at + 2) * exposed;
  }
  return v;
}

function evaluate(sides: number[][], turn: number, me: number): number {
  const you = 1 - me;
  if (sides[me][HOME] === PIECES) return WIN;
  if (sides[you][HOME] === PIECES) return -WIN;
  const mine = worth(sides[me], sides[you], turn === me ? 0.5 : 1);
  const theirs = worth(sides[you], sides[me], turn === me ? 1 : 0.5);
  return mine - theirs + (turn === me ? 2.5 : -2.5);
}

interface Node {
  sides: number[][];
  turn: number;
  /** -1 before the throw. */
  roll: number;
}

function after({ sides, turn, roll }: Node, from: number): Node {
  const next = [sides[0].slice(), sides[1].slice()];
  const to = from + roll;
  advance(next, turn, from, to);
  return { sides: next, turn: isRosette(to) ? turn : 1 - turn, roll: -1 };
}

export function choose(
  sides: number[][],
  seat: number,
  roll: number,
  strength: Strength,
  random: Random,
): number {
  const all = choices(sides, seat, roll);
  if (all.length === 1) return all[0];
  if (strength !== 'hard') {
    const work = [sides[0].slice(), sides[1].slice()];
    const noise = strength === 'easy' ? 14 : 1;
    return bestOf(
      all,
      (from) => {
        const to = from + roll;
        const hit = advance(work, seat, from, to);
        const v = evaluate(work, isRosette(to) ? seat : 1 - seat, seat);
        retreat(work, seat, from, to, hit);
        return v + random.next() * noise;
      },
      random,
    )!;
  }
  const found = search<Node, number>(
    { sides, turn: seat, roll },
    {
      moves: (n) => choices(n.sides, n.turn, n.roll),
      apply: after,
      chance: (n) =>
        n.roll >= 0
          ? null
          : ODDS.map(({ value, p }) => ({
              p,
              // A dead throw passes the turn and ends the line there.
              state: choices(n.sides, n.turn, value).length
                ? { sides: n.sides, turn: n.turn, roll: value }
                : { sides: n.sides, turn: 1 - n.turn, roll: 0 },
            })),
      score: (n) => evaluate(n.sides, n.turn, seat),
      over: (n) => n.sides[0][HOME] === PIECES || n.sides[1][HOME] === PIECES,
      turn: (n) => n.turn,
      seat,
      nodes: 1000,
      depth: 3,
      random,
    },
  );
  return found.move ?? all[0];
}
