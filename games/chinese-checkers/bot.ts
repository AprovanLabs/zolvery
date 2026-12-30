import { bestOf, type Jumps, type Random, type Strength, search, WIN } from 'zolvery';
import {
  ASIDE,
  arrived,
  CORNER,
  G,
  late,
  OUT,
  opposite,
  piecesOf,
  rulesOf,
  type State,
} from './board';

interface Play {
  from: number;
  to: number;
  gain: number;
}

interface Side {
  seat: number;
  corner: number;
  pieces: number[];
  cost: number[];
  rules: Jumps;
  total: number;
  won: boolean;
}

const costs = new Map<number, number[]>();
/** What standing on each cell costs a piece headed for corner `goal`. */
function costTo(goal: number) {
  let cost = costs.get(goal);
  if (!cost) {
    cost = G.fill((i) => {
      const d = 8 - OUT[goal][i];
      // Stragglers cost extra, and so does wandering off the middle line.
      return d * 10 + d * d + ASIDE[goal][i];
    });
    costs.set(goal, cost);
  }
  return cost;
}

/** The `most` moves that gain the most ground. */
function plays(board: number[], side: Side, most: number): Play[] {
  const out: Play[] = [];
  const { cost, rules } = side;
  for (const from of side.pieces) {
    const to = rules.reach(board, from);
    for (let k = 0; k < to.length; k++)
      out.push({ from, to: to[k], gain: cost[from] - cost[to[k]] });
  }
  out.sort((a, b) => b.gain - a.gain);
  if (out.length > most) out.length = most;
  return out;
}

function shift(board: number[], side: Side, from: number, to: number) {
  board[from] = 0;
  board[to] = side.seat + 1;
  side.pieces[side.pieces.indexOf(from)] = to;
  side.total += side.cost[to] - side.cost[from];
}

export function choose(s: State, seat: number, strength: Strength, random: Random): number[] {
  const board = s.board.slice();
  const mixed = late({ ...s, turns: s.turns + 1 });
  const side = (who: number): Side => {
    const corner = s.corners[who];
    const cost = costTo(opposite(corner));
    const pieces = piecesOf(board, who);
    let total = 0;
    for (const i of pieces) total += cost[i];
    return { seat: who, corner, pieces, cost, rules: rulesOf(s, who), total, won: false };
  };
  const lands = (who: Side, to: number) =>
    CORNER[to] === opposite(who.corner) &&
    arrived(board, who.corner, who.seat, who.pieces.length, mixed);
  const me = side(seat);
  const done = (p: Play) => me.rules.path(s.board, p.from, p.to)!;

  const hard = strength === 'hard';
  let first = plays(board, me, hard ? 8 : 6);
  for (const p of first) {
    shift(board, me, p.from, p.to);
    const win = lands(me, p.to);
    shift(board, me, p.to, p.from);
    if (win) return done(p);
  }
  // Going forward whenever it can keeps the bot from shuffling in place.
  if (first[0].gain > 0) first = first.filter((p) => p.gain > 0);
  else {
    const was = s.recent.find((m) => m.seat === seat)?.path;
    const fresh = was ? first.filter((p) => p.from !== was[was.length - 1]) : first;
    if (fresh.length) first = fresh;
  }

  if (strength === 'easy') {
    // Often settles for a lesser move, though seldom a backward one.
    const ahead = first.filter((p) => p.gain > 0);
    if (ahead.length && random.next() < 0.6) return done(random.pick(ahead));
    return done(bestOf(first, (p) => p.gain, random)!);
  }

  // Varied openings keep games from repeating.
  if (s.turns < 3 * s.corners.length) {
    const near = first.filter((p) => p.gain >= first[0].gain - 6);
    if (near.length > 1) return done(random.pick(near));
  }

  // Hard weighs the rival's reply in a duel. Otherwise the bot plans its own route.
  const rival = hard && s.corners.length === 2 ? side(1 - seat) : null;
  const sides = rival ? [me, rival] : [me];
  const line = { at: 0 };
  let opening: Play[] | null = first;
  const width = hard ? 5 : 4;
  const { move } = search<typeof line, Play>(line, {
    moves: (l) => {
      const list = opening ?? plays(board, sides[l.at], width);
      opening = null;
      return list;
    },
    apply(l, p) {
      const who = sides[l.at];
      shift(board, who, p.from, p.to);
      who.won = lands(who, p.to);
      l.at = (l.at + 1) % sides.length;
      return l;
    },
    undo(l, p) {
      l.at = (l.at + sides.length - 1) % sides.length;
      const who = sides[l.at];
      shift(board, who, p.to, p.from);
      who.won = false;
    },
    over: () => me.won || !!rival?.won,
    turn: (l) => sides[l.at].seat,
    seat,
    score: () => {
      if (me.won) return WIN;
      if (rival?.won) return -WIN;
      return (rival ? rival.total * 0.6 : 0) - me.total;
    },
    order: (_, p) => p.gain,
    nodes: hard ? (rival ? 120 : 70) : 30,
    depth: hard ? 3 : 2,
    width,
    random,
  });
  return done(move!);
}
