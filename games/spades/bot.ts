// Bots read only their own seat's view.
import {
  bestOf,
  deck,
  type PlayingCard,
  type Random,
  rankValue,
  type Seat,
  type Strength,
  type Suit,
  suitOf,
  trickWinner,
} from 'zolvery';
import { contract, legal, partnerOf, RULES, teamOf, type View } from './rules';

const PACK = deck();
const worth = (c: PlayingCard) => rankValue(c) + (c[1] === 'S' ? 20 : 0);
const of = (cards: readonly PlayingCard[], s: string) => cards.filter((c) => c[1] === s);
const low = (cards: readonly PlayingCard[]) => bestOf(cards, (c) => -worth(c))!;
const high = (cards: readonly PlayingCard[]) => bestOf(cards, worth)!;

/** Roughly how many tricks a hand takes. */
export function estimate(cards: readonly PlayingCard[]): number {
  const spades = of(cards, 'S').map(rankValue);
  const n = spades.length;
  let sum = 0;
  if (spades.includes(14)) sum += 1;
  if (spades.includes(13)) sum += n >= 2 ? 0.9 : 0.4;
  if (spades.includes(12)) sum += n >= 3 ? 0.7 : 0.2;
  if (n > 3) sum += (n - 3) * 0.9;
  let ruffs = 0;
  for (const s of ['C', 'D', 'H']) {
    const r = of(cards, s).map(rankValue);
    if (r.includes(14)) sum += r.length > 6 ? 0.7 : 0.95;
    if (r.includes(13)) sum += r.length >= 2 && r.length <= 5 ? 0.6 : 0.2;
    if (r.includes(12) && r.length >= 3 && r.length <= 4) sum += 0.2;
    if (r.length === 0) ruffs += 1.5;
    else if (r.length === 1) ruffs += 0.8;
    else if (r.length === 2) ruffs += 0.3;
  }
  const spare = Math.max(0, Math.min(n, 3) - spades.filter((v) => v >= 12).length);
  return sum + Math.min(ruffs, spare * 0.7);
}

function nilSafe(cards: readonly PlayingCard[]) {
  const spades = of(cards, 'S').map(rankValue);
  if (spades.length > 3 || spades.some((v) => v > 9)) return false;
  let risk = 0;
  for (const s of ['C', 'D', 'H']) {
    const r = of(cards, s)
      .map(rankValue)
      .sort((a, b) => a - b);
    if (!r.length) continue;
    if (r[0] > 8) risk += 2;
    r.forEach((v, i) => {
      if (v > 6 + i * 3) risk += v >= 13 ? 2 : 1;
    });
  }
  return risk <= 1;
}

export function chooseBid(v: View, me: Seat, strength: Strength, random: Random): number {
  const mate = v.bids[partnerOf(me)];
  const e = estimate(v.cards);
  if (
    strength !== 'easy' &&
    mate !== 0 &&
    (mate === null || mate >= 2) &&
    e < 1.6 &&
    nilSafe(v.cards)
  )
    return 0;
  const wobble = strength === 'easy' ? random.int(-1, 1) : 0;
  let n = Math.round(e + (strength === 'hard' ? 0.1 : 0)) + wobble;
  if (mate === 0) n -= 1;
  const others = v.bids.reduce<number>((a, b) => a + (b ?? 0), 0);
  n = Math.min(n, 13 - (mate ?? 0), Math.max(1, 14 - others));
  return Math.max(1, Math.min(13, n));
}

