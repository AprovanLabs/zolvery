import { bestOf, budget, type Random, type Strength, WIN } from 'zolvery';
import { koAfter, liberties, put, type Shape, type State, shape } from './board';

/** A board the bot plays on in place. */
class Table {
  b: Int8Array;
  near: number[][];
  n: number;
  /** Stamps for scans that must remember whole groups. */
  mark = new Int32Array(81);
  id = 0;
  stones: number[] = [];
  libs: number[] = [];
  undo: number[] = [];
  scratch: number[] = [];
  /** Reader nodes left. */
  left = 0;

  constructor(sh: Shape, board: number[]) {
    this.b = Int8Array.from(board);
    this.near = sh.near;
    this.n = board.length;
  }

  /** Fills `stones` and `libs` for the group at `i`. */
  scan(i: number) {
    const { b, near, mark, stones, libs } = this;
    const id = ++this.id;
    const color = b[i];
    stones.length = 0;
    libs.length = 0;
    stones.push(i);
    mark[i] = id;
    for (let k = 0; k < stones.length; k++) {
      const ns = near[stones[k]];
      for (let j = 0; j < ns.length; j++) {
        const q = ns[j];
        if (mark[q] === id) continue;
        mark[q] = id;
        if (b[q] === color) stones.push(q);
        else if (b[q] === 0) libs.push(q);
      }
    }
  }

  play(i: number, color: number) {
    const out = this.scratch;
    out.length = 0;
    if (!put(this.near, this.b, i, color, out)) return -1;
    for (let k = 0; k < out.length; k++) this.undo.push(out[k]);
    this.undo.push(out.length, i);
    return out.length;
  }

  back() {
    const u = this.undo;
    const i = u.pop()!;
    const n = u.pop()!;
    const foe = 3 - this.b[i];
    this.b[i] = 0;
    for (let k = 0; k < n; k++) this.b[u.pop()!] = foe;
  }

  /** Points where the group just scanned can capture a neighbor. */
  counters(color: number) {
    const out: number[] = [];
    const own = this.stones.slice();
    const foe = 3 - color;
    for (const p of own)
      for (const q of this.near[p])
        if (this.b[q] === foe && liberties(this.near, this.b, q, 2) === 1) {
          this.scan(q);
          if (!out.includes(this.libs[0])) out.push(this.libs[0]);
        }
    return out;
  }

  /** Whether the group at `i`, with one liberty and its owner to move, is caught. */
  caught(i: number, depth: number): boolean {
    if (--this.left < 0 || depth > 14) return false;
    const color = this.b[i];
    this.scan(i);
    const tries = [this.libs[0], ...this.counters(color)];
    for (const m of tries) {
      if (this.play(m, color) < 0) continue;
      const l = liberties(this.near, this.b, i, 3);
      const dead = l === 1 || (l === 2 && this.hunt(i, depth + 1));
      this.back();
      if (!dead) return false;
    }
    return true;
  }

  /** Whether the group at `i`, with two liberties and the attacker to move, can be caught. */
  hunt(i: number, depth: number): boolean {
    if (--this.left < 0 || depth > 14) return false;
    const foe = 3 - this.b[i];
    this.scan(i);
    const a = this.libs[0];
    const c = this.libs[1];
    // Try first the liberty that leaves the defender fewer.
    const first = this.room(c, 3 - foe) <= this.room(a, 3 - foe) ? a : c;
    for (let k = 0; k < 2; k++) {
      const m = k ? (first === a ? c : a) : first;
      if (this.play(m, foe) < 0) continue;
      const dead = liberties(this.near, this.b, m, 2) > 1 && this.caught(i, depth + 1);
      this.back();
      if (dead) return true;
    }
    return false;
  }

  room(i: number, color: number) {
    let r = 0;
    for (const q of this.near[i])
      if (this.b[q] === 0) r++;
      else if (this.b[q] === color) r += 0.5;
    return r;
  }
}

interface Group {
  at: number;
  color: number;
  size: number;
  libs: number[];
}

