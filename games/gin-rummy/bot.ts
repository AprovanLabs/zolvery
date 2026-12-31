import { bestOf, type PlayingCard, type Random, type Seat, type Strength } from 'zolvery';
import { arrange, cardOf, deadwood, idOf, rank, suit, worth } from './melds';
import { KNOCK, kept, type View } from './rules';

export type Choice =
  ['pass'] | ['draw', 'stock' | 'pile'] | ['discard', PlayingCard] | ['knock', PlayingCard];

interface Mind {
  /** Cards nobody has shown. */
  live: Uint8Array;
  /** Cards the opponent is known to hold. */
  held: number[];
  /** Cards the opponent threw away or passed on. */
  shunned: number[];
  turns: number;
  strength: Strength;
}

function read(v: View, seat: Seat, strength: Strength): Mind {
  const live = new Uint8Array(52).fill(1);
  for (const c of v.cards) live[idOf(c)] = 0;
  for (const c of v.pile) live[idOf(c)] = 0;
  let held: number[] = [];
  const shunned: number[] = [];
  let turns = 0;
  const first = v.turns.find((t) => !t.passed);
  const upcard = first ? first.took : v.pile[0];
  for (const t of v.turns) {
    if (t.card) turns++;
    if (t.took) live[idOf(t.took)] = 0;
    if (t.card) live[idOf(t.card)] = 0;
    if (t.seat === seat) continue;
    if (t.passed && upcard) shunned.push(idOf(upcard));
    if (t.took) held.push(idOf(t.took));
    if (t.card) {
      const i = idOf(t.card);
      shunned.push(i);
      held = held.filter((x) => x !== i);
    }
  }
  return { live, held, shunned, turns, strength };
}

const near = (a: number, b: number, gap = 2) =>
  rank(a) === rank(b) || (suit(a) === suit(b) && Math.abs(rank(a) - rank(b)) <= gap);

/** How many live cards could complete a meld with `i` and its partners. */
function promise(i: number, dead: number[], live: Uint8Array) {
  let p = 0;
  const r = rank(i);
  const s = suit(i);
  let same = 0;
  for (const j of dead) if (j !== i && rank(j) === r) same++;
  if (same) {
    let outs = 0;
    for (let t = 0; t < 4; t++) outs += live[t * 13 + r];
    p += outs * 1.6;
  }
  const base = s * 13;
  const has = (x: number) => x >= 0 && x < 13 && dead.includes(base + x);
  const open = (x: number) => (x >= 0 && x < 13 ? live[base + x] : 0);
  if (has(r - 1)) p += (open(r - 2) + open(r + 1)) * 1.8;
  if (has(r + 1)) p += (open(r - 1) + open(r + 2)) * 1.8;
  if (has(r - 2) && !has(r - 1)) p += open(r - 1) * 1.8;
  if (has(r + 2) && !has(r + 1)) p += open(r + 1) * 1.8;
  return p;
}

/** How likely the opponent wants `i`. */
function danger(i: number, m: Mind) {
  let d = 0;
  for (const h of m.held) if (near(h, i)) d += 6;
  for (const x of m.shunned) if (near(x, i, 1)) d -= 1.5;
  const r = rank(i);
  let outs = 0;
  for (let t = 0; t < 4; t++) outs += m.live[t * 13 + r];
  for (const g of [-2, -1, 1, 2]) if (r + g >= 0 && r + g < 13) outs += m.live[i + g];
  return d + outs * 0.5;
}

interface Option {
  card: number;
  dead: number;
  cost: number;
}

function options(hand: number[], barred: number, m: Mind, random: Random): Option[] {
  const whole = arrange(hand);
  const out: Option[] = [];
  for (const card of hand) {
    if (card === barred) continue;
    const rest = hand.filter((x) => x !== card);
    const loose = whole.dead.includes(card);
    const dead = loose ? whole.points - worth(card) : deadwood(rest);
    if (dead > whole.points + 2 && !loose && whole.dead.length > 1) continue;
    let cost = dead;
    if (m.strength === 'easy') cost += random.next() * 14;
    else {
      const left = loose ? whole.dead.filter((x) => x !== card) : arrange(rest).dead;
      const hope = m.turns > 20 ? 0.5 : 1;
      for (const x of left) cost -= promise(x, left, m.live) * hope;
      cost += random.next() * (m.strength === 'hard' ? 0.5 : 6);
    }
    out.push({ card, dead, cost });
  }
  return out;
}

function knocks(dead: number, v: View, m: Mind) {
  if (dead > KNOCK) return false;
  if (dead === 0 || v.stock <= 4) return true;
  if (m.strength === 'easy') return dead <= 6;
  if (m.strength === 'medium') return dead <= 8;
  // Knocking early usually pays.
  return dead <= Math.max(7, 10 - (m.turns - 12) * 0.5);
}

export function choose(v: View, seat: Seat, strength: Strength, random: Random): Choice {
  const hand = v.cards.map(idOf);
  const m = read(v, seat, strength);

  if (v.phase !== 'discard') {
    const skip: Choice = v.phase === 'offer' ? ['pass'] : ['draw', 'stock'];
    if (v.forced || !v.pile.length) return skip;
    const top = idOf(v.pile[v.pile.length - 1]);
    const now = deadwood(hand);
    const after = arrange([...hand, top]);
    const melded = !after.dead.includes(top);
    let best = 999;
    for (const x of after.dead) best = Math.min(best, after.points - worth(x));
    if (!after.dead.length) best = 0;
    if (melded && (best < now || best === 0)) return ['draw', 'pile'];
    if (best <= KNOCK && now > KNOCK && strength !== 'easy') return ['draw', 'pile'];
    if (strength === 'hard' && v.phase === 'draw' && m.turns > 10 && now - best >= 7)
      return ['draw', 'pile'];
    return skip;
  }

  const k = kept(v);
  const list = options(hand, k ? idOf(k) : -1, m, random);
  const least = bestOf(list, (o) => -o.dead * 100 - o.cost, random)!;
  if (knocks(least.dead, v, m)) return ['knock', cardOf(least.card)];
  if (strength === 'hard' && list.length > 1) {
    list.sort((a, b) => a.cost - b.cost);
    const short = list.filter((o) => o.cost < list[0].cost + 8).slice(0, 4);
    if (short.length > 1) {
      const pool: number[] = [];
      for (let i = 0; i < 52; i++) if (m.live[i]) pool.push(i);
      for (const o of short) {
        const rest = hand.filter((x) => x !== o.card);
        let gain = 0;
        for (const i of pool) {
          if (!rest.some((x) => near(x, i)) && worth(i) > 4) continue;
          const after = arrange([...rest, i]);
          let left = after.points;
          for (const x of after.dead) left = Math.min(left, after.points - worth(x));
          if (!after.dead.length) left = 0;
          gain += Math.max(0, o.dead - left) + (left <= KNOCK && o.dead > KNOCK ? 6 : 0);
        }
        o.cost =
          o.dead - (4 * gain) / Math.max(1, pool.length) + danger(o.card, m) + random.next() * 0.3;
      }
      return ['discard', cardOf(bestOf(short, (o) => -o.cost, random)!.card)];
    }
  }
  return ['discard', cardOf(bestOf(list, (o) => -o.cost, random)!.card)];
}
