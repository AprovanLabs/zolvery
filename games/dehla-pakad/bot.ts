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
  SUITS,
  suitOf,
  trickWinner,
} from 'zolvery';
import { isTen, legal, rulesFor, SEATS, teamOf, type View } from './rules';
import { searchCard } from './search';

const PACK = deck();

export function chooseCard(v: View, me: Seat, strength: Strength, random: Random): PlayingCard {
  const guess = instinct(v, me, strength, random);
  if (strength === 'easy' || !v.dealt) return guess;
  const options = legal(v.cards, v.trick);
  return options.length > 1
    ? searchCard(v, me, options, guess, random, strength === 'hard' ? 600 : 200)
    : guess;
}

function instinct(v: View, me: Seat, strength: Strength, random: Random): PlayingCard {
  const options = legal(v.cards, v.trick);
  if (options.length === 1) return options[0];
  if (strength === 'easy' && random.next() < 0.4) return random.pick(options);

  const trump = v.trump;
  const rules = rulesFor(trump);
  const us = teamOf(me);
  const worth = (c: PlayingCard) => rankValue(c) + (c[1] === trump ? 20 : 0);
  const count = (s: string) => v.cards.filter((c) => c[1] === s).length;
  const seen = new Set(v.history.map((p) => p.card));
  const unseen = PACK.filter((c) => !seen.has(c) && !v.cards.includes(c));
  const above = (c: PlayingCard) =>
    strength === 'easy'
      ? 14 - rankValue(c)
      : unseen.filter((o) => o[1] === c[1] && rankValue(o) > rankValue(c)).length;
  const voids: Record<string, boolean>[] = [{}, {}, {}, {}];
  // Only cards played since the second deal tell who is out of a suit.
  if (strength !== 'easy' && v.dealt)
    v.history.forEach((p, i) => {
      if (i < v.dealt * 4) return;
      const led = v.history[i - (i % 4)].card[1];
      if (p.card[1] !== led) voids[p.seat][led] = true;
    });
  const trumpsOut = trump ? unseen.filter((c) => c[1] === trump).length : 0;
  const foes = SEATS.filter((i) => teamOf(i) !== us);
  const cut = (c: PlayingCard) =>
    c[1] !== trump && trumpsOut > 0 && foes.some((i) => voids[i][c[1]]);
  const master = (c: PlayingCard) => !above(c) && !cut(c);
  // The cheapest card to give away, keeping tens back.
  const cheap = (l: PlayingCard[]) =>
    bestOf(
      l,
      (c) => -worth(c) - (isTen(c) ? 40 : 0) + (c[1] !== trump && count(c[1]) === 1 ? 3 : 0),
    )!;
  const low = (l: PlayingCard[]) => bestOf(l, (c) => -worth(c))!;
  const high = (l: PlayingCard[]) => bestOf(l, worth)!;
  const done = Math.floor(v.history.length / 4);

  if (!v.trick.length) {
    const masters = options.filter(master);
    const stake = v.potTens.length;
    if (v.streak === me) {
      // One more win takes the pot.
      if (masters.length) {
        const ten = masters.find(isTen);
        return ten ?? high(masters);
      }
      if (stake && strength === 'hard')
        return bestOf(options, (c) => worth(c) - above(c) * 6 - (isTen(c) ? 30 : 0))!;
      return cheap(options);
    }
    // Keep a sure winner for the trick after this one.
    if (masters.length >= 2 || (masters.length === 1 && done >= 10)) {
      const side = masters.filter((c) => c[1] !== trump);
      return high(side.length ? side : masters);
    }
    const rest = options.filter((c) => !masters.includes(c));
    const from = rest.length ? rest : options;
    if (!trump) {
      // Lead from a long suit and keep short ones for setting trump.
      return bestOf(from, (c) => count(c[1]) * 5 - rankValue(c) - (isTen(c) ? 40 : 0))!;
    }
    return cheap(from);
  }

  const led = suitOf(v.trick[0].card);
  const following = options[0][1] === led;

  if (!trump && !following) {
    // This card sets trump: choose the strongest suit.
    const suit = bestOf(
      SUITS.filter((s) => count(s)),
      (s) =>
        count(s) * 10 +
        v.cards.filter((c) => c[1] === s).reduce((a, c) => a + Math.max(0, rankValue(c) - 9), 0),
    )!;
    const own = options.filter((c) => c[1] === suit);
    const plain = own.filter((c) => !isTen(c));
    const from = plain.length ? plain : own;
    return v.streak === me && v.trick.length < 3 ? high(from) : low(from);
  }

  const best = trickWinner(v.trick, rules)!;
  const winners = options.filter((c) => beats(c, best.card, led, rules));
  const after: Seat[] = [];
  for (let k = 1; k < 4 - v.trick.length; k++) after.push((me + k) % 4);
  const foesAfter = after.filter((i) => teamOf(i) !== us);
  const inTrick = v.trick.filter((p) => isTen(p.card)).length;
  const stake = v.potTens.length + inTrick;
  const tens = options.filter(isTen);
  const plain = options.filter((c) => !isTen(c));
  const ours = teamOf(best.seat) === us;
  const holds =
    !foesAfter.length ||
    (master(best.card) && (best.card[1] === trump || !trump || done < 8 || strength === 'easy'));

  // A sure winner for the trick that follows.
  const spare = (c: PlayingCard) => v.cards.some((o) => o !== c && master(o));

  if (ours && holds) {
    const mateTakes = v.streak === best.seat;
    if (mateTakes || !foesAfter.length) {
      // Feed a ten to a partner who is about to take the pot.
      if (tens.length && (mateTakes || (strength !== 'easy' && stake === 0 && !following)))
        return tens[0];
      return cheap(plain.length ? plain : options);
    }
    if (v.streak === me && winners.length && stake) return low(winners);
    return cheap(plain.length ? plain : options);
  }

  if (!winners.length) return cheap(options);

  const takes = v.streak === me;
  const stops = v.streak !== null && teamOf(v.streak) !== us;
  const safe = winners.filter((c) => !foesAfter.length || master(c));

  if (takes) {
    if (safe.length) {
      const ten = safe.find(isTen);
      return ten ?? low(safe);
    }
    if (stake || strength === 'hard') {
      const pick = high(winners);
      if (!isTen(pick) || stake) return pick;
    }
    return cheap(plain.length ? plain : options);
  }

  if (stops && (stake || v.pot >= 3 || spare(low(winners)))) {
    if (safe.length) {
      const calm = safe.filter((c) => !isTen(c));
      return low(calm.length ? calm : safe);
    }
    if (stake) {
      const calm = winners.filter((c) => !isTen(c));
      return high(calm.length ? calm : winners);
    }
  }

  // Win now when another sure winner can finish the job.
  const setup = safe.filter((c) => !isTen(c) && spare(c));
  if (setup.length) return low(setup);
  if (stake >= 2 || (stake && strength === 'hard' && !foesAfter.length)) {
    const calm = (safe.length ? safe : winners).filter((c) => !isTen(c));
    if (calm.length) return safe.length ? low(calm) : high(calm);
  }
  if (strength === 'easy' && safe.length) return low(safe);
  return cheap(plain.length ? plain : options);
}
