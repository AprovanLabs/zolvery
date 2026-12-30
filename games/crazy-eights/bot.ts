import {
  bestOf,
  type PlayingCard,
  type Random,
  type Seat,
  type Strength,
  SUITS,
  type Suit,
  suitOf,
} from 'zolvery';
import { isEight, type PlayArgs, playable, topOf, type View, worth } from './table';

const count = (cards: readonly PlayingCard[], suit: Suit) =>
  cards.filter((c) => c[1] === suit && !isEight(c)).length;

/** Suits `seat` has recently failed to follow. */
function lacks(v: View, seat: Seat): Suit[] {
  const out: Suit[] = [];
  for (let i = v.turns.length - 1; i >= 0 && i >= v.turns.length - 12; i--) {
    const t = v.turns[i];
    if (t.seat !== seat) continue;
    if (!t.card) {
      if (!out.includes(t.suit)) out.push(t.suit);
    } else if (!isEight(t.card)) {
      const k = out.indexOf(suitOf(t.card));
      if (k >= 0) out.splice(k, 1);
    }
  }
  return out;
}

/** How many cards in `rest` could follow `top` one after another. */
function chain(rest: readonly PlayingCard[], top: PlayingCard, depth: number): number {
  if (!depth) return 0;
  let best = 0;
  for (const c of rest) {
    if (isEight(c) || (c[0] !== top[0] && c[1] !== top[1])) continue;
    best = Math.max(
      best,
      1 +
        chain(
          rest.filter((x) => x !== c),
          c,
          depth - 1,
        ),
    );
    if (best === depth) break;
  }
  return best;
}

/** The move for `seat`, or null to draw. */
export function choose(v: View, seat: Seat, strength: Strength, random: Random): PlayArgs | null {
  const top = topOf(v);
  const options = playable(v.cards, top, v.suit);
  if (!options.length) return null;
  if (v.cards.length === 1) return { card: options[0] };
  const plain = options.filter((c) => !isEight(c));

  if (strength === 'easy') {
    const card = random.pick(plain.length && random.next() < 0.8 ? plain : options);
    if (!isEight(card)) return { card };
    const rest = v.cards.filter((c) => c !== card);
    return { card, suit: random.next() < 0.5 ? suitOf(random.pick(rest)) : random.pick(SUITS) };
  }

  const hard = strength === 'hard';
  const n = v.left.length;
  const foe = (seat + 1) % n;
  const danger = v.left.some((k, i) => i !== seat && k <= 2);
  const missing = hard ? lacks(v, foe) : [];
  // A suit the next player switched to is likely one they hold.
  const wanted = hard
    ? v.turns
        .slice(-8)
        .filter((t) => t.seat === foe && t.card && isEight(t.card))
        .map((t) => t.suit)
    : [];

  const suitScore = (rest: readonly PlayingCard[], suit: Suit) => {
    let s = count(rest, suit) * 10;
    if (missing.includes(suit)) s += v.left[foe] <= 2 ? 14 : 6;
    if (wanted.includes(suit)) s -= 6;
    return s;
  };

  if (plain.length) {
    const card = bestOf(
      plain,
      (c) => {
        const rest = v.cards.filter((x) => x !== c);
        let s = suitScore(rest, suitOf(c)) + worth(c) * (danger ? 1.2 : 0.4);
        if (hard) s += chain(rest, c, 3) * 12;
        else s += random.int(0, 20);
        return s;
      },
      random,
    )!;
    return { card };
  }
  const card = options[0];
  const rest = v.cards.filter((c) => c !== card);
  return { card, suit: bestOf(SUITS, (s) => suitScore(rest, s), random)! };
}
