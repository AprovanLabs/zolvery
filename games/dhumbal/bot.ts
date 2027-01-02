import {
  aceLow,
  bestOf,
  type DrawFrom,
  deck,
  type PlayingCard,
  type Random,
  type Seat,
  type Strength,
} from 'zolvery';
import { HAND, PENALTY, type Throw, throws, total, turns, type View, worth } from './rules';

const DECK = deck();

/** Points a hand is likely to shed soon because its cards go together. */
function promise(hand: readonly PlayingCard[]): number {
  let p = 0;
  for (let i = 0; i < hand.length; i++)
    for (let j = i + 1; j < hand.length; j++) {
      const a = hand[i];
      const b = hand[j];
      const gap = Math.abs(aceLow(a) - aceLow(b));
      const w = Math.min(worth(a), worth(b));
      if (gap === 0) p += w * 0.7;
      else if (a[1] === b[1] && gap <= 2) p += w * (gap === 1 ? 0.3 : 0.15);
    }
  return p;
}

/** What a hand costs to hold. Lower is better. */
const cost = (hand: readonly PlayingCard[], care: number) =>
  total(hand) + hand.length * 1.2 * care - promise(hand) * care;

/** A guess at what one opponent holds. */
interface Guess {
  known: PlayingCard[];
  unknown: number;
  /** The most each unknown card is likely worth. */
  cap: number;
}

function guess(v: View, seat: Seat): Guess {
  const known = turns.known(v, seat).slice(0, v.counts[seat]);
  let cap = 10;
  let made = 0;
  for (const p of v.plays) {
    if (p.seat !== seat) continue;
    made++;
    if (p.discarded.length === 1) {
      const w = worth(p.discarded[0]);
      // Players throw their heaviest loose card, though pairs stay hidden.
      cap = Math.min(cap + 1, Math.max(2, w + 1));
    }
  }
  if (!made) cap = 10;
  return { known, unknown: v.counts[seat] - known.length, cap: Math.min(10, cap) };
}

/** The chance that every opponent holds more than `mine`, and the points expected from showing. */
function odds(v: View, seat: Seat, mine: number, pool: PlayingCard[], random: Random) {
  const foes = v.counts.flatMap((_, i) => (i === seat ? [] : [guess(v, i)]));
  const values = pool.map(worth);
  const tries = 120;
  let won = 0;
  let gain = 0;
  for (let t = 0; t < tries; t++) {
    let low = Infinity;
    let sum = 0;
    let above = 0;
    for (const f of foes) {
      let held = total(f.known);
      for (let k = 0; k < f.unknown; k++) {
        let x = values[Math.floor(random.next() * values.length)] ?? 5;
        // A second draw stands in for the cards an opponent has worked to drop.
        const y = values[Math.floor(random.next() * values.length)] ?? 5;
        if (f.cap < 10 || f.unknown + f.known.length < HAND) x = Math.min(x, y);
        held += Math.min(x, f.cap);
      }
      low = Math.min(low, held);
      sum += held;
      if (held > mine) above += held;
    }
    if (low > mine) {
      won++;
      gain += sum / foes.length;
    } else gain += above / foes.length - PENALTY;
  }
  return { chance: won / tries, gain: gain / tries };
}

export function decide(v: View, seat: Seat, strength: Strength, random: Random): Throw | 'show' {
  const hand = v.cards;
  const mine = total(hand);
  const n = v.counts.length;
  const made = Math.floor(v.plays.length / n);
  const offers = turns.offers(v);
  const pool = turns.unseen(v, DECK);
  const average = pool.length ? total(pool) / pool.length : 6;

  if (mine <= v.limit) {
    if (mine === 0 || made >= 12 || (mine === 1 && made < 3 && strength !== 'easy')) return 'show';
    if (strength === 'easy') {
      if (random.next() < 0.6) return 'show';
    } else if (strength === 'medium') {
      const danger = v.counts.some((k, i) => i !== seat && k <= 2);
      if (mine <= 2 || (!danger && mine <= v.limit - Math.min(3, made / 2))) return 'show';
    } else {
      const { chance, gain } = odds(v, seat, mine, pool, random);
      // Waiting costs about what the others would take off us by showing first.
      const wait = -mine * 0.8 - 2 - made * 0.4;
      if (chance > 0.85 || gain > wait) return 'show';
    }
  }

  const care = strength === 'easy' ? 0 : strength === 'medium' ? 0.6 : 1;
  const noise = strength === 'easy' ? 6 : strength === 'medium' ? 1.5 : 0.2;
  const foe = (seat + 1) % n;
  const foeHolds = strength === 'hard' ? turns.known(v, foe) : [];

  const options: { move: Throw; score: number }[] = [];
  for (const cards of throws(hand)) {
    const rest = hand.filter((c) => !cards.includes(c));
    const base = cost(rest, care);
    // What the next player could make of this throw.
    let gift = 0;
    if (strength === 'hard') {
      const low = Math.min(...cards.map(worth));
      gift = Math.max(0, 5 - low) * 0.5;
      if (cards.some((c) => foeHolds.some((f) => f[0] === c[0]))) gift += 2;
    }
    const consider = (from: DrawFrom, score: number) =>
      options.push({ move: { cards, from }, score: -score + random.next() * noise });
    consider('stock', base + average + 1.2 * care - 0.8 * care + gift);
    for (const c of offers) {
      if (cards.includes(c)) continue;
      consider(c, cost([...rest, c], care) + gift + (strength === 'hard' ? 0.3 : 0));
    }
  }
  return bestOf(options, (o) => o.score, random)!.move;
}
