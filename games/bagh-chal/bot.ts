import { bestOf, type Random, type Strength, search, WIN } from 'zolvery';
import {
  EMPTY,
  G,
  GOAL,
  GOAT,
  key,
  LEAPS,
  legal,
  NEXT,
  type Play,
  plays,
  prey,
  QUIET_LIMIT,
  type State,
  TIGER,
} from './board';

const EDGE = G.fill((_, r, c) => r === 0 || r === 4 || c === 0 || c === 4);
const FAR = G.fill((a) =>
  G.fill((b) => Math.abs(G.row(a) - G.row(b)) + Math.abs(G.col(a) - G.col(b))),
);
/** For each point, pairs of where a tiger jumps a goat there from and where it lands. */
const HUNTS = G.fill((i) =>
  G.cells.flatMap((j) => {
    const out: number[] = [];
    for (let k = 0; k < LEAPS[j].length; k += 2)
      if (LEAPS[j][k] === i) out.push(j, LEAPS[j][k + 1]);
    return out;
  }),
);
/** Worth to the tigers of one tiger with this many moves. */
const FREEDOM = [-70, -25, 0, 12, 20, 25, 28, 30, 31, 32, 32, 32, 32, 32, 32, 32, 32];
const LOSS = [0, 220, 480, 800, 1250, 2000];
const MOST = 7;

const at = [0, 0, 0, 0];

/** How good the position is for the tigers. */
function evaluate(b: number[], hand: number, caught: number, side: number) {
  if (caught >= GOAL) return WIN;
  let v = LOSS[caught];
  let t = 0;
  let total = 0;
  let catches = 0;
  let goats = 0;
  let moves = 0;
  let herd = 0;
  for (let i = 0; i < 25; i++) {
    const p = b[i];
    if (p === EMPTY) continue;
    const n = NEXT[i];
    if (p === GOAT) {
      goats++;
      for (let k = 0; k < n.length; k++) {
        const q = b[n[k]];
        if (q === EMPTY) moves++;
        else if (q === GOAT) herd++;
      }
      // Early on the edges shelter the herd.
      if (hand > 0 && EDGE[i]) v -= 4 + hand;
      continue;
    }
    at[t++] = i;
    let r = 0;
    for (let k = 0; k < n.length; k++) if (b[n[k]] === EMPTY) r++;
    const l = LEAPS[i];
    for (let k = 0; k < l.length; k += 2)
      if (b[l[k]] === GOAT && b[l[k + 1]] === EMPTY) {
        r++;
        catches++;
      }
    total += r;
    v += FREEDOM[r] + n.length * 2;
  }
  if (!total) return side === TIGER ? -WIN : -600;
  if (catches) {
    if (side === TIGER) {
      if (caught + 1 >= GOAL) return 3000;
      v += (LOSS[caught + 1] - LOSS[caught]) * 0.8;
    } else v += catches > 1 ? 90 : 15;
  }
  // Tigers that keep apart are harder to trap together.
  for (let i = 0; i < t; i++) for (let j = i + 1; j < t; j++) v += FAR[at[i]][at[j]] * 3;
  if (hand === 0 && goats) {
    if (!moves) return side === GOAT ? WIN : 600;
    // Goats with few moves soon have to step out.
    v -= moves * 6;
  }
  return v - herd * 2;
}

/** How promising it looks for the side to move to stand on `to`, having left `from`. */
function appeal(b: number[], from: number, to: number, side: number, hand: number) {
  const l = LEAPS[to];
  const n = NEXT[to];
  let v = 0;
  if (side === TIGER) {
    for (let k = 0; k < n.length; k++) if (b[n[k]] === EMPTY || n[k] === from) v += 3;
    for (let k = 0; k < l.length; k += 2)
      if (b[l[k]] === GOAT && (b[l[k + 1]] === EMPTY || l[k + 1] === from)) v += 12;
    return v + n.length;
  }
  for (let k = 0; k < n.length; k++) {
    const q = b[n[k]];
    if (q === TIGER) v += 6;
    else if (q === GOAT && n[k] !== from) v += 2;
  }
  for (let k = 0; k < l.length; k += 2) {
    const mid = b[l[k]];
    const end = b[l[k + 1]];
    // Standing behind a goat guards it.
    if (mid === GOAT && end === TIGER) v += 14;
    else if (mid === TIGER && end === GOAT) v += 4;
  }
  // A goat that a tiger can jump is in danger.
  const h = HUNTS[to];
  for (let k = 0; k < h.length; k += 2)
    if (b[h[k]] === TIGER && (b[h[k + 1]] === EMPTY || h[k + 1] === from)) v -= 30;
  if (hand > 0 && EDGE[to]) v += 5;
  return v;
}

