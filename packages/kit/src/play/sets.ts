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

// Sets of one rank with wild cards, as in canasta.

/** Splits cards into groups of one rank, low ranks first. Each group keeps its order. */
export function groupByRank(cards: readonly PlayingCard[]): PlayingCard[][] {
  const groups: PlayingCard[][] = [];
  for (const c of cards) {
    const r = rankValue(c);
    if (groups[r]) groups[r].push(c);
    else groups[r] = [c];
  }
  return groups.filter(Boolean);
}

export interface WildSetRules {
  /** Whether a card stands in for any rank. */
  wild?: (card: PlayingCard) => boolean;
  /** The most wild cards in one set. Defaults to 2. */
  wilds?: number;
  /** The fewest cards in a set. Defaults to 3. */
  size?: number;
  /** The fewest cards of the set's own rank. Defaults to 2. */
  naturals?: number;
}

const never = () => false;

/** Whether `cards` make one set of a single rank, wild cards allowed. */
export function isSet(cards: readonly PlayingCard[], rules: WildSetRules = {}): boolean {
  const { wild = never, wilds = 2, size = 3, naturals = 2 } = rules;
  let rank = '';
  let w = 0;
  for (const c of cards) {
    if (wild(c)) w++;
    else if (!rank) rank = c[0];
    else if (c[0] !== rank) return false;
  }
  return cards.length >= size && w <= wilds && cards.length - w >= Math.max(1, naturals);
}

export interface SetPlan {
  /** The sets already laid, grown, in their order, then new ones. Wild cards come last. */
  sets: PlayingCard[][];
  /** Cards left in hand. */
  rest: PlayingCard[];
  /** What all the sets score together. */
  points: number;
}

/**
 * Lays cards from a hand into sets of one rank and spends wild cards where
 * they add the most. Cards join `laid` sets of their rank. `score` values one
 * set and defaults to its length. With equal scores, fewer wild cards are spent.
 */
export function findSets(
  hand: readonly PlayingCard[],
  o: WildSetRules & {
    laid?: readonly (readonly PlayingCard[])[];
    score?: (set: readonly PlayingCard[]) => number;
  } = {},
): SetPlan {
  const { wild = never, wilds = 2, size = 3, naturals = 2, laid = [] } = o;
  const score = o.score ?? ((set: readonly PlayingCard[]) => set.length);
  const spare = hand.filter((c) => wild(c));
  const groups = groupByRank(hand.filter((c) => !wild(c)));
  const rankIn = (set: readonly PlayingCard[]) => set.find((c) => !wild(c))?.[0];

  const slots = laid.map((set) => {
    const r = rankIn(set);
    const more = groups.find((g) => g[0][0] === r) ?? [];
    return {
      own: [...set.filter((c) => !wild(c)), ...more],
      held: set.filter((c) => wild(c)),
      down: true,
    };
  });
  for (const g of groups)
    if (g.length >= Math.max(1, naturals) && !laid.some((s) => rankIn(s) === g[0][0]))
      slots.push({ own: g, held: [], down: false });

  // best[k] is the most points with k wild cards spent so far.
  const most = spare.length;
  let best = [0, ...Array<number>(most).fill(-Infinity)];
  const trail: number[][] = [];
  for (const s of slots) {
    const room = Math.max(0, Math.min(most, wilds - s.held.length));
    const worth: number[] = [];
    for (let k = 0; k <= room; k++) {
      const set = [...s.own, ...s.held, ...spare.slice(0, k)];
      worth.push(s.down || set.length >= size ? score(set) : k ? -Infinity : 0);
    }
    const next = Array<number>(most + 1).fill(-Infinity);
    const took = Array<number>(most + 1).fill(0);
    for (let used = 0; used <= most; used++) {
      if (best[used] === -Infinity) continue;
      for (let k = 0; k <= room && used + k <= most; k++) {
        const p = best[used] + worth[k];
        if (p > next[used + k] + 1e-9) {
          next[used + k] = p;
          took[used + k] = k;
        }
      }
    }
    best = next;
    trail.push(took);
  }
  let spent = 0;
  for (let k = 1; k <= most; k++) if (best[k] > best[spent] + 1e-9) spent = k;
  const points = best[spent];
  const sets: PlayingCard[][] = [];
  const placed = new Set<PlayingCard>(spare.slice(0, spent));
  let left = spent;
  for (let i = slots.length - 1; i >= 0; i--) {
    const k = trail[i][left];
    const s = slots[i];
    const set = [...s.own, ...s.held, ...spare.slice(left - k, left)];
    left -= k;
    if (!s.down && set.length < size) continue;
    for (const c of s.own) placed.add(c);
    sets.unshift(set);
  }
  return { sets, rest: hand.filter((c) => !placed.has(c)), points };
}
