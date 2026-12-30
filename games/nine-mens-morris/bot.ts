import { bestOf, type Random, type Strength, search, WIN } from 'zolvery';
import {
  apply,
  canMove,
  closes,
  count,
  EMPTY,
  key,
  MILLS,
  NEXT,
  type Play,
  POINTS,
  plays,
  QUIET_LIMIT,
  type State,
  steps,
  THROUGH,
  takeable,
} from './board';

interface Node {
  b: number[];
  hand: number[];
  side: number;
  bias: number;
  drawn: boolean;
}

/** What `seat` holds: pieces, room to move, and mills in the making. */
function worth(b: number[], hand: number[], seat: number) {
  const p = seat + 1;
  const foe = 2 - seat;
  const placing = hand[seat] > 0;
  let pieces = hand[seat];
  let v = 0;
  for (let k = 0; k < 24; k++) {
    const i = POINTS[k];
    if (b[i] !== p) continue;
    pieces++;
    const near = NEXT[i];
    let room = 0;
    for (let j = 0; j < near.length; j++) if (b[near[j]] === EMPTY) room++;
    v += room * 7 + (room ? 0 : -8) + (placing ? near.length * 3 : 0);
  }
  for (let k = 0; k < 16; k++) {
    const m = MILLS[k];
    let mine = 0;
    let gap = -1;
    for (let j = 0; j < 3; j++) {
      const x = b[m[j]];
      if (x === p) mine++;
      else if (x === foe) {
        mine = -9;
        break;
      } else gap = m[j];
    }
    if (mine === 3) v += 12;
    else if (mine === 2) {
      if (placing) v += 22;
      else {
        const near = NEXT[gap];
        for (let j = 0; j < near.length; j++)
          if (b[near[j]] === p && near[j] !== m[0] && near[j] !== m[1] && near[j] !== m[2]) {
            v += 26;
            break;
          }
      }
    }
  }
  return v + pieces * 100;
}

/** How much taking the piece at `i` hurts its owner. */
function hurt(b: number[], i: number) {
  const p = b[i];
  let v = NEXT[i].length * 2;
  for (const m of THROUGH[i]) {
    let mine = 0;
    let gap = 0;
    for (const j of m) {
      if (b[j] === p) mine++;
      else if (b[j] === EMPTY) gap++;
    }
    if (mine === 2 && gap === 1) v += 10;
  }
  return v;
}

/** A shorter list of turns for the search, captures first. */
function pruned(n: Node): Play[] {
  const { b, hand, side } = n;
  const hits: Play[] = [];
  const calm: Play[] = [];
  let victim = -1;
  const fly = hand[side] === 0 && count(b, side) === 3;
  for (const { from, to } of steps(b, hand, side)) {
    if (closes(b, from, to, side)) {
      if (victim < 0) victim = bestOf(takeable(b, 1 - side), (i) => hurt(b, i))!;
      hits.push({ from, to, take: victim });
    } else if (!fly || hits.length === 0) calm.push({ from, to, take: -1 });
  }
  if (calm.length > 8) {
    const foe = 1 - side;
    const scored = calm.map((m) => ({
      m,
      k: NEXT[m.to].length + (closes(b, -1, m.to, foe) ? 20 : 0),
    }));
    scored.sort((x, y) => y.k - x.k);
    calm.length = 0;
    for (let i = 0; i < 8; i++) calm.push(scored[i].m);
  }
  return hits.concat(calm);
}

function after(n: Node, m: Play, bias: number, drawn = false): Node {
  const hand = n.hand.slice();
  if (m.from < 0) hand[n.side]--;
  return { b: apply(n.b.slice(), m, n.side), hand, side: 1 - n.side, bias, drawn };
}

function evaluate(n: Node, me: number) {
  if (n.drawn) return 0;
  const { b, hand, side } = n;
  if (count(b, side) + hand[side] < 3 || !canMove(b, hand, side)) return side === me ? -WIN : WIN;
  return worth(b, hand, me) - worth(b, hand, 1 - me) + n.bias;
}

export function choose(s: State, strength: Strength, random: Random): Play {
  const me = s.turn;
  const b = s.board.slice();
  const root = plays(b, s.hand, me);
  if (root.length === 1) return root[0];
  const top: Node = { b, hand: s.hand, side: me, bias: 0, drawn: false };

  if (strength === 'easy')
    return bestOf(root, (m) => evaluate(after(top, m, random.int(0, 70)), me), random)!;

  const spread = strength === 'medium' ? 30 : s.hand[me] > 5 ? 14 : 4;
  const bias = new Map(root.map((m) => [m, random.int(0, spread)]));
  const late = s.hand[0] + s.hand[1] === 0;
  const { move } = search<Node, Play>(top, {
    moves: (n) => (n === top ? root : pruned(n)),
    order: (n, m) => (n === top && m.take >= 0 ? 1 : 0),
    apply: (n, m) => {
      if (n !== top) return after(n, m, n.bias);
      const c = after(n, m, bias.get(m)!);
      if (late && m.take < 0 && canMove(c.b, c.hand, c.side))
        c.drawn = s.seen.length >= QUIET_LIMIT || s.seen.includes(key(c.b, c.side));
      return c;
    },
    over: (n) => n.drawn || count(n.b, n.side) + n.hand[n.side] < 3,
    score: (n) => evaluate(n, me),
    nodes: 1200,
    depth: strength === 'medium' ? 3 : 8,
    strength,
    random,
  });
  return move!;
}