interface Node {
  b: number[];
  hand: number;
  caught: number;
  side: number;
  bias: number;
  drawn: boolean;
  /** Set right after a root move, where repeats are checked. */
  top: boolean;
}

function after(n: Node, m: Play, bias: number): Node {
  const b = n.b.slice();
  let caught = n.caught;
  let hand = n.hand;
  if (m.from < 0) hand--;
  else {
    if (n.side === TIGER && FAR[m.from][m.to] >= 2) {
      const took = prey(b, m.from, m.to);
      if (took >= 0) {
        b[took] = EMPTY;
        caught++;
      }
    }
    b[m.from] = EMPTY;
  }
  b[m.to] = n.side;
  return { b, hand, caught, side: 3 - n.side, bias, drawn: false, top: false };
}

/** The few most promising moves, best first. */
function best(n: Node, list: Play[], most: number) {
  const out: Play[] = [];
  const keys: number[] = [];
  for (let i = 0; i < list.length; i++) {
    const m = list[i];
    let v = appeal(n.b, m.from, m.to, n.side, n.hand);
    if (n.side === TIGER && prey(n.b, m.from, m.to) >= 0) v += 100;
    let k = out.length;
    if (k === most) {
      if (v <= keys[k - 1]) continue;
      k--;
    }
    while (k > 0 && keys[k - 1] < v) {
      keys[k] = keys[k - 1];
      out[k] = out[k - 1];
      k--;
    }
    keys[k] = v;
    out[k] = m;
  }
  return out;
}

export function choose(s: State, strength: Strength, random: Random): Play {
  const me = s.side;
  const sign = me === TIGER ? 1 : -1;
  const root = legal(s);
  if (root.length === 1) return root[0];
  const top: Node = {
    b: s.board,
    hand: s.hand,
    caught: s.caught,
    side: me,
    bias: 0,
    drawn: false,
    top: false,
  };
  const score = (n: Node) => evaluate(n.b, n.hand, n.caught, n.side) * sign + n.bias;

  if (strength === 'easy')
    return bestOf(root, (m) => score(after(top, m, random.int(0, 260))), random)!;

  const spread = strength === 'medium' ? 40 : s.hand > 12 ? 16 : 4;
  const late = s.hand === 0;
  const seen = new Set(s.seen);
  const replies = (n: Node) =>
    plays(n.b, 0, n.side).filter(
      (m) => prey(n.b, m.from, m.to) >= 0 || !seen.has(key(after(n, m, 0).b, me)),
    );
  const children = new Map<Play, Node>();
  const ranked = root
    .map((m) => {
      const c = after(top, m, random.int(0, spread));
      if (late && c.caught === s.caught) {
        c.top = true;
        c.drawn = s.seen.length >= QUIET_LIMIT;
      }
      children.set(m, c);
      return { m, v: score(c) };
    })
    .sort((x, y) => y.v - x.v)
    .slice(0, 12)
    .map((x) => x.m);

  const { move } = search<Node, Play>(top, {
    moves: (n) => {
      if (n === top) return ranked;
      // Replies that repeat a position aren't allowed.
      return best(n, n.top ? replies(n) : plays(n.b, n.hand, n.side), MOST);
    },
    apply: (n, m) => (n === top ? children.get(m)! : after(n, m, n.bias)),
    over: (n) => n.drawn || n.caught >= GOAL,
    score: (n) => {
      if (n.drawn) return 0;
      if (n.top && !replies(n).length) return WIN;
      return score(n);
    },
    nodes: 600,
    depth: strength === 'medium' ? 3 : 8,
    strength,
  });
  return move!;
}
