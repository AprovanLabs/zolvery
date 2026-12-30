// The computer player. Easy and medium take what they can and give away as
// little as they can. Hard also plans the endgame, giving up two boxes to keep control.
import { bestOf, type EdgeGrid, type Random, type Strength, search } from 'zolvery';
import { boardOf, type State } from './board';

interface Pos {
  /** 1 for each drawn line. */
  on: Uint8Array;
  /** Drawn sides of each box. */
  deg: Uint8Array;
  /** Boxes taken by the searching side less those taken by the others. */
  diff: number;
  /** 0 while the searching side moves. */
  who: number;
  left: number;
}

/** Several lines played by one side in a row. */
type Turn = number[];

class Table {
  g: EdgeGrid;
  sides: Int16Array;
  near: Int16Array;
  a: Int16Array;
  b: Int16Array;
  seats: number;

  constructor(g: EdgeGrid, seats: number) {
    this.g = g;
    this.seats = seats;
    this.sides = new Int16Array(g.size * 4);
    this.near = new Int16Array(g.size * 4);
    for (const i of g.cells)
      for (let d = 0; d < 4; d++) {
        this.sides[i * 4 + d] = g.sides(i)[d];
        this.near[i * 4 + d] = g.across(g.sides(i)[d], i);
      }
    this.a = Int16Array.from(g.edges, (e) => g.beside(e)[0]);
    this.b = Int16Array.from(g.edges, (e) => g.beside(e)[1] ?? -1);
  }

  pos(s: State): Pos {
    const on = Uint8Array.from(s.lines, (v) => (v ? 1 : 0));
    const deg = Uint8Array.from(this.g.cells, (i) => this.g.drawn(s.lines, i));
    return { on, deg, diff: 0, who: 0, left: this.g.edgeCount - s.order.length };
  }

  copy(p: Pos): Pos {
    return { on: p.on.slice(), deg: p.deg.slice(), diff: p.diff, who: p.who, left: p.left };
  }

  /** Draws one line and returns how many boxes it closed. */
  draw(p: Pos, e: number) {
    p.on[e] = 1;
    p.left--;
    let n = ++p.deg[this.a[e]] === 4 ? 1 : 0;
    const b = this.b[e];
    if (b >= 0 && ++p.deg[b] === 4) n++;
    if (n) p.diff += p.who === 0 ? n : -n;
    else p.who = (p.who + 1) % this.seats;
    return n;
  }

  play(p: Pos, t: Turn) {
    const q = this.copy(p);
    for (let i = 0; i < t.length; i++) this.draw(q, t[i]);
    return q;
  }

  most(p: Pos, e: number) {
    const b = this.b[e];
    const x = p.deg[this.a[e]];
    return b >= 0 && p.deg[b] > x ? p.deg[b] : x;
  }

  safe(p: Pos) {
    const out: number[] = [];
    for (let e = 0; e < p.on.length; e++) if (!p.on[e] && this.most(p, e) < 2) out.push(e);
    return out;
  }

  /** An open side of box `i` other than `skip`. */
  exit(p: Pos, i: number, skip = -1) {
    for (let d = 0; d < 4; d++) {
      const e = this.sides[i * 4 + d];
      if (!p.on[e] && e !== skip) return e;
    }
    return -1;
  }

  over(e: number, i: number) {
    return this.a[e] === i ? this.b[e] : this.a[e];
  }

  /** The first line that closes a box, or -1. */
  gift(p: Pos) {
    for (let i = 0; i < p.deg.length; i++) if (p.deg[i] === 3) return this.exit(p, i);
    return -1;
  }

  /** Takes every box on offer. Returns how many. */
  grab(p: Pos) {
    let n = 0;
    for (let i = 0; i < p.deg.length; i++)
      while (p.deg[i] === 3) {
        let e = this.exit(p, i);
        let at = i;
        for (;;) {
          n += this.draw(p, e);
          at = this.over(e, at);
          if (at < 0 || p.deg[at] !== 3) break;
          e = this.exit(p, at);
        }
      }
    // A junction may have opened boxes already passed.
    for (let e = this.gift(p); e >= 0; e = this.gift(p)) n += this.draw(p, e);
    return n;
  }

