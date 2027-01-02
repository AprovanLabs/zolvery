// Bots read only their own seat's view.
import {
  beats,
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
import { bidOf, laid, legal, rulesFor, suitsFor, TRICKS, type View } from './rules';

const ranks = (cards: readonly PlayingCard[], s: string) =>
  cards.filter((c) => c[1] === s).map(rankValue);

/** Roughly how many tricks a hand takes when `trump` is trump. */
export function estimate(cards: readonly PlayingCard[], trump: Suit, seats: number): number {
  const own = ranks(cards, trump);
  const n = own.length;
  const avg = TRICKS / seats;
  let sum = 0;
  if (own.includes(14)) sum += 1;
  if (own.includes(13)) sum += n >= 2 ? 0.85 : 0.4;
  if (own.includes(12)) sum += n >= 3 ? 0.65 : 0.2;
  if (n > 3) sum += (n - 3) * (seats === 3 ? 0.7 : 0.9);
  let ruffs = 0;
  for (const s of suitsFor(seats)) {
    if (s === trump) continue;
    const r = ranks(cards, s);
    const long = r.length > (seats === 3 ? 7 : 6);
    if (r.includes(14)) sum += long ? 0.7 : 0.95;
    if (r.includes(13)) sum += r.length >= 2 && !long ? 0.6 : 0.2;
    if (r.includes(12) && r.length >= 3 && r.length <= 5) sum += 0.25;
    if (r.length === 0) ruffs += 1.5;
    else if (r.length === 1) ruffs += 0.8;
    else if (r.length === 2) ruffs += 0.3;
  }
  const spare = Math.max(0, Math.min(n, 3) - own.filter((v) => v >= 12).length);
  sum += Math.min(ruffs, spare * 0.7);
  // Three players share the same tricks, so each hand takes more of them.
  return seats === 3 ? sum * 1.25 + avg * 0.12 : sum * 1.1;
}

/** The best suit to make trump and the tricks it promises. */
export function bestSuit(cards: readonly PlayingCard[], seats: number) {
  const suit = bestOf(suitsFor(seats), (s) => estimate(cards, s, seats))!;
  return { suit, tricks: estimate(cards, suit, seats) };
}

export function chooseBid(v: View, strength: Strength, random: Random): PlayingCard {
  const avg = TRICKS / v.seats;
  const { suit, tricks } = bestSuit(v.cards, v.seats);
  // Most bids lose, so count on the usual trump unless this hand is likely to win.
  const suits = suitsFor(v.seats);
  const usual = suits.reduce((a, s) => a + estimate(v.cards, s, v.seats), 0) / suits.length;
  const edge = Math.max(0, Math.min(1, (tricks - avg - 1) / 3));
  const likely = usual + (tricks - usual) * edge;
  // A strong hand bids a little low to chase, a weak one a little high to dodge.
  const lean =
    strength === 'easy'
      ? random.int(-1, 1) - 0.4
      : Math.max(-1.2, Math.min(0.6, (avg - likely) * 0.6 - 0.45));
  const want = Math.max(0, Math.min(10, likely + lean));
  return bestOf(
    v.cards,
    (c) => {
      const n = bidOf(c);
      // The suit matters only for a bid likely to win.
      const fits = c[1] === suit ? 0.6 : (estimate(v.cards, suitOf(c), v.seats) - tricks) / 4;
      return -Math.abs(n - want) + fits * 0.8 * edge;
    },
    random,
  )!;
}

export function chooseShift(v: View, me: Seat): number {
  return estimate(v.cards, v.trump!, v.seats) >= v.bids[me] ? 1 : -1;
}

export function chooseCard(v: View, me: Seat, strength: Strength, random: Random): PlayingCard {
  const trick = laid(v);
  const options = legal(v.cards, trick, v.trump, v.broken);
  if (options.length === 1) return options[0];
  if (random.next() < { easy: 0.5, medium: 0.12, hard: 0 }[strength]) return random.pick(options);

  const trump = v.trump!;
  const rules = rulesFor(trump);
  const worth = (c: PlayingCard) => rankValue(c) + (c[1] === trump ? 20 : 0);
  const low = (l: PlayingCard[]) => bestOf(l, (c) => -worth(c))!;
  const high = (l: PlayingCard[]) => bestOf(l, worth)!;
  const chase = v.mode === 'chase';

  const seen = new Set<PlayingCard>(v.history.map((p) => p.card));
  for (const p of v.trick) if (p.card) seen.add(p.card);
  const voids: Record<string, boolean>[] = v.tricks.map(() => ({}));
  const others = v.tricks.map((_, i) => i).filter((i) => i !== me);
  // Each bid card stays with its owner until played.
  const known: PlayingCard[] = [];
  if (strength !== 'easy') {
    v.history.forEach((p, i) => {
      const led = v.history[i - (i % v.seats)].card[1];
      if (p.card[1] !== led) voids[p.seat][led] = true;
    });
    if (trick.length)
      for (const p of trick)
        if (p.card[1] !== trick[0].card[1]) voids[p.seat][trick[0].card[1]] = true;
    if (strength === 'hard')
      for (const i of others) if (!seen.has(v.shown[i])) known.push(v.shown[i]);
  }
  const unseen = deck({ suits: suitsFor(v.seats) }).filter(
    (c) => !seen.has(c) && !v.cards.includes(c),
  );
  const above = (c: PlayingCard) =>
    strength === 'easy'
      ? 14 - rankValue(c)
      : unseen.filter((o) => o[1] === c[1] && rankValue(o) > rankValue(c)).length;
  const below = (c: PlayingCard) =>
    strength === 'easy'
      ? rankValue(c) - 2
      : unseen.filter((o) => o[1] === c[1] && rankValue(o) < rankValue(c)).length;
  const trumpsOut = unseen.filter((c) => c[1] === trump).length;
  const count = (s: string) => v.cards.filter((c) => c[1] === s).length;
  const cut = (c: PlayingCard) =>
    c[1] !== trump && trumpsOut > 0 && others.some((i) => voids[i][c[1]]);

  if (!trick.length) {
    if (chase) {
      const masters = options.filter((c) => !above(c) && !cut(c));
      const sure = known.filter((c) => c[1] === trump).length;
      // Draw trumps while holding the top one and a few more.
      const top = masters.find((c) => c[1] === trump);
      if (top && trumpsOut > 0 && (count(trump) >= 3 || sure)) return top;
      const side = masters.filter((c) => c[1] !== trump);
      if (side.length) return high(side);
      if (masters.length) return masters[0];
      const plain = options.filter((c) => c[1] !== trump);
      const from = plain.length ? plain : options;
      // Lead low from the longest suit.
      return bestOf(from, (c) => count(c[1]) * 4 - rankValue(c) - (cut(c) ? 12 : 0))!;
    }
    // Dodge: lead the card least likely to win.
    return bestOf(
      options,
      (c) =>
        above(c) * 2 -
        below(c) * 3 -
        count(c[1]) * 0.5 +
        (cut(c) ? 6 : 0) -
        (c[1] === trump ? 10 : 0) -
        (known.some((k) => k[1] === c[1] && rankValue(k) > rankValue(c)) ? 2 : 0),
    )!;
  }

  const led = suitOf(trick[0].card);
  const hidden = v.trick.filter((p) => !p.card).length;
  const best = trickWinner(trick, rules)!.card;
  const last = trick.length === v.seats - 1;
  const winners = options.filter((c) => beats(c, best, led, rules));
  const losers = options.filter((c) => !winners.includes(c));
  const following = options[0][1] === led;

  if (chase) {
    if (!winners.length) return low(options);
    if (hidden) {
      // Guess at a face-down trump: it is likely one of the middling ones left.
      const odds = (c: PlayingCard) => {
        const share = trumpsOut ? 1 - above(c) / trumpsOut : 1;
        return share ** hidden * (strength === 'easy' ? 1 : 0.9);
      };
      const pick = high(winners);
      if (odds(pick) < (last ? 0.4 : 0.55) && losers.length) return low(losers);
      return pick;
    }
    if (last) return low(winners);
    const safe = winners.filter((c) => !above(c) && !cut(c));
    if (safe.length) return low(safe);
    if (!following) {
      // A middling trump holds up better against a face-down reply.
      const mid = winners.filter((c) => rankValue(c) >= 8);
      return low(mid.length ? mid : winners);
    }
    const pick = high(winners);
    if (cut(pick) && losers.length) return low(losers);
    return pick;
  }

  // Dodging.
  if (hidden) {
    const risky = (c: PlayingCard) => (trumpsOut ? 1 - above(c) / trumpsOut : 1);
    if (!winners.length) return high(losers);
    const pick = low(winners);
    if (losers.length) return high(losers);
    return risky(pick) > 0.5 ? pick : high(winners);
  }
  if (losers.length) {
    if (following) return high(losers);
    // Throw away the most dangerous card.
    return bestOf(losers, (c) => worth(c) + below(c) - above(c))!;
  }
  if (last) return high(winners);
  // Forced over the top: go low and hope to be beaten, unless nearly sure to win anyway.
  const pick = low(winners);
  return above(pick) >= 2 && v.seats - trick.length > 2 ? pick : high(winners);
}