function groups(t: Table): Group[] {
  const out: Group[] = [];
  const done = new Uint8Array(t.n);
  for (let i = 0; i < t.n; i++) {
    if (!t.b[i] || done[i]) continue;
    t.scan(i);
    for (const p of t.stones) done[p] = 1;
    out.push({ at: i, color: t.b[i], size: t.stones.length, libs: t.libs.slice() });
  }
  return out;
}

interface Ctx {
  t: Table;
  sh: Shape;
  goal: number;
  me: number;
  read: boolean;
  work: ReturnType<typeof budget>;
}

/**
 * Worth of the position to `c.me` with `side` to move. `got` holds the
 * captures of each color so far.
 */
function judge(c: Ctx, side: number, got: number[], read: boolean): number {
  const { t, goal, me } = c;
  const gs = groups(t);
  const other = 3 - side;
  let most = 0;
  let sum = 0;
  for (const g of gs)
    if (g.color === other && g.libs.length === 1) {
      sum += g.size;
      if (g.size > most) most = g.size;
    }
  if (most && got[side] + most >= goal) return side === me ? WIN : -WIN;
  const now = most + (sum - most) * 0.8;
  const unit = goal === 1 ? 1000 : 600;
  let v = (got[side] - got[other]) * unit + now * unit * 0.9;

  let risk = 0;
  let threats = 0;
  let gain = 0;
  for (const g of gs) {
    const l = g.libs.length;
    const mine = g.color === side;
    const weight = Math.min(g.size, goal === 1 ? 1 : 3);
    if (l === 1) {
      if (!mine) continue;
      threats++;
      if (now) risk += weight;
      else if (read) {
        t.left = 40;
        risk += t.caught(g.at, 0) ? weight : 0.05;
      } else risk += weight * 0.5;
    } else if (l === 2) {
      let dead = false;
      if (read && !(mine && now)) {
        t.left = 24;
        dead = t.hunt(g.at, 0);
      }
      if (mine) {
        if (dead) threats++;
        risk += (dead ? (now ? 0.9 : 0.15) : 0.1) * weight;
      } else if (dead) gain = Math.max(gain, 0.9 * weight);
      else gain += 0.1 * weight;
    } else if (l === 3) v += mine ? -20 : 20;
    v += (mine ? 1 : -1) * Math.min(l, 8) * 3;
  }
  if (threats >= 2) risk = Math.max(risk, 0.9);
  v += Math.min(gain, 2) * unit - Math.min(risk, 2) * unit;
  return side === me ? v : -v;
}

interface Option {
  i: number;
  v: number;
  took: number;
}

/** Promising moves for `side`, best first. */
function options(c: Ctx, side: number, ko: number, wide: boolean): Option[] {
  const { t, sh } = c;
  const gs = groups(t);
  const heat = new Float64Array(t.n);
  const foe = 3 - side;
  for (const g of gs) {
    const l = g.libs.length;
    const mine = g.color === side;
    const w = l === 1 ? 1000 : l === 2 ? (mine ? 120 : 160) : l === 3 ? 30 : wide ? 10 : 0;
    if (!w) continue;
    for (const p of g.libs) {
      heat[p] += w;
      if (l === 2) for (const q of t.near[p]) if (t.b[q] === 0) heat[q] += mine ? 40 : 60;
    }
  }
  if (wide)
    for (let i = 0; i < t.n; i++) {
      if (t.b[i] || heat[i]) continue;
      const r = sh.g.row(i);
      const col = sh.g.col(i);
      for (let dr = -2; dr <= 2 && !heat[i]; dr++)
        for (let dc = -2; dc <= 2; dc++) {
          const j = sh.g.at(r + dr, col + dc);
          if (j >= 0 && t.b[j] && Math.abs(dr) + Math.abs(dc) <= 2) {
            heat[i] = 5;
            break;
          }
        }
    }

  const out: Option[] = [];
  for (let i = 0; i < t.n; i++) {
    if (!heat[i] || t.b[i] || i === ko) continue;
    const took = t.play(i, side);
    if (took < 0) continue;
    let v = heat[i] + took * 2000 + sh.edge[i] * 12;
    const l = liberties(t.near, t.b, i, 5);
    if (l === 1) v -= 1500;
    else if (l === 2) v -= 60;
    else v += l * 15;
    for (const q of t.near[i])
      if (t.b[q] === foe) {
        const f = liberties(t.near, t.b, q, 3);
        if (f === 1) v += 200;
        else if (f === 2) v += 40;
      }
    t.back();
    out.push({ i, v, took });
  }
  return out.sort((a, b) => b.v - a.v);
}

