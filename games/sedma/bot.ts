import {
  type PlayingCard,
  type Random,
  rankValue,
  type Seat,
  type Strength,
  sample,
} from 'zolvery';
import { deciding, legal, type View } from './rules';

// Only ranks matter: 0 is a seven, 3 a ten, 7 an ace.
const num = (c: PlayingCard) => rankValue(c) - 7;
const val = (c: number) => (c === 3 || c === 7 ? 1 : 0);
const STOP = -1;

/** Cards played out per decision. */
const BUDGET = { medium: 500, hard: 5000 };

let noise = 1;
const roll = () => {
  noise = (noise * 16807) % 2147483647;
  return noise / 2147483647;
};

interface Sim {
  n: number;
  hands: number[][];
  stock: number[];
  leader: number;
  led: number;
  count: number;
  holder: number;
  pot: number;
  diff: number;
}

const hits = (c: number, led: number) => c === led || c === 0;

function countOf(h: number[], c: number) {
  let k = 0;
  for (const x of h) if (x === c) k++;
  return k;
}

/** A sensible rank to play, or STOP. */
function quick(s: Sim, jitter: number): number {
  const who = (s.leader + s.count) % s.n;
  const h = s.hands[who];
  const end = !s.stock.length && h.length <= 1;
  const stake = s.pot + (end ? 1 : 0) + (s.stock.length ? 0 : 0.3);
  const ours = s.holder % 2 === who % 2;
  let pick = STOP;
  let top = -1e9;
  if (s.count && s.count % s.n === 0) {
    top = 0;
    for (const c of h) {
      if (!hits(c, s.led)) continue;
      let w = ours ? -2 : stake * 2.2 - 0.6 - (c === 0 && s.led !== 0 ? 1 : 0) - val(c) * 0.5;
      if (end) w = ours ? -2 : 5;
      w += roll() * jitter;
      if (w > top) {
        top = w;
        pick = c;
      }
    }
    return pick;
  }
  if (h.length === 1) return h[0];
  const closes = (s.count + 1) % s.n === 0;
  for (const c of h) {
    let w: number;
    if (!s.count) {
      const k = countOf(h, c);
      w = c === 0 ? -2 : (k - 1) * 1.2 - val(c) * (k > 1 ? 0.2 : 1.5);
      if (!s.stock.length && h.length === 2) w = c === 0 ? -3 : -val(c);
    } else if (hits(c, s.led)) {
      const cost = c === 0 && s.led !== 0 ? 1.6 : 0.3;
      if (ours) w = val(c) && closes ? 1.5 : -cost - 0.5;
      else w = stake * 2 + 0.5 - cost + (closes ? 0.5 : 0) + val(c) * 0.4;
      if (end && !ours) w = 9;
    } else if (val(c)) w = ours ? (closes ? 2.5 : 0.8) : -3;
    else w = -0.3 * countOf(h, c);
    w += roll() * jitter;
    if (w > top) {
      top = w;
      pick = c;
    }
  }
  return pick;
}

function apply(s: Sim, c: number, side: number) {
  if (c !== STOP) {
    const who = (s.leader + s.count) % s.n;
    const h = s.hands[who];
    const i = h.indexOf(c);
    h[i] = h[h.length - 1];
    h.pop();
    if (!s.count) {
      s.led = c;
      s.holder = who;
    } else if (hits(c, s.led)) s.holder = who;
    s.pot += val(c);
    s.count++;
    if (s.count % s.n) return;
    const lead = s.hands[s.leader];
    for (const x of lead) if (hits(x, s.led)) return;
  }
  const w = s.holder;
  const sign = w % 2 === side ? 1 : -1;
  s.diff += sign * (s.pot + 0.02);
  if (!s.stock.length && !s.hands[w].length) s.diff += sign;
  while (s.stock.length && s.hands[w].length < 4)
    for (let k = 0; k < s.n && s.stock.length; k++) s.hands[(w + k) % s.n].push(s.stock.pop()!);
  s.leader = w;
  s.count = 0;
  s.pot = 0;
}

/** The card to play, or null to end the trick. */
export function choose(v: View, me: Seat, strength: Strength, random: Random): PlayingCard | null {
  const options = legal(v.cards, v);
  const card = new Map<number, PlayingCard>();
  for (const c of options) if (!card.has(num(c))) card.set(num(c), c);
  const moves = [...card.keys()];
  if (deciding(v)) moves.unshift(STOP);
  const out = (m: number) => (m === STOP ? null : card.get(m)!);
  if (moves.length === 1) return out(moves[0]);

  const base: Sim = {
    n: v.seats,
    hands: v.left.map(() => []),
    stock: Array(v.stock).fill(0),
    leader: v.leader,
    led: v.trick.length ? num(v.trick[0].card) : 0,
    count: v.trick.length,
    holder: v.leader,
    pot: 0,
    diff: 0,
  };
  base.hands[me] = v.cards.map(num);
  for (const p of v.trick) {
    const c = num(p.card);
    if (hits(c, base.led)) base.holder = p.seat;
    base.pot += val(c);
  }
  noise = random.int(1, 2147483646);
  const guess = quick(base, 0);
  if (strength === 'easy') return out(random.next() < 0.45 ? random.pick(moves) : guess);
  if (strength === 'medium' && random.next() < 0.3) return out(guess);

  const unseen = Array(8).fill(4);
  for (const c of base.hands[me]) unseen[c]--;
  for (const t of v.done) for (const p of t.plays) unseen[num(p.card)]--;
  for (const p of v.trick) unseen[num(p.card)]--;
  const pool: number[] = [];
  unseen.forEach((k, c) => {
    for (let i = 0; i < k; i++) pool.push(c);
  });
  const most = strength === 'hard' ? 80 : 8;
  const rounds = Math.max(
    2,
    Math.min(most, Math.floor(BUDGET[strength] / (moves.length * (pool.length + 4)))),
  );
  const found = sample<{ rest: number[]; seed: number }, number>({
    moves,
    random,
    nodes: rounds * moves.length,
    world: (r) => ({ rest: r.shuffle(pool), seed: r.int(1, 2147483646) }),
    playout: (w, first) => {
      const rest = w.rest.slice();
      const s: Sim = {
        ...base,
        hands: v.left.map((k, i) => (i === me ? base.hands[me].slice() : rest.splice(0, k))),
        stock: rest,
      };
      noise = w.seed;
      apply(s, first, me % 2);
      while (s.count || s.hands[s.leader].length) apply(s, quick(s, 1.5), me % 2);
      return s.diff + (first === guess ? 0.05 : 0);
    },
  });
  return out(found.move ?? guess);
}