  /** How many boxes drawing `e` hands over. */
  gives(p: Pos, e: number) {
    const q = this.copy(p);
    this.draw(q, e);
    return this.grab(q);
  }

  /**
   * The run of boxes that opens from box `i`, which has three sides.
   * `lines[k]` closes the k-th box. `both` means the far end is on offer too.
   */
  run(p: Pos, i: number, from = this.exit(p, i)) {
    const lines: number[] = [];
    const boxes: number[] = [];
    let e = from;
    let at = i;
    let end = -1;
    for (;;) {
      lines.push(e);
      boxes.push(at);
      end = this.over(e, at);
      if (end < 0 || end === i || p.deg[end] !== 2) break;
      at = end;
      e = this.exit(p, at, e);
    }
    const both = end >= 0 && p.deg[end] === 3;
    if (both) boxes.push(end);
    return { lines, boxes, both, end };
  }

  /** Ways to answer the boxes on offer. */
  answers(p: Pos): Turn[] {
    const seen = new Uint8Array(p.deg.length);
    const out: Turn[] = [];
    const kinds = new Set<number>();
    for (let i = 0; i < p.deg.length; i++) {
      if (p.deg[i] !== 3 || seen[i]) continue;
      const r = this.run(p, i);
      for (const b of r.boxes) seen[b] = 1;
      const n = r.boxes.length;
      const kind = (r.end >= 0 && !r.both ? 1000 + i : 0) * 100 + n * 2 + (r.both ? 1 : 0);
      if (kinds.has(kind)) continue;
      kinds.add(kind);
      out.push(r.lines);
      if (r.both) {
        if (n >= 4) out.push([...r.lines.slice(0, n - 4), r.lines[n - 2]]);
      } else if (n >= 2) out.push([...r.lines.slice(0, n - 2), r.lines[n - 1]]);
    }
    return out;
  }

  /** Groups of open boxes joined across undrawn lines. */
  groups(p: Pos) {
    const seen = new Uint8Array(p.deg.length);
    const out: number[][] = [];
    for (let i = 0; i < p.deg.length; i++) {
      if (seen[i] || p.deg[i] === 4) continue;
      seen[i] = 1;
      const g = [i];
      for (let k = 0; k < g.length; k++)
        for (let d = 0; d < 4; d++) {
          const j = this.near[g[k] * 4 + d];
          if (j < 0 || seen[j] || p.on[this.sides[g[k] * 4 + d]]) continue;
          seen[j] = 1;
          g.push(j);
        }
      out.push(g);
    }
    return out;
  }

  /** Lines that open each group, smallest groups first. */
  openings(p: Pos, most = 99): number[] {
    const groups = this.groups(p).sort((x, y) => x.length - y.length);
    const out: number[] = [];
    const kinds = new Set<number>();
    for (const g of groups) {
      if (out.length >= most) break;
      let plain = true;
      let loop = true;
      for (const i of g) {
        if (p.deg[i] !== 2) plain = false;
        for (let d = 0; d < 4; d++)
          if (this.near[i * 4 + d] < 0 && !p.on[this.sides[i * 4 + d]]) loop = false;
      }
      if (plain) {
        const kind = g.length * 2 + (loop ? 1 : 0);
        if (kinds.has(kind)) continue;
        kinds.add(kind);
        out.push(this.opener(p, g));
        continue;
      }
      // A tangle: try the openings that give away different amounts.
      const amounts = new Set<number>();
      for (const i of g)
        for (let d = 0; d < 4; d++) {
          const e = this.sides[i * 4 + d];
          if (p.on[e] || out.includes(e)) continue;
          const j = this.near[i * 4 + d];
          if (j >= 0 && j < i) continue;
          if (p.deg[i] < 2 && (j < 0 || p.deg[j] < 2)) continue;
          const n = this.gives(p, e);
          if (amounts.has(n)) continue;
          amounts.add(n);
          out.push(e);
        }
    }
    return out;
  }

