import { count, find, kind, spell, type Table, toward, vary } from '../../games/dominosa/dominoes';
import type { Random, Strength } from '../../packages/kit/src/api';
import { fill } from './bank';

/** `ahead` bounds how often a solver must look one step further. */
const PLAN: Record<Strength, { top: number; ahead: [number, number]; openings: number }> = {
  easy: { top: 3, ahead: [0, 0], openings: 2 },
  medium: { top: 4, ahead: [0, 1], openings: 1 },
  hard: { top: 6, ahead: [2, 8], openings: 1 },
};

interface Edge {
  a: number;
  b: number;
  d: number;
  k: number;
}

function layout(t: Table, r: Random): [number, number][] | null {
  const size = t.rows * t.cols;
  for (let tries = 0; tries < 20; tries++) {
    const used = new Set<number>();
    const out: [number, number][] = [];
    for (let i = 0; i < size; i++) {
      if (used.has(i)) continue;
      const opts = [2, 3].map((d) => toward(t, i, d)).filter((j) => j >= 0 && !used.has(j));
      if (!opts.length) break;
      const j = r.pick(opts);
      used.add(i).add(j);
      out.push([i, j]);
    }
    if (out.length === count(t.top)) return out;
  }
  return null;
}

class Board {
  edges: Edge[] = [];
  at: number[][];
  of = new Map<number, number[]>();
  /** 0 open, 1 laid, -1 ruled out. */
  state: number[];
  covered: boolean[];
  laid = 0;
  constructor(readonly t: Table) {
    const size = t.rows * t.cols;
    this.at = Array.from({ length: size }, () => []);
    this.covered = Array(size).fill(false);
    for (let i = 0; i < size; i++) {
      for (const d of [2, 3]) {
        const j = toward(t, i, d);
        if (j < 0) continue;
        const e = this.edges.length;
        const k = kind(t.top, t.pips[i], t.pips[j]);
        this.edges.push({ a: i, b: j, d, k });
        this.at[i].push(e);
        this.at[j].push(e);
        this.of.set(k, [...(this.of.get(k) ?? []), e]);
      }
    }
    this.state = this.edges.map(() => 0);
  }
  copy() {
    const b = Object.create(this) as Board;
    b.state = this.state.slice();
    b.covered = this.covered.slice();
    b.laid = this.laid;
    return b;
  }
  open(list: number[]) {
    return list.filter((e) => this.state[e] === 0);
  }
  lay(e: number) {
    const { a, b, k } = this.edges[e];
    for (const x of [...this.at[a], ...this.at[b], ...this.of.get(k)!]) this.state[x] = -1;
    this.state[e] = 1;
    this.covered[a] = this.covered[b] = true;
    this.laid++;
  }
  forced(): Set<number> | null {
    const out = new Set<number>();
    for (let i = 0; i < this.at.length; i++) {
      if (this.covered[i]) continue;
      const o = this.open(this.at[i]);
      if (!o.length) return null;
      if (o.length === 1) out.add(o[0]);
    }
    for (const list of this.of.values()) {
      if (list.some((e) => this.state[e] === 1)) continue;
      const o = this.open(list);
      if (!o.length) return null;
      if (o.length === 1) out.add(o[0]);
    }
    return out;
  }
  settle(): boolean {
    for (;;) {
      const f = this.forced();
      if (!f) return false;
      if (!f.size) return true;
      for (const e of f) {
        if (this.state[e] !== 0) return false;
        this.lay(e);
      }
    }
  }
  /** A cell whose every choice is the same domino rules that domino out elsewhere. */
  claim(): boolean {
    let moved = false;
    for (let i = 0; i < this.at.length; i++) {
      if (this.covered[i]) continue;
      const o = this.open(this.at[i]);
      const k = this.edges[o[0]].k;
      if (o.some((e) => this.edges[e].k !== k)) continue;
      for (const e of this.open(this.of.get(k)!)) {
        if (!o.includes(e)) {
          this.state[e] = -1;
          moved = true;
        }
      }
    }
    return moved;
  }
  /** Rules out one placement that soon leads nowhere. */
  ahead(): boolean {
    for (const list of this.of.values()) {
      const o = this.open(list);
      if (o.length < 2 || o.length > 3) continue;
      for (const e of o) {
        const b = this.copy();
        b.lay(e);
        if (!b.settle()) {
          this.state[e] = -1;
          return true;
        }
      }
    }
    return false;
  }
}

function grade(t: Table, most: number) {
  const b = new Board(t);
  if (b.of.size !== count(t.top)) return null;
  const openings = b.forced()?.size ?? 0;
  for (let ahead = 0; ; ) {
    if (!b.settle()) return null;
    if (b.laid === count(t.top)) return { ahead, openings };
    if (b.claim()) continue;
    if (ahead >= most || !b.ahead()) return null;
    ahead++;
  }
}

function make(level: Strength, r: Random): string | null {
  const { top, ahead, openings } = PLAN[level];
  const t: Table = {
    top,
    rows: top + 1,
    cols: top + 2,
    pips: Array((top + 1) * (top + 2)).fill(0),
  };
  const spots = layout(t, r);
  if (!spots) return null;
  const set: [number, number][] = [];
  for (let a = 0; a <= top; a++)
    for (let b = a; b <= top; b++) set.push(r.int(0, 1) ? [a, b] : [b, a]);
  r.shuffle(set).forEach(([x, y], n) => {
    t.pips[spots[n][0]] = x;
    t.pips[spots[n][1]] = y;
  });
  const g = grade(t, ahead[1]);
  if (!g || g.ahead < ahead[0] || g.openings < openings) return null;
  const found = find(t);
  if (found.found !== 1 || found.cut) return null;
  return spell(t);
}

const same = (p: string) => {
  const order = [0, 1, 2, 3, 4, 5, 6];
  return [0, 1, 2, 3].map((w) => vary(p, w, order)).sort()[0];
};

await fill('dominosa', { make, same });
