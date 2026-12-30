// Counting, ordering, and grouping cards for rummy, cribbage, and solitaire.
import { type PlayingCard, rankValue, SUITS, type Suit, suitOf } from './cards';

const ORDER: readonly Suit[] = ['S', 'H', 'C', 'D'];

/** 1 for an ace up to 13 for a king. */
export const aceLow = (card: PlayingCard) => {
  const v = rankValue(card);
  return v === 14 ? 1 : v;
};

/** 1 for an ace, 10 for a face card, otherwise the rank. */
export const pipValue = (card: PlayingCard) => Math.min(10, aceLow(card));

/** A copy ordered by rank across suits, high cards first unless `low`. */
export function sortByRank(
  hand: readonly PlayingCard[],
  o: { low?: boolean; power?: (card: PlayingCard) => number; suits?: readonly Suit[] } = {},
): PlayingCard[] {
  const power = o.power ?? rankValue;
  const order = o.suits ?? ORDER;
  const key = (c: PlayingCard) => (o.low ? power(c) : -power(c)) * 10 + order.indexOf(suitOf(c));
  return hand.slice().sort((a, b) => key(a) - key(b));
}

/** Every way to choose `size` items, in their original order. */
export function combinations<T>(items: readonly T[], size: number): T[][] {
  const out: T[][] = [];
  const now: T[] = [];
  const walk = (from: number) => {
    if (now.length === size) {
      out.push(now.slice());
      return;
    }
    for (let i = from; i <= items.length - (size - now.length); i++) {
      now.push(items[i]);
      walk(i + 1);
      now.pop();
    }
  };
  if (size >= 0) walk(0);
  return out;
}

/** Whether `cards` are three or more of one rank, or a run of three or more in one suit. */
export function isMeld(cards: readonly PlayingCard[]): boolean {
  if (cards.length < 3 || new Set(cards).size < cards.length) return false;
  const ranks = cards.map(aceLow).sort((a, b) => a - b);
  if (ranks[0] === ranks[ranks.length - 1]) return true;
  return (
    cards.every((c) => c[1] === cards[0][1]) &&
    ranks.every((r, i) => i === 0 || r === ranks[i - 1] + 1)
  );
}

export interface Melds {
  melds: PlayingCard[][];
  /** Cards in no meld. */
  deadwood: PlayingCard[];
  /** What the deadwood is worth. */
  points: number;
}

/**
 * The arrangement of a hand into sets and runs that leaves the least deadwood.
 * Aces are low. `value` defaults to `pipValue`. Meant for hands of up to about 14 cards.
 */
export function findMelds(
  hand: readonly PlayingCard[],
  value: (card: PlayingCard) => number = pipValue,
): Melds {
  const cards = hand
    .slice()
    .sort((a, b) => aceLow(a) - aceLow(b) || SUITS.indexOf(suitOf(a)) - SUITS.indexOf(suitOf(b)));
  const n = cards.length;
  const rank = cards.map(aceLow);
  const worth = cards.map(value);
  const at = (r: number, s: string) => {
    for (let i = 0; i < n; i++) if (rank[i] === r && cards[i][1] === s) return i;
    return -1;
  };

  // Every meld that starts at card i.
  const starts: number[][][] = cards.map((_, i) => {
    const out: number[][] = [];
    const same: number[] = [];
    for (let j = i + 1; j < n && rank[j] === rank[i]; j++) same.push(j);
    for (const size of [2, 3]) for (const rest of combinations(same, size)) out.push([i, ...rest]);
    const run = [i];
    for (let j = at(rank[i] + 1, cards[i][1]); j >= 0; j = at(rank[j] + 1, cards[i][1])) {
      run.push(j);
      if (run.length >= 3) out.push(run.slice());
    }
    return out;
  });

  const used: boolean[] = cards.map(() => false);
  const memo = new Map<number, { points: number; pick: number[] | null }>();
  const mask = () => {
    let m = 0;
    for (let i = 0; i < n; i++) if (used[i]) m += 2 ** i;
    return m;
  };
  const solve = (i: number): number => {
    while (i < n && used[i]) i++;
    if (i === n) return 0;
    const key = mask();
    const hit = memo.get(key);
    if (hit) return hit.points;
    used[i] = true;
    let best: { points: number; pick: number[] | null } = {
      points: worth[i] + solve(i + 1),
      pick: null,
    };
    for (const m of starts[i]) {
      if (best.points === 0) break;
      if (m.some((j) => j !== i && used[j])) continue;
      for (const j of m) used[j] = true;
      const p = solve(i + 1);
      if (p < best.points) best = { points: p, pick: m };
      for (const j of m) used[j] = false;
    }
    used[i] = false;
    memo.set(key, best);
    return best.points;
  };

  const points = solve(0);
  const melds: PlayingCard[][] = [];
  const deadwood: PlayingCard[] = [];
  for (let i = 0; i < n; i++) {
    if (used[i]) continue;
    const pick = memo.get(mask())!.pick;
    if (pick) {
      for (const j of pick) used[j] = true;
      melds.push(pick.map((j) => cards[j]));
    } else {
      used[i] = true;
      deadwood.push(cards[i]);
    }
  }
  return { melds, deadwood, points };
}
