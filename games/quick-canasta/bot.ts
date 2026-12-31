import {
  bestOf,
  groupByRank,
  type PlayingCard,
  type Random,
  type Seat,
  type Strength,
} from 'zolvery';
import {
  type After,
  allowed,
  BONUS,
  CANASTA,
  hasCanasta,
  isCanasta,
  isWild,
  type Lay,
  laysFor,
  type Meld,
  plainLay,
  plan,
  tryTake,
  type View,
  WILDS,
  wayOut,
  wildsIn,
} from './rules';

export type Choice = ['draw'] | ['take'] | ['lay', Lay[]] | ['discard', PlayingCard];

interface Mind {
  /** Cards of each rank this seat hasn't seen. */
  unseen: Record<string, number>;
  /** Cards of each rank the opponent is known to hold. */
  known: Record<string, number>;
  /** How many times the opponent threw each rank away. */
  thrown: Record<string, number>;
  theirs: number;
  stock: number;
}

const bump = (o: Record<string, number>, r: string, by = 1) => {
  o[r] = (o[r] ?? 0) + by;
};

function read(v: View, seat: Seat): Mind {
  const unseen: Record<string, number> = {};
  for (const r of '23456789TJQKA') unseen[r] = 4;
  for (const c of [...v.cards, ...v.pile, ...v.melds.flat(2)]) unseen[c[0]]--;
  let known: PlayingCard[] = [];
  const thrown: Record<string, number> = {};
  for (const p of v.plays) {
    if (p.seat === seat) continue;
    if (p.kind === 'take') known = [...known, ...p.cards];
    const gone = p.kind === 'take' ? p.laid : p.kind === 'lay' ? p.cards : [];
    if (gone.length) known = known.filter((c) => !gone.includes(c));
    if (p.kind === 'discard') {
      known = known.filter((c) => c !== p.card);
      bump(thrown, p.card[0]);
    }
  }
  const held: Record<string, number> = {};
  for (const c of known) bump(held, c[0]);
  return { unseen, known: held, thrown, theirs: v.counts[1 - seat], stock: v.stock };
}

/** The chance the opponent holds a pair of `r`. */
function pairChance(r: string, m: Mind) {
  const u = m.unseen[r];
  const k = m.known[r] ?? 0;
  if (u < 2) return 0;
  if (k >= 2) return 1;
  const pool = m.stock + m.theirs;
  const q = Math.min(1, m.theirs / Math.max(1, pool));
  // Chance that at least `need` of `n` unseen cards sit in their hand.
  const n = u - k;
  const need = 2 - k;
  let none = (1 - q) ** n;
  if (need === 2) none += n * q * (1 - q) ** (n - 1);
  const p = Math.max(0, 1 - none);
  return m.thrown[r] ? p * 0.4 : p;
}

/** What holding a wild card is worth now. */
function wildWorth(m: Mind, melds: Meld[]) {
  if (m.stock === 0) return 0;
  const late = Math.min(1, m.stock / 14);
  const threat = m.theirs <= 3 ? 0.3 : m.theirs <= 5 ? 0.7 : 1;
  return (hasCanasta(melds) ? 5 : 10) * late * threat;
}

function arrange(hand: PlayingCard[], melds: Meld[], m: Mind, strength: Strength): After {
  const out = wayOut(hand, melds);
  if (out) return out;
  if (strength === 'easy') {
    const a = plan(hand, melds);
    return allowed(a) ? a : plainLay(hand, melds);
  }
  const keep = strength === 'medium' ? (m.stock > 6 ? 3 : 0) : wildWorth(m, melds);
  const a = plan(hand, melds, (set) => {
    const w = wildsIn(set);
    // A card laid down gains one point and saves another.
    let v = set.length * 2 - w * keep;
    // The first canasta opens the way out.
    if (isCanasta(set)) v += BONUS + (strength === 'hard' && !hasCanasta(melds) ? 15 : 0);
    else if (strength === 'hard') {
      const r = set[0][0];
      const room = WILDS - w;
      const need = CANASTA - set.length;
      const live = m.unseen[r];
      const hope = Math.min(1, m.stock / 12);
      // A set that can still grow into a canasta is worth more.
      if (live + room >= need || live >= 4 - (set.length - w)) v += (need === 1 ? 2.5 : 1) * hope;
    }
    return v;
  });
  return allowed(a) ? a : plainLay(hand, melds);
}

function toss(hand: PlayingCard[], pile: number, m: Mind, strength: Strength, random: Random) {
  const groups = groupByRank(hand);
  const pick = bestOf(
    groups,
    (g) => {
      const r = g[0][0];
      if (isWild(g[0])) return -100;
      const u = m.unseen[r];
      let cost = g.length > 1 ? 3 + u * 0.8 : u * 0.3;
      if (strength === 'easy') cost += random.next() * 4;
      else if (strength === 'medium') cost += (u >= 2 ? 1 + pile * 0.3 : 0) + random.next() * 1.5;
      else {
        if (g.length > 1) cost = 1.5 + u * Math.min(1, m.stock / 10) * 2.2;
        cost += pairChance(r, m) * (8 + pile * 2.2);
        cost += random.next() * 0.1;
      }
      return -cost;
    },
    random,
  )!;
  return pick[0];
}

export function choose(v: View, seat: Seat, strength: Strength, random: Random): Choice {
  const m = read(v, seat);
  const mine = v.melds[seat];
  if (v.phase === 'draw') {
    const t = tryTake(v.cards, mine, v.pile);
    if (typeof t === 'string') return ['draw'];
    if (strength === 'easy') return random.next() < 0.6 ? ['take'] : ['draw'];
    return ['take'];
  }
  const a = arrange(v.cards, mine, m, strength);
  const lays = laysFor(mine, a.melds);
  if (lays.length) return ['lay', lays];
  if (v.cards.length === 1) return ['discard', v.cards[0]];
  return ['discard', toss(v.cards, v.pile.length, m, strength, random)];
}
