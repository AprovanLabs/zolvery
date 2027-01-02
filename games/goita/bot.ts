import { bestOf, type Random, type Seat, type Strength, without } from 'zolvery';
import {
  apply,
  COPIES,
  count,
  facing,
  type GoitaMove,
  KINDS,
  legal,
  mateOf,
  type Piece,
  SEATS,
  SET,
  type State,
  side,
  VALUE,
  type View,
  worth,
} from './rules';

type Table = Pick<State, 'pairs' | 'turn' | 'ducked'>;

/** How much a piece is worth keeping, for answering later. */
const KEEP: Record<Piece, number> = { P: 3, L: 5, N: 4, S: 6, G: 6, B: 8, R: 8, K: 14 };

/** Copies of each kind this hand hasn't seen. */
function unseen(t: Table, hand: readonly Piece[]): Record<Piece, number> {
  const u = { ...COPIES };
  for (const c of hand) u[c]--;
  for (const p of t.pairs) {
    u[p.attack]--;
    if (p.first) u[p.first]--;
  }
  return u;
}

/** The chance that `foe` can answer `k`. */
function danger(t: Table, u: Record<Piece, number>, foe: Seat, k: Piece, left: number[]) {
  if (k === 'K') return 0;
  let copies = u[k] + (k === 'L' || k === 'P' ? 0 : u.K * 0.7);
  if (copies <= 0) return 0;
  if (t.ducked[foe].includes(k)) copies *= 0.3;
  const all = left.reduce((a, b) => a + b, 0) - left[t.turn] || 1;
  const share = left[foe] / all;
  return 1 - (1 - Math.min(0.9, share)) ** copies;
}

/** How well the last two pieces can finish. */
function finish(hand: readonly Piece[]) {
  const [a, b] = hand;
  if (a === b) return VALUE[a] * 1.6;
  return Math.max(VALUE[a], VALUE[b]);
}

function rate(
  t: Table,
  hand: readonly Piece[],
  left: number[],
  u: Record<Piece, number>,
  m: GoitaMove,
): number {
  const me = t.turn;
  const f = facing(t, me);
  const last = t.pairs[t.pairs.length - 1];
  const foes = [(me + 1) % 4, (me + 3) % 4];
  const threat = Math.min(left[foes[0]], left[foes[1]]);
  if (m[0] === 'pass') {
    if (last.seat === mateOf(me)) return left[last.seat] <= 2 ? 40 : left[me] <= 2 ? -20 : 12;
    return threat <= 2 ? -30 : left[last.seat] <= 4 ? -14 : -6;
  }
  const [a, b] = m[1];
  if (hand.length === 2) return 100 + worth(a, b, !f);
  const rest = without(without(hand, a), b);
  const risk = 1 - (1 - danger(t, u, foes[0], b, left)) * (1 - danger(t, u, foes[1], b, left));
  let s = -risk * (threat <= 2 ? 40 : rest.length === 2 ? 30 : 20);
  // Holding more of the kind attacked with keeps control.
  s += count(rest, b) * 4;
  if (!f) s -= KEEP[a] + VALUE[a] * 0.15 - (count(rest, a) === 0 ? 3 : 0);
  else if (a === 'K' && f !== 'K') s -= rest.length === 2 || threat <= 2 ? 4 : 14;
  s -= VALUE[b] * 0.2;
  if (rest.length === 2) s += finish(rest) * 0.5;
  else s += Math.max(...rest.map((c) => VALUE[c])) * 0.15 + count(rest, 'K') * 3;
  // A partner with few pieces left may welcome a kind they have used.
  const mate = mateOf(me);
  if (left[mate] <= 4 && t.pairs.some((p) => p.seat === mate && p.attack === b)) s += 4;
  return s;
}

function ranked(t: Table, hand: readonly Piece[], left: number[]) {
  const u = unseen(t, hand);
  return legal(t, hand)
    .map((m) => ({ m, s: rate(t, hand, left, u, m) }))
    .sort((x, y) => y.s - x.s);
}

const counts = (s: State) => s.hands.map((h) => h.length);