  /** The line that opens a plain chain. In the middle of a pair it can't be handed back. */
  opener(p: Pos, g: number[]) {
    if (g.length === 2) return this.g.between(g[0], g[1]);
    for (const i of g)
      for (let d = 0; d < 4; d++)
        if (this.near[i * 4 + d] < 0 && !p.on[this.sides[i * 4 + d]]) return this.sides[i * 4 + d];
    return this.exit(p, g[0]);
  }

  /** The line that gives away the fewest boxes. */
  cheapest(p: Pos, random?: Random) {
    const list = this.openings(p, 4);
    if (!list.length) return p.on.indexOf(0);
    return bestOf(list, (e) => -this.gives(p, e), random)!;
  }

  turns(p: Pos, safeLimit: number): Turn[] {
    const a = this.answers(p);
    if (a.length) return a;
    const safe = this.safe(p);
    if (safe.length) {
      const out = safe.slice(0, safeLimit).map((e) => [e]);
      // Giving up a box or two early can win control.
      for (const e of this.sacrifices(p)) out.push([e]);
      return out;
    }
    return this.openings(p).map((e) => [e]);
  }

  sacrifices(p: Pos) {
    const out: number[] = [];
    const seen = new Set<number>();
    for (let e = 0; e < p.on.length && out.length < 3; e++) {
      if (p.on[e] || this.most(p, e) !== 2) continue;
      const i = p.deg[this.a[e]] === 2 ? this.a[e] : this.b[e];
      if (seen.has(i)) continue;
      const r = this.run(p, i, this.exit(p, i, e));
      for (const b of r.boxes) seen.add(b);
      const j = this.over(e, i);
      if (j >= 0 && p.deg[j] === 2) {
        const o = this.run(p, j, this.exit(p, j, e));
        for (const b of o.boxes) seen.add(b);
        if (r.boxes.length + o.boxes.length === 2) out.push(e);
      } else if (r.boxes.length <= 2) out.push(r.lines[0]);
    }
    return out;
  }

  /** A quick guess at how the rest goes for the searching side. */
  guess(p: Pos) {
    const q = this.copy(p);
    this.grab(q);
    if (!q.left) return q.diff;
    const sign = q.who === 0 ? 1 : -1;
    const groups = this.groups(q);
    let short = 0;
    let long = 0;
    let longs = 0;
    let loose = 0;
    for (const g of groups) {
      if (g.some((i) => q.deg[i] < 2)) loose += g.length;
      else if (g.length < 3) short += g.length;
      else {
        long += g.length;
        longs++;
      }
    }
    if (loose) return q.diff;
    // The side that must open hands over the short chains and loses control of the long ones.
    const kept = longs ? long - 4 * (longs - 1) : 0;
    return q.diff - sign * (short + kept);
  }
}

const tables: Record<string, Table> = {};

export function choose(s: State, strength: Strength, random: Random): number {
  const key = `${s.size}:${s.scores.length}`;
  tables[key] ??= new Table(boardOf(s.size), s.scores.length);
  const t = tables[key];
  const p = t.pos(s);
  const gift = t.gift(p);
  const safe = t.safe(p);

  if (strength === 'easy') {
    if (gift >= 0)
      return random.next() < 0.9 ? gift : random.pick(t.g.edges.filter((e) => !p.on[e]));
    if (safe.length && random.next() < 0.95) return random.pick(safe);
    if (random.next() < 0.5) return t.cheapest(p, random);
    return random.pick(t.g.edges.filter((e) => !p.on[e]));
  }

  if (strength === 'medium' || t.seats > 2) {
    if (gift >= 0) return gift;
    if (safe.length) return random.pick(safe);
    return t.cheapest(p, random);
  }

  if (safe.length > 10) {
    if (gift >= 0) return gift;
    return random.pick(safe);
  }

  const r = search<Pos, Turn>(p, {
    moves: (q) => (q.left ? t.turns(q, 10) : []),
    apply: (q, m) => t.play(q, m),
    score: (q) => t.guess(q),
    over: (q) => !q.left,
    turn: (q) => q.who,
    seat: 0,
    nodes: 1500,
    depth: 16,
    random,
  });
  return r.move ? r.move[0] : gift >= 0 ? gift : t.cheapest(p, random);
}
