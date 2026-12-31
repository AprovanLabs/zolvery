// Bots read only their own seat's view.
import {
  bestOf,
  type PlayingCard,
  type Random,
  type Seat,
  type Strength,
  SUITS,
  type Suit,
  suitOf,
  trickWinner,
  without,
} from 'zolvery';
import { legal, mustName, PACK, partnerOf, RULES, sittingOut, teamOf, type View } from './rules';

const VALUE: Record<number, number> = {
  16: 1,
  15: 0.9,
  14: 0.8,
  13: 0.65,
  12: 0.55,
  10: 0.5,
  9: 0.45,
};

/** Roughly how many tricks a hand takes with `trump`. */
export function estimate(cards: readonly PlayingCard[], trump: Suit): number {
  const r = RULES[trump];
  let sum = 0;
  const held: Record<string, number> = { C: 0, D: 0, H: 0, S: 0 };
  for (const c of cards) {
    const s = r.suit(c);
    const p = r.power(c);
    held[s]++;
    if (s === trump) sum += VALUE[p];
    else if (p === 14) sum += 0.6;
    else if (p === 13) sum += 0.2;
  }
  const n = held[trump];
  if (n >= 3) sum += 0.3 * (n - 2);
  if (n >= 2) for (const s of SUITS) if (!held[s]) sum += 0.15;
  return sum;
}

export function chooseDiscard(cards: readonly PlayingCard[], trump: Suit): PlayingCard {
  const r = RULES[trump];
  return bestOf(cards, (c) => {
    const s = r.suit(c);
    const len = cards.filter((o) => r.suit(o) === s).length;
    return (s === trump ? -100 : 0) - r.power(c) - len * 2.5;
  })!;
}

/** A suit and whether to go alone, or null to pass. */
export function chooseTrump(
  v: View,
  me: Seat,
  strength: Strength,
  random: Random,
): [Suit, boolean] | null {
  const up = suitOf(v.up);
  const noise = strength === 'easy' ? random.next() * 0.8 - 0.4 : 0;
  const decide = (suit: Suit, own: number, help: number, need: number): [Suit, boolean] | null => {
    const foe = v.scores[1 - teamOf(me)];
    if (strength !== 'easy' && own >= 4.1 && v.scores[teamOf(me)] < v.target - 2)
      return [suit, true];
    // Defend against a loner when the other side is close.
    const bar = strength === 'hard' && foe >= v.target - 4 && foe >= 6 ? need - 0.3 : need;
    return own + help + noise >= bar ? [suit, false] : null;
  };
  if (v.phase === 'order') {
    if (me === v.dealer) {
      const six = [...v.cards, v.up];
      return decide(up, estimate(without(six, chooseDiscard(six, up)), up), 0, 2.3);
    }
    const gift = VALUE[RULES[up].power(v.up)] * 0.6;
    return decide(up, estimate(v.cards, up), me === partnerOf(v.dealer) ? gift : -gift, 2.3);
  }
  const suits = SUITS.filter((s) => s !== up);
  const suit = bestOf(suits, (s) => estimate(v.cards, s))!;
  const e = estimate(v.cards, suit);
  if (mustName(v)) return decide(suit, e, 0, -9);
  return decide(suit, e, 0, 2.2);
}

export function chooseCard(v: View, me: Seat, strength: Strength, random: Random): PlayingCard {
  const trump = v.trump!;
  const r = RULES[trump];
  const options = legal(v.cards, v.trick, trump);
  if (options.length === 1) return options[0];
  if (strength === 'easy' && random.next() < 0.4) return random.pick(options);

  const worth = (c: PlayingCard) => r.power(c) + (r.suit(c) === trump ? 20 : 0);
  const low = (cs: PlayingCard[]) => bestOf(cs, (c) => -worth(c))!;
  const high = (cs: PlayingCard[]) => bestOf(cs, worth)!;
  const out = sittingOut(v);
  const size = out === null ? 4 : 3;
  const seen = new Set(v.history.map((p) => p.card));
  const gone = (c: PlayingCard) => seen.has(c) || v.cards.includes(c) || (c === v.up && !v.picked);
  const isTop = (c: PlayingCard) =>
    strength === 'easy'
      ? r.power(c) >= 14
      : !PACK.some((o) => r.suit(o) === r.suit(c) && r.power(o) > r.power(c) && !gone(o));
  const voids: Record<string, boolean>[] = [{}, {}, {}, {}];
  v.history.forEach((p, i) => {
    const led = r.suit(v.history[i - (i % size)].card);
    if (r.suit(p.card) !== led) voids[p.seat][led] = true;
  });
  const mate = partnerOf(me);
  const making = teamOf(v.maker!) === teamOf(me);

  if (!v.trick.length) {
    const trumps = options.filter((c) => r.suit(c) === trump);
    const off = options.filter((c) => r.suit(c) !== trump);
    if (!off.length) return making ? high(trumps) : low(trumps);
    const trumpLeft = PACK.some((c) => r.suit(c) === trump && !gone(c));
    if (making && trumps.length && trumpLeft) {
      const t = high(trumps);
      if (isTop(t) && (trumps.length >= 2 || v.maker !== me)) return t;
      if (v.maker === me && trumps.length >= 3) return t;
      if (v.maker === mate && !v.history.length && strength !== 'easy') return t;
    }
    const sure = off.filter(
      (c) => isTop(c) && !voids[(me + 1) % 4][r.suit(c)] && !voids[(me + 3) % 4][r.suit(c)],
    );
    if (sure.length) return high(sure);
    if (out === null && strength === 'hard') {
      const feed = off.filter((c) => voids[mate][r.suit(c)]);
      if (feed.length) return low(feed);
    }
    return low(off);
  }

  const best = trickWinner(v.trick, r)!;
  const winners = options.filter(
    (c) => trickWinner([...v.trick, { seat: me, card: c }], r)!.card === c,
  );
  const losers = options.filter((c) => !winners.includes(c));
  const toss = () =>
    bestOf(losers, (c) => -worth(c) - v.cards.filter((o) => r.suit(o) === r.suit(c)).length)!;
  if (!winners.length) return toss();
  const last = v.trick.length === size - 1;
  if (best.seat === mate && losers.length) {
    if (last || isTop(best.card) || r.suit(best.card) === trump) return toss();
    if (!isTop(high(winners))) return toss();
  }
  if (last) return low(winners);
  const cheap = low(winners);
  const dear = high(winners);
  if (r.suit(cheap) === trump && r.suit(v.trick[0].card) !== trump) return cheap;
  if (isTop(dear)) return dear;
  if (v.trick.length === 1 && losers.length && r.power(dear) < 13) return toss();
  return dear;
}
