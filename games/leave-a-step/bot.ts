import { type Random, type Strength, search, WIN } from 'zolvery';
import { g, type Move, movesOf, NEAR, type State, TOP } from './rules';

/** A search position changed in place. A move is `piece * 32 + square`. */
interface Pos {
  h: number[];
  p: number[];
  turn: number;
  won: number;
  /** Squares left by the moves on the current line. */
  back: number[];
}

const HEIGHT = [0, 10, 25, 50, 0];
const CENTER = g.cells.map((i) => 2 - Math.max(Math.abs(g.row(i) - 2), Math.abs(g.col(i) - 2)));

const LEVELS: Record<Strength, { nodes: number; depth: number; noise: number }> = {
  easy: { nodes: 200, depth: 1, noise: 30 },
  medium: { nodes: 600, depth: 2, noise: 12 },
  hard: { nodes: 2500, depth: 8, noise: 3 },
};

const taken = (p: number[], i: number) => p[0] === i || p[1] === i || p[2] === i || p[3] === i;

function list({ h, p, turn }: Pos): number[] {
  const out: number[] = [];
  const keys: number[] = [];
  for (let k = turn * 2; k < turn * 2 + 2; k++) {
    const from = p[k];
    const reach = h[from] + 1;
    const near = NEAR[from];
    for (let n = 0; n < near.length; n++) {
      const to = near[n];
      if (h[to] > reach || taken(p, to)) continue;
      if (h[to] === TOP) return [k * 32 + to];
      // Insert in order, higher and more central squares first.
      const key = h[to] * 4 + CENTER[to];
      let j = out.length;
      while (j > 0 && keys[j - 1] < key) {
        out[j] = out[j - 1];
        keys[j] = keys[j - 1];
        j--;
      }
      out[j] = k * 32 + to;
      keys[j] = key;
    }
  }
  return out;
}

/** How well one side stands, or `WIN` when it could win on its move. */
function side({ h, p }: Pos, seat: number): number {
  let v = 0;
  let any = false;
  for (let k = seat * 2; k < seat * 2 + 2; k++) {
    const from = p[k];
    const at = h[from];
    v += HEIGHT[at] + CENTER[from] * 3;
    const near = NEAR[from];
    for (let n = 0; n < near.length; n++) {
      const to = near[n];
      const d = h[to];
      if (d > at + 1 || taken(p, to)) continue;
      if (d === TOP) return WIN;
      any = true;
      v += 1.5;
      if (d > at) v += 2 + d * 2;
    }
  }
  return any ? v : -WIN;
}

export function choose(s: State, strength: Strength, random: Random): Move {
  const all = movesOf(s);
  const win = all.find((m) => s.levels[m.to] === TOP);
  if (win) return win;
  if (all.length === 1) return all[0];
  const me = s.turn;
  const { nodes, depth, noise } = LEVELS[strength];
  const root: Pos = { h: s.levels.slice(), p: s.pieces.slice(), turn: me, won: -1, back: [] };
  const spread: number[] = [];
  for (let i = 0; i < 128; i++) spread.push(random.next() * noise);
  let bias = 0;

  const found = search<Pos, number>(root, {
    moves: list,
    apply: (n, m) => {
      const k = m >> 5;
      const to = m & 31;
      const from = n.p[k];
      if (!n.back.length) bias = spread[m];
      n.back.push(from);
      n.h[from]++;
      n.p[k] = to;
      if (n.h[to] === TOP) n.won = n.turn;
      n.turn = 1 - n.turn;
      return n;
    },
    undo: (n, m) => {
      const from = n.back.pop()!;
      n.p[m >> 5] = from;
      n.h[from]--;
      n.won = -1;
      n.turn = 1 - n.turn;
    },
    over: (n) => n.won >= 0,
    score: (n) => {
      if (n.won >= 0) return n.won === me ? WIN : -WIN;
      const next = side(n, n.turn);
      if (next === WIN || next === -WIN) return n.turn === me ? next : -next;
      const other = side(n, 1 - n.turn);
      // The side waiting can't use a winning square yet, and may be freed.
      const wait = other === WIN ? 150 : other === -WIN ? -60 : other;
      return bias + (n.turn === me ? next - wait : wait - next);
    },
    nodes,
    depth,
    strength: strength === 'easy' ? 'easy' : 'hard',
    random,
  });
  const m = found.move!;
  return { from: s.pieces[m >> 5], to: m & 31 };
}