function after(t: Table, i: number, took: number) {
  if (took !== 1) return -1;
  return koAfter(t.near, t.b, i, [t.undo[t.undo.length - 3]]);
}

function dive(
  c: Ctx,
  side: number,
  got: number[],
  ko: number,
  depth: number,
  alpha: number,
  beta: number,
): number {
  const max = side === c.me;
  if (depth <= 0 || c.work.done) return judge(c, side, got, c.read);
  const list = options(c, side, ko, false).slice(0, 5);
  if (!list.length) return judge(c, side, got, c.read);
  let best = max ? -Infinity : Infinity;
  for (const o of list) {
    c.work.spend();
    c.t.play(o.i, side);
    got[side] += o.took;
    let v: number;
    if (got[side] >= c.goal) v = max ? WIN + depth : -WIN - depth;
    else v = dive(c, 3 - side, got, after(c.t, o.i, o.took), depth - 1, alpha, beta);
    got[side] -= o.took;
    c.t.back();
    if (max) {
      if (v > best) best = v;
      if (v > alpha) alpha = v;
    } else {
      if (v < best) best = v;
      if (v < beta) beta = v;
    }
    if (alpha >= beta) break;
  }
  return best;
}

/** The point to play, or -1 to pass. */
export function choose(s: State, strength: Strength, random: Random): number {
  const sh = shape(s.size);
  const t = new Table(sh, s.board);
  const me = s.turn + 1;
  const got = [0, s.taken[0], s.taken[1]];
  if (s.passes && got[me] > got[3 - me]) return -1;

  if (!s.board.some((x) => x)) {
    const m = (s.size - 1) / 2;
    return sh.g.at(m + random.int(-1, 1), m + random.int(-1, 1));
  }

  const c: Ctx = {
    t,
    sh,
    goal: s.goal,
    me,
    read: strength === 'hard',
    work: budget(100),
  };
  let list = options(c, me, s.ko, true);
  if (!list.length) {
    for (let i = 0; i < t.n; i++)
      if (!t.b[i] && i !== s.ko) {
        const took = t.play(i, me);
        if (took < 0) continue;
        t.back();
        list.push({ i, v: 0, took });
      }
    if (!list.length) return -1;
  }

  const win = list.find((o) => got[me] + o.took >= s.goal);
  if (win && (strength !== 'easy' || random.next() < 0.8)) return win.i;

  if (strength === 'easy') {
    const pool = list.slice(0, 8);
    return bestOf(pool, (o) => Math.min(o.v, 1500) * 0.6 + random.next() * 500, random)!.i;
  }

  // Leave out moves that hand over a stone.
  const safe = list.filter((o) => o.v > -1000);
  if (!safe.length) return s.goal === 1 || got[me] >= got[3 - me] ? -1 : list[0].i;
  list = safe.slice(0, strength === 'hard' ? 10 : 6);

  const noise = strength === 'hard' ? 12 : 150;
  const scored = list.map((o) => {
    t.play(o.i, me);
    got[me] += o.took;
    const ko = after(t, o.i, o.took);
    const v = judge(c, 3 - me, got, true) + o.v * 0.1 + random.next() * noise;
    got[me] -= o.took;
    t.back();
    return { ...o, v, ko };
  });
  scored.sort((a, b) => b.v - a.v);
  if (strength === 'medium' || scored[0].v > WIN / 2) return scored[0].i;

  let best = scored[0].i;
  let high = -Infinity;
  for (const o of scored.slice(0, 6)) {
    t.play(o.i, me);
    got[me] += o.took;
    const v = dive(c, 3 - me, got, o.ko, 2, high - 20, Infinity) + random.next() * noise;
    got[me] -= o.took;
    t.back();
    if (v > high) {
      high = v;
      best = o.i;
    }
  }
  return best;
}
