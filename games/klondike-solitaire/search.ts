// Finds a winning line in a Klondike deal with every card known.
import {
  built,
  fits,
  goesHome,
  HOME,
  rank,
  type State,
  type Step,
  suit,
  top,
  WASTE,
} from './rules';

export interface Pos {
  cols: number[][];
  down: number[];
  home: number[];
  talon: number[];
  up: Pos | null;
  step: Step | null;
  depth: number;
  score: number;
}

const keyOf = (p: Pos) =>
  `${p.home.join(',')}|${p.cols
    .map((c, i) => `${p.down[i]}:${c.join(',')}`)
    .sort()
    .join('/')}`;

function child(p: Pos, step: Step): Pos {
  const [from, to, n] = step;
  const q: Pos = {
    cols: p.cols.slice(),
    down: p.down.slice(),
    home: p.home.slice(),
    talon: p.talon,
    up: p,
    step,
    depth: p.depth + 1,
    score: 0,
  };
  let cards: number[];
  if (from === WASTE) {
    cards = [n];
    q.talon = p.talon.filter((c) => c !== n);
  } else if (from >= HOME) {
    cards = [(from - HOME) * 13 + --q.home[from - HOME]];
  } else {
    const col = p.cols[from];
    cards = col.slice(col.length - n);
    q.cols[from] = col.slice(0, col.length - n);
    if (q.down[from] && q.down[from] === q.cols[from].length) q.down[from]--;
  }
  if (to >= HOME) q.home[to - HOME]++;
  else q.cols[to] = p.cols[to].concat(cards);
  return q;
}

function safe(p: Pos, c: number) {
  const r = rank(c);
  if (r < 2) return true;
  const o = suit(c) & 1 ? 0 : 1;
  return p.home[o] >= r && p.home[o + 2] >= r;
}

function settle(p: Pos): Pos {
  for (let again = true; again; ) {
    again = false;
    for (let i = 0; i < 7; i++) {
      const c = top(p.cols[i]);
      if (goesHome(p, c) && safe(p, c)) {
        p = child(p, [i, HOME + suit(c), 1]);
        again = true;
      }
    }
    for (const c of p.talon)
      if (goesHome(p, c) && safe(p, c)) {
        p = child(p, [WASTE, HOME + suit(c), c]);
        again = true;
        break;
      }
  }
  return p;
}

function moves(p: Pos): Step[] {
  const out: Step[] = [];
  const empty = p.cols.findIndex((c) => !c.length);
  const targets = (c: number, skip: number) => {
    const t: number[] = [];
    for (let i = 0; i < 7; i++) {
      const u = top(p.cols[i]);
      if (i !== skip && u >= 0 && fits(c, u)) t.push(i);
    }
    if (empty >= 0 && rank(c) === 12) t.push(empty);
    return t;
  };
  for (let i = 0; i < 7; i++) {
    const col = p.cols[i];
    const c = top(col);
    if (c < 0) continue;
    if (goesHome(p, c)) out.push([i, HOME + suit(c), 1]);
    const d = p.down[i];
    if (d > 0 || rank(col[0]) !== 12)
      for (const t of targets(col[d], i)) out.push([i, t, col.length - d]);
    for (let k = d + 1; k < col.length; k++) {
      const under = col[k - 1];
      // Split only to free a card or to make room for another.
      const room =
        p.talon.some((x) => fits(x, under)) ||
        p.cols.some((o, j) => j !== i && o.length && p.down[j] > 0 && fits(o[p.down[j]], under));
      if (goesHome(p, under) || room)
        for (const t of targets(col[k], i)) out.push([i, t, col.length - k]);
    }
  }
  for (const c of p.talon) {
    if (goesHome(p, c)) out.push([WASTE, HOME + suit(c), c]);
    for (const t of targets(c, -1)) out.push([WASTE, t, c]);
  }
  for (let f = 0; f < 4; f++) {
    if (p.home[f] < 3) continue;
    const c = f * 13 + p.home[f] - 1;
    const wanted =
      p.talon.some((x) => fits(x, c)) ||
      p.cols.some((o, j) => p.down[j] > 0 && fits(o[p.down[j]], c));
    if (wanted) for (const t of targets(c, -1)) out.push([HOME + f, t, 1]);
  }
  return out;
}

function rate(p: Pos) {
  let hidden = 0;
  let empty = 0;
  for (let i = 0; i < 7; i++) {
    hidden += p.down[i] * p.down[i] * 0.6 + p.down[i] * 4;
    if (!p.cols[i].length) empty++;
  }
  return built(p) * 3 - hidden - p.talon.length * 1.5 + empty * 3 - p.depth * 0.4;
}

class Heap {
  a: Pos[] = [];
  push(p: Pos) {
    const a = this.a;
    let i = a.push(p) - 1;
    while (i > 0) {
      const u = (i - 1) >> 1;
      if (a[u].score >= p.score) break;
      a[i] = a[u];
      i = u;
    }
    a[i] = p;
  }
  pop(): Pos {
    const a = this.a;
    const r = a[0];
    const last = a.pop()!;
    if (a.length) {
      let i = 0;
      for (;;) {
        let k = 2 * i + 1;
        if (k >= a.length) break;
        if (k + 1 < a.length && a[k + 1].score > a[k].score) k++;
        if (a[k].score <= last.score) break;
        a[i] = a[k];
        i = k;
      }
      a[i] = last;
    }
    return r;
  }
}

/** A winning line. A step from the waste names its card in place of a count. */
export function solve(
  l: Pick<State, 'cols' | 'down' | 'home' | 'stock' | 'waste'>,
  limit: number,
): Step[] | null {
  let root: Pos = {
    cols: l.cols,
    down: l.down,
    home: l.home,
    talon: l.stock.concat(l.waste),
    up: null,
    step: null,
    depth: 0,
    score: 0,
  };
  root = settle(root);
  const heap = new Heap();
  const seen = new Set([keyOf(root)]);
  heap.push(root);
  for (let n = 0; n < limit && heap.a.length; n++) {
    const p = heap.pop();
    if (built(p) === 52) {
      const path: Step[] = [];
      for (let q: Pos | null = p; q?.step; q = q.up) path.push(q.step);
      return path.reverse();
    }
    for (const m of moves(p)) {
      const q = settle(child(p, m));
      const k = keyOf(q);
      if (seen.has(k)) continue;
      seen.add(k);
      q.score = rate(q);
      heap.push(q);
    }
  }
  return null;
}