/** A quick move inside a playout. */
function quick(s: State): GoitaMove {
  const hand = s.hands[s.turn];
  const all = legal(s, hand);
  if (all.length === 1) return all[0];
  // Inside a playout, only what that seat would know.
  const t = {
    ...s,
    pairs: s.pairs.map((p) => (p.hidden && p.seat !== s.turn ? { ...p, first: null } : p)),
  };
  const u = unseen(t, hand);
  const left = counts(s);
  return bestOf(all, (m) => rate(t, hand, left, u, m))!;
}

function clone(s: State): State {
  return {
    ...s,
    scores: s.scores.slice(),
    pairs: s.pairs.slice(),
    passed: s.passed.slice(),
    ducked: s.ducked.map((d) => d.slice()),
    hands: s.hands.slice(),
  };
}

/** Guesses the hidden hands from what `seat` has seen. */
function guess(v: View, seat: Seat, random: Random): State {
  const { cards, left, ...t } = v;
  let pool = SET.slice();
  for (const c of cards) pool = without(pool, c);
  for (const p of v.pairs) {
    pool = without(pool, p.attack);
    if (p.first) pool = without(pool, p.first);
  }
  pool = random.shuffle(pool);
  const hands: Piece[][] = SEATS.map((i) => (i === seat ? cards.slice() : []));
  for (const i of v.fives) {
    if (i === seat) continue;
    const used = v.pairs.reduce(
      (n, p) => n + (p.seat === i ? +(p.attack === 'P') + +(p.first === 'P') : 0),
      0,
    );
    const hidden = v.pairs.filter((p) => p.seat === i && p.hidden).length;
    for (let k = used + hidden; k < 5 && hands[i].length < left[i] && pool.includes('P'); k++) {
      pool = without(pool, 'P');
      hands[i].push('P');
    }
  }
  // Seats that passed on a lance or pawn most likely hold none.
  const others = SEATS.filter((i) => i !== seat).sort(
    (x, y) => v.ducked[y].length - v.ducked[x].length,
  );
  for (const i of others)
    while (hands[i].length < left[i]) {
      let k = pool.findIndex((c) => !v.ducked[i].some((d) => (d === 'L' || d === 'P') && d === c));
      if (k < 0) k = 0;
      hands[i].push(pool.splice(k, 1)[0]);
    }
  const pairs = v.pairs.map((p) => (p.first ? p : { ...p, first: pool.pop()! }));
  return clone({ ...t, pairs, hands, target: 1e9 });
}

function playout(w: State, m: GoitaMove, seat: Seat) {
  const s = clone(w);
  apply(s, m);
  while (s.phase === 'play') apply(s, quick(s));
  const x = s.scored!;
  return side(x.winner) === side(seat) ? 20 + x.points : -20 - x.points;
}

export function choose(v: View, seat: Seat, strength: Strength, random: Random): GoitaMove {
  const list = ranked(v, v.cards, v.left);
  if (list.length === 1) return list[0].m;
  const all = list.map((x) => x.m);
  if (strength === 'easy') {
    const plays = all.filter((m) => m[0] === 'play');
    if (facing(v, seat) && random.next() < 0.35) return ['pass'];
    return random.next() < 0.75 ? random.pick(plays) : all[0];
  }
  if (v.cards.length === 2) return all[0];
  if (strength === 'medium') return random.next() < 0.3 ? random.pick(all.slice(0, 5)) : all[0];

  const tries = list.slice(0, 6);
  const pass = list.find((x) => x.m[0] === 'pass');
  if (pass && !tries.includes(pass)) tries[5] = pass;
  const worlds = Array.from({ length: 16 }, () => guess(v, seat, random));
  return bestOf(tries, ({ m, s }) => {
    let sum = 0;
    for (const w of worlds) sum += playout(w, m, seat);
    return sum / worlds.length + (s - list[0].s) * 0.25;
  })!.m;
}

/** Whether to keep a hand in which one's partner was dealt five pawns. */
export function keeps(v: View, strength: Strength, random: Random) {
  if (strength === 'easy') return random.next() < 0.6;
  const power = v.cards.reduce((n, c) => n + KEEP[c], 0);
  const twins = KINDS.reduce((n, k) => n + Math.max(0, count(v.cards, k) - 1), 0);
  return power + twins * 3 >= 48;
}
