// Bots read only their own seat's view.
import { bestOf, type PlayingCard, type Random, rankValue, type Strength } from 'zolvery';
import {
  extend,
  gain,
  grown,
  type Lay,
  type Meld,
  plan,
  sum,
  useFor,
  type View,
  value,
} from './rules';

type Choice = ['draw'] | ['stop'] | ['take', number] | ['lay', Lay[]] | ['discard', PlayingCard];

/** Whether `card` could start a meld, checked cheaply. */
function fits(card: PlayingCard, hand: readonly PlayingCard[], melds: readonly Meld[]) {
  if (melds.some((m) => extend(m, [card], 0))) return true;
  let same = 0;
  const near = new Set<number>();
  for (const c of hand) {
    if (c === card) continue;
    if (c[0] === card[0]) same++;
    else if (c[1] === card[1]) {
      near.add(rankValue(c));
      if (c[0] === 'A') near.add(1);
    }
  }
  if (same >= 2) return true;
  for (const v of card[0] === 'A' ? [1, 14] : [rankValue(card)]) {
    if (near.has(v - 1) && (near.has(v - 2) || near.has(v + 1))) return true;
    if (near.has(v + 1) && near.has(v + 2)) return true;
  }
  return false;
}

function after(hand: PlayingCard[], table: Meld[], lays: Lay[]) {
  const melds = table.slice();
  let points = 0;
  const used = new Set<PlayingCard>();
  for (const l of lays) {
    points += gain(melds, l);
    const m = grown(melds, l, 0)!;
    if (l.onto < 0) melds.push(m);
    else melds[l.onto] = m;
    for (const c of l.cards) used.add(c);
  }
  return { points, rest: hand.filter((c) => !used.has(c)) };
}

function chooseTake(v: View, strength: Strength, random: Random): number {
  const base = after(v.cards, v.melds, plan(v.cards, v.melds));
  const depth = strength === 'easy' ? 1 : strength === 'medium' ? 6 : 12;
  let best = -1;
  let top = v.stock ? 8 : -1;
  let tried = 0;
  for (let i = v.pile.length - 1; i >= Math.max(0, v.pile.length - depth) && tried < 5; i--) {
    const got = v.pile.slice(i);
    const hand = v.cards.concat(got);
    if (!fits(got[0], hand, v.melds)) continue;
    tried++;
    const first = useFor(got[0], hand, v.melds)!;
    const melds = v.melds.slice();
    const m = grown(melds, first, 0)!;
    if (first.onto < 0) melds.push(m);
    else melds[first.onto] = m;
    const left = hand.filter((c) => !first.cards.includes(c));
    const more = after(left, melds, plan(left, melds));
    const points = gain(v.melds, first) + more.points - base.points;
    const risk = strength === 'hard' ? 0.35 : 0.5;
    const g = more.rest.length <= 1 ? 1000 : points - risk * (sum(more.rest) - sum(base.rest));
    if (g > top) {
      top = g;
      best = i;
    }
  }
  if (strength === 'easy' && v.stock && random.next() < 0.3) return -1;
  return best;
}

function keep(c: PlayingCard, hand: readonly PlayingCard[], v: View, strength: Strength) {
  let k = -value(c) * 0.4;
  const r = rankValue(c);
  for (const o of hand) {
    if (o === c) continue;
    if (o[0] === c[0]) k += 6;
    else if (o[1] === c[1]) {
      const d = Math.min(
        Math.abs(rankValue(o) - r),
        Math.abs(((rankValue(o) - 1) % 13) - ((r - 1) % 13)),
      );
      if (d === 1) k += 6;
      else if (d === 2) k += 3;
    }
  }
  if (strength === 'hard') {
    // Don't feed a pile that already holds partners for this card.
    for (const o of v.pile.slice(-8)) {
      if (o[0] === c[0]) k += 2;
      else if (o[1] === c[1] && Math.abs(rankValue(o) - r) === 1) k += 2;
    }
  }
  return k;
}

export function choose(v: View, strength: Strength, random: Random): Choice {
  if (v.phase === 'draw') {
    const i = chooseTake(v, strength, random);
    if (i >= 0) return ['take', i];
    return v.stock ? ['draw'] : ['stop'];
  }
  const lays = plan(v.cards, v.melds);
  if (lays.length && !(strength === 'easy' && random.next() < 0.25)) return ['lay', lays];
  if (strength === 'easy' && random.next() < 0.4) return ['discard', random.pick(v.cards)];
  return ['discard', bestOf(v.cards, (c) => -keep(c, v.cards, v, strength), random)!];
}
