import { bestOf, type Random, type Strength, search, WIN } from 'zolvery';
import { across, choices, isOver, PITS, pitOf, row, sow, storeOf } from './pits';

interface Node {
  ring: number[];
  turn: number;
}

const next = ({ ring }: Node, turn: number, at: number): Node => {
  const after = ring.slice();
  const { again } = sow(after, turn, at);
  return { ring: after, turn: again ? turn : 1 - turn };
};

/** Extra turns first, then the pits nearest the store. */
function ordered({ ring, turn }: Node): number[] {
  const store = storeOf(turn);
  const all = choices(ring, turn).reverse();
  return all.sort((a, b) => Number(b + ring[b] === store) - Number(a + ring[a] === store));
}

/** What one side's row promises. */
function promise(ring: number[], seat: number): number {
  const store = storeOf(seat);
  let v = 0;
  for (let i = 0; i < PITS; i++) {
    const at = pitOf(seat, i);
    const n = ring[at];
    if (n === 0) v += Math.min(ring[across(at)], 8) * 0.12;
    else if (at + n === store) v += 0.6;
  }
  return v;
}

function evaluate({ ring, turn }: Node, me: number): number {
  const lead = ring[storeOf(me)] - ring[storeOf(1 - me)];
  if (isOver(ring)) return lead === 0 ? 0 : lead > 0 ? WIN : -WIN;
  return (
    lead +
    0.35 * (row(ring, me) - row(ring, 1 - me)) +
    promise(ring, me) -
    promise(ring, 1 - me) +
    (turn === me ? 0.8 : -0.8)
  );
}

export function choose(ring: number[], seat: number, strength: Strength, random: Random): number {
  const root = { ring, turn: seat };
  const all = choices(ring, seat);
  if (all.length === 1) return all[0];
  if (strength === 'easy') {
    if (random.next() < 0.4) return random.pick(all);
    const gain = (at: number) => {
      const after = next(root, seat, at);
      return after.ring[storeOf(seat)] + (after.turn === seat ? 1.5 : 0);
    };
    return bestOf(all, gain, random)!;
  }
  // Vary the opening so games differ.
  if (ring[6] === 0 && ring[13] === 0 && random.next() < 0.5)
    return pitOf(seat, random.pick([2, 5]));
  const found = search(root, {
    moves: ordered,
    apply: (n, at) => next(n, n.turn, at),
    score: (n) => evaluate(n, seat),
    over: (n) => isOver(n.ring),
    turn: (n) => n.turn,
    seat,
    nodes: strength === 'hard' ? 1000 : 250,
    depth: strength === 'hard' ? 12 : 5,
    random,
  });
  return found.move ?? all[0];
}
