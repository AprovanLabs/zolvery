import { bestOf, type Random, type Seat, type Strength, sample } from 'zolvery';
import {
  affords,
  apply,
  type Errand,
  errandsLeft,
  isFree,
  legal,
  ORDERS,
  over,
  type State,
  total,
  turnOf,
  worth,
  yieldOf,
} from './rules';

function clone(s: State): State {
  return {
    round: s.round,
    line: s.line,
    step: s.step,
    stalls: s.stalls.map((x) => ({
      gives: x.gives,
      at: x.at.slice(),
      room: x.room,
      extra: x.extra,
    })),
    orders: s.orders.map((o) => ({ id: o.id, tip: o.tip })),
    next: s.next,
    players: s.players.map((p) => ({ bag: p.bag.slice(), points: p.points, filled: p.filled })),
    last: null,
  };
}

/** How much of an order's worth to count on, by the errands it still takes. */
const FADE = [0.95, 0.78, 0.6, 0.45, 0.33];

/** What a player is likely to finish with, given `left` more errands. */
function value(s: State, seat: Seat, left: number) {
  const p = s.players[seat];
  const bag = p.bag;
  const held = total(bag);
  if (left <= 0) return p.points + held * 0.04 + p.filled * 0.001;
  let best = 0;
  let second = 0;
  for (let i = 0; i < s.orders.length; i++) {
    const o = s.orders[i];
    const c = ORDERS[o.id].cost;
    const miss =
      Math.max(0, c[0] - bag[0]) + Math.max(0, c[1] - bag[1]) + Math.max(0, c[2] - bag[2]);
    const need = (miss + 1) >> 1;
    if (need > left) continue;
    const v = worth(o) * FADE[Math.min(4, need)] - miss * 0.7;
    if (v > best) {
      second = best;
      best = v;
    } else if (v > second) second = v;
  }
  const spare = left > 2 ? 0.55 : left > 1 ? 0.3 : 0.1;
  return p.points + best * 0.85 + second * 0.15 + Math.min(held, 8) * spare;
}

/** How the table looks to one seat. */
function judge(s: State, me: Seat) {
  const n = s.players.length;
  // Seats yet to move this round are an errand behind.
  const v = (i: Seat) => {
    const left = errandsLeft(s, i);
    return value(s, i, left) + left * 3;
  };
  let top = -1e9;
  let sum = 0;
  for (let i = 0; i < n; i++) {
    if (i === me) continue;
    const x = v(i);
    sum += x;
    if (x > top) top = x;
  }
  return v(me) - (n === 2 ? top : 0.5 * top + (0.3 * sum) / (n - 1));
}

/** The errand that looks best for whoever runs it, judged without copying the table. */
function quick(s: State, noise: number, roll: () => number): Errand {
  const me = turnOf(s);
  const p = s.players[me];
  const bag = p.bag;
  const pts = p.points;
  const left = errandsLeft(s, me) - 1;
  const have = [0, 0, 0];
  p.bag = have;
  let stall = 0;
  let order = -1;
  let top = -1e9;
  for (let i = 0; i < s.stalls.length; i++) {
    const st = s.stalls[i];
    if (!isFree(st)) continue;
    const g = yieldOf(st);
    for (let j = -1; j < s.orders.length; j++) {
      have[0] = bag[0] + g[0];
      have[1] = bag[1] + g[1];
      have[2] = bag[2] + g[2];
      p.points = pts;
      const o = j >= 0 ? s.orders[j] : null;
      if (o) {
        const c = ORDERS[o.id].cost;
        if (!affords(have, c)) continue;
        p.points += worth(o);
        have[0] -= c[0];
        have[1] -= c[1];
        have[2] -= c[2];
        s.orders[j] = { id: s.next, tip: 0 };
      }
      const v = value(s, me, left) + roll() * noise;
      if (o) s.orders[j] = o;
      if (v > top) {
        top = v;
        stall = i;
        order = j;
      }
    }
  }
  p.bag = bag;
  p.points = pts;
  return { stall, order };
}

/** A cheap generator for imagined play. */
function dice(seed: number) {
  let x = Math.floor((seed % 1) * 4294967295) | 1;
  return () => {
    x ^= x << 13;
    x ^= x >>> 17;
    x ^= x << 5;
    return (x >>> 0) / 4294967296;
  };
}

export function choose(s: State, strength: Strength, random: Random): Errand {
  const me = turnOf(s);
  const n = s.players.length;
  const moves = legal(s);
  if (moves.length === 1) return moves[0];
  // Gentler bots judge an errand at a glance, and loosen up at crowded tables.
  const crowd = n - 2;
  const closing = errandsLeft(s, me) === 1;
  const roll = () => random.next();
  if (strength === 'easy') {
    if (closing) return quick(s, 1, roll);
    return roll() < 0.3 + crowd * 0.1 ? random.pick(moves) : quick(s, 5, roll);
  }
  if (strength === 'medium' && roll() >= 0.25 - crowd * 0.1)
    return quick(s, closing ? 0.5 : 1.5 + crowd, roll);

  const guess = random.int(0, ORDERS.length - 1);
  const ranked = moves
    .map((e) => {
      const t = clone(s);
      apply(t, e, () => guess);
      return { e, v: judge(t, me) };
    })
    .sort((a, b) => b.v - a.v);
  const hard = strength === 'hard';
  const short = ranked.slice(0, hard ? 6 : 4).map((r) => r.e);
  // Look through the coming round of errands, with everyone playing for themselves.
  const horizon = hard ? n + 1 : 1;
  const found = sample({
    moves: short,
    world: (r) => r.next(),
    nodes: hard ? 120 : 8,
    random,
    playout: (seed, e) => {
      const roll = dice(seed);
      const refill = () => Math.floor(roll() * ORDERS.length);
      const t = clone(s);
      apply(t, e, refill);
      for (let i = 0; i < horizon && !over(t); i++) apply(t, quick(t, 0.8, roll), refill);
      return judge(t, me);
    },
  });
  if (hard) return found.move!;
  return bestOf(found.ranked, (r) => r.score + random.next() * 2.5)!.move;
}
