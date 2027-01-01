// A faster search for making yards: walks that change nothing else fold together.
import {
  alive,
  begin,
  keyOf,
  type Pos,
  type Room,
  step,
  type Trace,
  type Trick,
  won,
} from '../../../games/odd-haul/yard';

export interface Node {
  p: Pos;
  parent: number;
  moves: number[];
  depth: number;
  acts: number;
  /** Tricks used on the way here, as bits. */
  used: number;
}

const pure = (p: Pos, q: Pos) => {
  if (q.floor !== p.floor || q.lever !== p.lever || q.keys !== p.keys) return false;
  for (let i = 1; i < p.at.length; i++) if (p.at[i] !== q.at[i]) return false;
  return true;
};

export interface Explored {
  nodes: Node[];
  cut: boolean;
  goal: number;
}

/** Breadth-first over the moves that change something. */
export function explore(
  r: Room,
  limit: number,
  o: {
    stop?: boolean;
    most?: number;
    bits?: Record<Trick, number>;
    visit?: (n: Node, i: number) => boolean | void;
  } = {},
): Explored {
  const fold = r.walkers === 1 && !r.shies.length && !r.puppets.length;
  const root: Node = { p: begin(r), parent: -1, moves: [], depth: 0, acts: 0, used: 0 };
  const nodes: Node[] = [root];
  const out: Explored = { nodes, cut: false, goal: -1 };
  const seen = new Set<string>([keyOf(r, root.p)]);
  // Walker cells already walked from, per arrangement of everything else.
  const walked = new Map<string, Uint8Array>();
  const via = new Int16Array(r.size);
  const dirOf = new Int8Array(r.size);
  const queue: Pos[] = [];
  if (o.visit?.(root, 0)) return out;

  const t: Trace | null = o.bits ? { paths: [], used: [], pushed: false } : null;
  const carried = new Int32Array(r.size);
  let bits = 0;
  const go = (p: Pos, d: number) => {
    if (!t) return step(r, p, d);
    t.used.length = 0;
    for (let i = 0; i < p.at.length; i++) t.paths[i] = [];
    const q = step(r, p, d, t);
    bits = 0;
    for (const [tr] of t.used) bits |= o.bits![tr];
    return q;
  };
  const add = (q: Pos, parent: number, moves: number[], k: string, used: number) => {
    seen.add(k);
    const par = nodes[parent];
    const n: Node = {
      p: q,
      parent,
      moves,
      depth: par.depth + moves.length,
      acts: par.acts + 1,
      used: par.used | used,
    };
    if (o.stop) {
      if (won(r, q)) {
        nodes.push(n);
        out.goal = nodes.length - 1;
        return true;
      }
      if (alive(r, q) < r.targets.length) return false;
    }
    if (nodes.length >= limit) {
      out.cut = true;
      return true;
    }
    nodes.push(n);
    return !!o.visit?.(n, nodes.length - 1);
  };

  for (let h = 0; h < nodes.length; h++) {
    const n = nodes[h];
    if (o.most && n.depth >= o.most) continue;
    if (!fold) {
      for (let d = 0; d < 4; d++) {
        const q = go(n.p, d);
        if (!q) continue;
        const k = keyOf(r, q);
        if (!seen.has(k) && add(q, h, [d], k, bits)) return out;
      }
      continue;
    }
    const conf = keyOf(r, n.p, 0);
    let done = walked.get(conf);
    if (!done) {
      done = new Uint8Array(r.size);
      walked.set(conf, done);
    }
    const s0 = n.p.at[0];
    if (done[s0]) continue;
    done[s0] = 1;
    queue.length = 0;
    queue.push(n.p);
    via[s0] = -1;
    carried[s0] = 0;
    for (let i = 0; i < queue.length; i++) {
      const c = queue[i];
      const at = c.at[0];
      for (let d = 0; d < 4; d++) {
        if (r.next[at * 4 + d] < 0) continue;
        const q = go(c, d);
        if (!q) continue;
        if (pure(c, q)) {
          const to = q.at[0];
          if (done[to]) continue;
          done[to] = 1;
          via[to] = at;
          dirOf[to] = d;
          carried[to] = carried[at] | bits;
          queue.push(q);
          continue;
        }
        const k = keyOf(r, q);
        if (seen.has(k)) continue;
        const moves = [d];
        for (let x = at; via[x] >= 0; x = via[x]) moves.push(dirOf[x]);
        if (add(q, h, moves.reverse(), k, carried[at] | bits)) return out;
      }
    }
  }
  return out;
}

export function wayTo(nodes: Node[], i: number): number[] {
  const parts: number[][] = [];
  for (; i > 0; i = nodes[i].parent) parts.push(nodes[i].moves);
  return parts.reverse().flat();
}
