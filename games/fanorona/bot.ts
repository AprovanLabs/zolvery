import { bestOf, type Random, type Strength, search, WIN } from 'zolvery';
import {
  apply,
  type Chain,
  captures,
  keyOf,
  legal,
  type Play,
  QUIET_LIMIT,
  type Shape,
  type State,
  shape,
} from './board';

interface Turn {
  steps: Play[];
  b: Int8Array;
  gain: number;
}

const MOST = 24;

/** Whole turns open to `seat`. Long capturing sequences are cut to the richest few. */
function turns(sh: Shape, b: Int8Array, seat: number, chain: Chain | null, most: number): Turn[] {
  const first = legal(sh, b, seat, chain);
  const out: Turn[] = [];
  if (chain) out.push({ steps: [], b, gain: 0 });
  if (!first.length) return out;
  if (!first[0].take)
    return first.map((m) => ({ steps: [m], b: apply(b.slice(), m) as Int8Array, gain: 0 }));

  let open = first.map((m) => ({
    steps: [m],
    b: apply(b.slice(), m) as Int8Array,
    gain: m.taken.length,
    chain: { path: chain ? [...chain.path, m.to] : [m.from, m.to], dir: m.dir },
  }));
  for (let depth = 0; open.length; depth++) {
    const more: typeof open = [];
    for (const t of open) {
      out.push(t);
      if (depth >= 6) continue;
      const at = t.chain.path[t.chain.path.length - 1];
      for (const m of captures(sh.next, t.b, at, t.chain, []))
        more.push({
          steps: [...t.steps, m],
          b: apply(t.b.slice(), m) as Int8Array,
          gain: t.gain + m.taken.length,
          chain: { path: [...t.chain.path, m.to], dir: m.dir },
        });
    }
    more.sort((x, y) => y.gain - x.gain);
    open = more.slice(0, 6);
  }
  out.sort((x, y) => y.gain - x.gain);
  return out.length > most ? out.slice(0, most) : out;
}

/** The largest single capture `seat` has ready. */
function threat(sh: Shape, b: Int8Array, seat: number) {
  const { next } = sh;
  const me = seat + 1;
  const foe = 3 - me;
  let best = 0;
  for (let i = 0; i < b.length; i++) {
    if (b[i] !== me) continue;
    for (let d = 0; d < 8; d++) {
      const to = next[i * 8 + d];
      if (to < 0 || b[to]) continue;
      let n = 0;
      for (let j = next[to * 8 + d]; j >= 0 && b[j] === foe; j = next[j * 8 + d]) n++;
      if (n > best) best = n;
      const back = (d + 4) & 7;
      n = 0;
      for (let j = next[i * 8 + back]; j >= 0 && b[j] === foe; j = next[j * 8 + back]) n++;
      if (n > best) best = n;
    }
  }
  return best;
}

/** Worth for seat 0 with `side` to move. */
function evaluate(sh: Shape, b: Int8Array, side: number) {
  let v = 0;
  let a = 0;
  let z = 0;
  for (let i = 0; i < b.length; i++) {
    const p = b[i];
    if (p === 1) {
      a++;
      v += 100 + sh.worth[i];
    } else if (p === 2) {
      z++;
      v -= 100 + sh.worth[i];
    }
  }
  if (!a) return -WIN;
  if (!z) return WIN;
  // Fewer pieces make each one count for more.
  v += ((a - z) * 400) / (a + z);
  const hit = threat(sh, b, side);
  v += (side ? -1 : 1) * hit * 90;
  if (a + z <= 8 && a !== z) {
    // The side ahead closes in.
    let near = 99;
    for (let i = 0; i < b.length; i++)
      if (b[i] === 1)
        for (let j = 0; j < b.length; j++)
          if (b[j] === 2) near = Math.min(near, sh.g.distance(i, j));
    v += (a > z ? -1 : 1) * near * 12;
  }
  return v;
}

interface Node {
  b: Int8Array;
  side: number;
  drawn: boolean;
  bias: number;
}

/** The next step for the mover, or null to end the turn. */
export function choose(s: State, strength: Strength, random: Random): Play | null {
  const sh = shape(s.cols);
  const me = s.turn;
  const sign = me ? -1 : 1;
  const b = Int8Array.from(s.board);
  const root = turns(sh, b, me, s.chain, MOST);
  const pick = (t: Turn) => t.steps[0] ?? null;
  if (root.length === 1) return pick(root[0]);

  if (strength === 'easy')
    return pick(
      bestOf(root, (t) => evaluate(sh, t.b, 1 - me) * sign + random.int(0, 220), random)!,
    );

  let left = 0;
  for (let i = 0; i < b.length; i++) if (b[i]) left++;
  const early = left > b.length * 0.7;
  const spread = strength === 'medium' ? 50 : early ? 40 : 6;
  const bias = new Map(root.map((t) => [t, random.int(0, spread)]));
  const top: Node = { b, side: me, drawn: false, bias: 0 };
  const { move } = search<Node, Turn>(top, {
    moves: (n) => (n === top ? root : turns(sh, n.b, n.side, null, 8)),
    apply: (n, t) => {
      let drawn = false;
      if (n === top && !t.gain && !s.chain) {
        const key = keyOf(t.b, 1 - me);
        drawn = s.quiet + 1 >= QUIET_LIMIT || s.seen.filter((k) => k === key).length >= 2;
      }
      return { b: t.b, side: 1 - n.side, drawn, bias: n === top ? bias.get(t)! : n.bias };
    },
    over: (n) => n.drawn,
    order: (_, t) =>
      t.gain || !t.steps.length
        ? t.gain * 100
        : sh.worth[t.steps[0].to] - sh.worth[t.steps[0].from],
    score: (n) => (n.drawn ? 0 : evaluate(sh, n.b, n.side) * sign + n.bias),
    nodes: s.cols > 5 ? 400 : 600,
    depth: strength === 'medium' ? 2 : 8,
    width: 8,
    strength,
    random,
  });
  return pick(move!);
}
