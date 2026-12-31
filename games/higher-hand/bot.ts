// Splits a hand into the cheapest set of plays and keeps strong plays back.
import type { PlayingCard, Random, Seat, Strength } from 'zolvery';
import { climbOf, toBeat, type View } from './rules';
import {
  cardsFor,
  count,
  isBomb,
  RANKS_HELD,
  type Shape,
  shapeOf,
  shapesIn,
  shift,
  TWO,
} from './shapes';

const SINGLE: number[] = [];
const PAIR: number[] = [];
const TRIPLE: number[] = [];
const RUN: number[] = [];
for (let r = 0; r < RANKS_HELD; r++) {
  const x = r / 12;
  const high = x ** 6;
  SINGLE.push(1 - 0.6 * x - high);
  PAIR.push(0.6 - 0.6 * x - 1.2 * high);
  TRIPLE.push(-1.15 - 0.4 * x);
  RUN.push(0.5 - 0.7 * x);
}
const SETS = [[], SINGLE, PAIR, TRIPLE, TRIPLE.map((v) => v - 0.3)];

const cost = (s: Shape) =>
  s.run ? RUN[s.rank + s.size - 1] - 0.05 * (s.size - 3) : SETS[s.size][s.rank];

interface Plan {
  cost: number;
  plays: Shape[];
}

const EMPTY: Plan = { cost: 0, plays: [] };
const plans = new Map<string, Plan>();
const KEPT_PLANS = 4000;

/** The cheapest way to split the cards from rank `from` up. */
function plan(c: number[], from = 0): Plan {
  let r = from;
  while (r < RANKS_HELD && !c[r]) r++;
  if (r === RANKS_HELD) return EMPTY;
  let key = '';
  for (let i = r; i < RANKS_HELD; i++) key += c[i];
  key = `${String.fromCharCode(97 + r)}${key}`;
  const known = plans.get(key);
  if (known) return known;

  let best = EMPTY;
  let low = Infinity;
  const consider = (s: Shape) => {
    shift(c, s, -1);
    const rest = plan(c, r);
    shift(c, s, 1);
    const total = cost(s) + rest.cost;
    if (total < low) {
      low = total;
      best = { cost: total, plays: [s, ...rest.plays] };
    }
  };
  let len = 0;
  while (r + len < TWO && c[r + len]) len++;
  for (let size = len; size >= 3; size--) consider({ run: true, rank: r, size });
  const k = c[r];
  consider({ run: false, rank: r, size: k });
  if (k === 4) consider({ run: false, rank: r, size: 2 });

  if (plans.size >= KEPT_PLANS) plans.clear();
  plans.set(key, best);
  return best;
}

interface Mind {
  c: number[];
  n: number;
  unseen: number[];
  fewest: number;
  after: number;
  owner: number;
}

/** A rough chance that nobody beats `s`. */
function control(me: Mind, s: Shape) {
  let above = 0;
  if (s.run) {
    for (let r = s.rank + 1; r + s.size <= TWO; r++) {
      let ok = true;
      for (let i = 0; i < s.size && ok; i++) ok = me.unseen[r + i] > 0;
      if (ok) above++;
    }
    return (s.size >= 5 ? 0.8 : 0.65) ** above;
  }
  for (let r = s.rank + 1; r < RANKS_HELD; r++) if (me.unseen[r] >= s.size) above++;
  return [0, 0.6, 0.85, 0.93, 0.93][s.size] ** above;
}

/** Lower is better. */
function rate(me: Mind, s: Shape, on: Shape | null) {
  shift(me.c, s, -1);
  const rest = plan(me.c);
  shift(me.c, s, 1);
  let v = rest.cost;
  const hold = control(me, s);
  let loose = 0;
  for (const p of rest.plays) if (control(me, p) < 0.8) loose++;
  if (loose <= 1) v -= 4 * hold;
  else if (loose === 2) v -= 0.8 * hold;
  if (rest.plays.length === 1) v -= 0.3;
  const x = s.rank / 12;
  if (!on) {
    v += 0.5 * x - 0.2 * s.size;
    if (isBomb(s)) v += 0.3;
    if (!s.run && s.size === 1 && me.after === 1) v += 3 * (1 - hold);
    if (!s.run && s.size === 2 && me.after === 2) v += 1.5 * (1 - hold);
  } else {
    v += 0.2 * x;
    if (me.fewest <= 2) v -= hold;
  }
  return v;
}

function wait(me: Mind) {
  return plan(me.c).cost + 0.6 + (me.fewest <= 2 ? 1 : 0) + (me.owner <= 5 ? 0.3 : 0);
}

/** Always the lowest play: the biggest group on the lowest card, and the cheapest answer. */
export function lowest(options: Shape[], on: Shape | null, n: number): Shape | null {
  let best: Shape | null = null;
  for (const s of options) {
    if (s.size === n) return s;
    if (!best) best = s;
    else if (on) {
      const odd = isBomb(s) && !isBomb(on);
      const was = isBomb(best) && !isBomb(on);
      if (odd !== was ? was : s.rank < best.rank) best = s;
    } else if (s.rank < best.rank || (s.rank === best.rank && s.size > best.size)) best = s;
  }
  return best;
}

export function read(v: View, seat: Seat) {
  const seats = v.left.length;
  const climb = climbOf(v.turns, seats);
  const top = toBeat(climb);
  const on = top && shapeOf(top.cards);
  const c = count(v.cards);
  const seen = count(v.turns.flatMap((t) => t.cards));
  let fewest = Infinity;
  for (let i = 0; i < seats; i++) if (i !== seat) fewest = Math.min(fewest, v.left[i]);
  const me: Mind = {
    c,
    n: v.cards.length,
    unseen: c.map((k, r) => 4 - k - seen[r]),
    fewest,
    after: v.left[(seat + 1) % seats],
    owner: top ? v.left[top.seat] : 0,
  };
  return { me, on, options: shapesIn(c, on) };
}

/** The cards to play, or null to pass. */
export function choose(
  v: View,
  seat: Seat,
  strength: Strength,
  random: Random,
): PlayingCard[] | null {
  const { me, on, options } = read(v, seat);
  const give = (s: Shape | null) => s && cardsFor(v.cards, s);
  if (!options.length) return null;
  const out = options.find((s) => s.size === me.n);
  if (out) return give(out);
  if (strength === 'easy') {
    if (random.next() < 0.2) {
      const i = random.int(0, options.length - (on ? 0 : 1));
      return give(options[i] ?? null);
    }
    return give(lowest(options, on, me.n));
  }
  const noise = strength === 'medium' ? 2.2 : 0;
  const jitter = () => (noise ? noise * random.next() : 0);
  let best: Shape | null = null;
  let low = on ? wait(me) + jitter() : Infinity;
  for (const s of options) {
    const r = rate(me, s, on) + jitter();
    if (r < low) {
      low = r;
      best = s;
    }
  }
  return give(best);
}