export function chooseCard(v: View, me: Seat, strength: Strength, random: Random): PlayingCard {
  const options = legal(v.cards, v.trick, v.broken);
  if (options.length === 1) return options[0];
  if (strength === 'easy' && random.next() < 0.4) return random.pick(options);

  const bids = v.bids as number[];
  const mate = partnerOf(me);
  const team = teamOf(me);
  const seen = new Set(v.history.map((p) => p.card));
  const voids: Record<string, boolean>[] = [{}, {}, {}, {}];
  if (strength !== 'easy')
    v.history.forEach((p, i) => {
      const led = v.history[i - (i % 4)].card[1];
      if (p.card[1] !== led) voids[p.seat][led] = true;
    });
  const unseen = PACK.filter((c) => !seen.has(c) && !v.cards.includes(c));
  const above = (c: PlayingCard) =>
    strength === 'easy'
      ? rankValue(c) < 13
        ? 3
        : rankValue(c) === 13
          ? 1
          : 0
      : unseen.filter((o) => o[1] === c[1] && rankValue(o) > rankValue(c)).length;
  const spadesOut = unseen.some((c) => c[1] === 'S');
  const foes = [(me + 1) % 4, (me + 3) % 4];
  const nilLive = (i: Seat) => bids[i] === 0 && v.tricks[i] === 0;
  const ruffed = (s: Suit, who: Seat[]) => spadesOut && who.some((i) => voids[i][s]);

  const ours = contract(bids, v.tricks, team);
  const theirs = contract(bids, v.tricks, 1 - team);
  const left = 13 - Math.floor(v.history.length / 4);
  const need = ours.bid - ours.took;
  const theirNeed = theirs.bid - theirs.took;
  const covering = nilLive(mate);
  const hunting = foes.some(nilLive);
  const ducking = bids[me] === 0;
  // With the contract made and no hope of setting them, shed tricks to avoid bags.
  const shedding =
    strength !== 'easy' &&
    !covering &&
    !hunting &&
    need <= 0 &&
    (theirNeed <= 0 || theirNeed < left - 2 || v.target === 0);

  const best = trickWinner(v.trick, RULES);
  const wins = (c: PlayingCard) =>
    !best || trickWinner([...v.trick, { seat: me, card: c }], RULES)!.card === c;
  const winners = options.filter(wins);
  const losers = options.filter((c) => !wins(c));
  const discard = () =>
    high(losers.filter((c) => c[1] !== 'S').length ? losers.filter((c) => c[1] !== 'S') : losers);

  if (ducking || (shedding && v.trick.length)) {
    if (!v.trick.length) return bestOf(options, (c) => above(c) * 10 - worth(c))!;
    if (losers.length) return discard();
    if (v.trick.length === 3) return high(winners);
    return low(winners);
  }

  const danger = (c: PlayingCard) => (ruffed(suitOf(c), foes) ? 1 : 0);

  if (!v.trick.length) {
    if (hunting) return low(options);
    const spades = of(options, 'S');
    const sure = options.filter((c) => c[1] !== 'S' && above(c) === 0 && !danger(c));
    if (sure.length) return low(sure);
    if (spades.length && spadesOut) {
      const topSpade = high(spades);
      if (above(topSpade) === 0 && (spades.length >= 3 || covering)) return topSpade;
    }
    if (covering) {
      const fed = options.filter((c) => voids[mate][c[1]] && c[1] !== 'S');
      if (fed.length) return low(fed);
    }
    // Lead low from a long suit, keeping guards under a king.
    return bestOf(options, (c) => {
      const len = of(v.cards, c[1]).length;
      const guard = of(v.cards, c[1]).some((o) => above(o) === 1) && len <= 3 ? 4 : 0;
      const feed = voids[mate][c[1]] && spadesOut ? 6 : 0;
      return -worth(c) - guard + feed - danger(c) * 5 + len * 0.5;
    })!;
  }

  const last = v.trick.length === 3;
  const behind: Seat[] = [];
  for (let k = v.trick.length + 1; k < 4; k++) behind.push((me + k - v.trick.length) % 4);
  const led = suitOf(v.trick[0].card);
  const foesBehind = behind.filter((i) => i !== mate);

  if (!winners.length) {
    if (covering && behind.includes(mate)) return low(losers);
    return bestOf(losers, (c) => -worth(c) - of(v.cards, c[1]).length * 0.3)!;
  }
  const cheap = low(winners);
  const dear = high(winners);

  if (nilLive(best!.seat) && best!.seat !== mate) {
    if (losers.length) return discard();
    return low(winners);
  }
  if (foesBehind.some(nilLive) && !covering) {
    // Leave room for a nil bidder to be forced over.
    if (losers.length && strength !== 'easy') return high(losers);
  }
  if (best!.seat === mate && !covering) {
    const safe = last || (above(best!.card) === 0 && (led === 'S' || !ruffed(led, foesBehind)));
    if (safe || above(dear) > 0) return losers.length ? low(losers) : cheap;
    return dear;
  }
  if (last) return cheap;
  if (covering) return dear;
  if (cheap[1] === 'S' && led !== 'S') {
    if (!foesBehind.length || !ruffed(led, foesBehind)) return cheap;
    return above(dear) === 0 ? dear : cheap;
  }
  if (above(dear) === 0) {
    // Spend the cheapest of equally sure cards.
    return low(winners.filter((c) => above(c) === 0));
  }
  if (!losers.length) return v.trick.length === 1 ? cheap : dear;
  if (v.trick.length === 1) return low(losers);
  if (behind.includes(mate)) return above(dear) <= 1 ? dear : low(losers);
  return dear;
}
