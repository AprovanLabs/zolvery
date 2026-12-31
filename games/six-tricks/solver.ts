// An exact solver for four open hands. A card is a number from 0 to 23: six
// ranks in each of four suits, lowest first. A hand is a 24-bit mask. Hands 0
// and 2 play together against hands 1 and 3, and play passes 0, 1, 2, 3.

export const suitBits = (suit: number) => 63 << (suit * 6);
export const suitIndex = (card: number) => (card / 6) | 0;
export const rankIndex = (card: number) => card % 6;

const SUIT = new Array<number>(24);
const SHIFT = new Array<number>(24);
for (let c = 0; c < 24; c++) {
  SUIT[c] = (c / 6) | 0;
  SHIFT[c] = SUIT[c] * 6;
}
const LOW = new Array<number>(64);
const HIGH = new Array<number>(64);
for (let m = 1; m < 64; m++) {
  LOW[m] = 31 - Math.clz32(m & -m);
  HIGH[m] = 31 - Math.clz32(m);
}

/** Whether `card` beats `best` in a trick led in suit `led`. `trump` is -1 for none. */
export function over(card: number, best: number, led: number, trump: number): boolean {
  const a = SUIT[card];
  const b = SUIT[best];
  if (a === b) return card > best;
  return a === trump || (a === led && b !== trump);
}

/** The cards of `hand` that may follow `lead`, or all of them when `lead` is -1. */
export function legalBits(hand: number, lead: number): number {
  if (lead < 0) return hand;
  return hand & (63 << SHIFT[lead]) || hand;
}

export function cardsIn(mask: number): number[] {
  const out: number[] = [];
  for (let c = 0; c < 24; c++) if (mask & (1 << c)) out.push(c);
  return out;
}

export const maskOf = (cards: readonly number[]) => cards.reduce((m, c) => m | (1 << c), 0);

export function countBits(mask: number): number {
  let n = 0;
  for (let m = mask; m; m &= m - 1) n++;
  return n;
}

/** The hand winning a trick so far. */
export function winnerOf(leader: number, trick: readonly number[], trump: number): number {
  let best = 0;
  const led = SUIT[trick[0]];
  for (let i = 1; i < trick.length; i++) if (over(trick[i], trick[best], led, trump)) best = i;
  return (leader + best) & 3;
}

/** One card of each run of equal cards in `mask`, given every card still in play. */
export function distinct(mask: number, live: number): number {
  let out = 0;
  for (let s = 0; s < 24; s += 6) {
    let m = (mask >> s) & 63;
    if (!m) continue;
    const l = (live >> s) & 63;
    let prev = -1;
    while (m) {
      const r = LOW[m];
      m &= m - 1;
      if (prev < 0 || l & ((1 << r) - (2 << prev))) out |= 1 << (s + r);
      prev = r;
    }
  }
  return out;
}

/**
 * Cards worth trying, most natural first. `lead` is -1 when leading, `best`
 * is the card winning so far, `ally` whether the partner holds it, and `left`
 * how many play after this one. `foes` holds the cards of the other side.
 */
export function ordered(
  hand: number,
  mask: number,
  lead: number,
  best: number,
  ally: boolean,
  left: number,
  foes: number,
  trump: number,
): number[] {
  const out: number[] = [];
  const keys: number[] = [];
  for (let suit = 0; suit < 4; suit++) {
    const s = suit * 6;
    let m = (mask >> s) & 63;
    if (!m) continue;
    const others = (foes >> s) & 63;
    const top = others ? HIGH[others] : -1;
    const mine = (hand >> s) & 63;
    let length = 0;
    for (let x = mine; x; x &= x - 1) length++;
    while (m) {
      const r = LOW[m];
      m &= m - 1;
      const c = s + r;
      let k: number;
      if (lead < 0) {
        // Cash a sure winner, or lead low from length.
        k = r > top ? r : 20 + r * 2 - length + (suit === trump ? 4 : 0);
      } else {
        const wins = over(c, best, SUIT[lead], trump);
        if (ally) k = (wins ? 30 : suit === trump ? 15 : 0) + r;
        else if (wins) k = left === 0 || r > top ? r : 20 - r;
        else k = (suit === trump ? 50 : 30) + r;
      }
      k = k * 4 + suit;
      let i = out.length;
      while (i > 0 && keys[i - 1] > k) {
        out[i] = out[i - 1];
        keys[i] = keys[i - 1];
        i--;
      }
      out[i] = c;
      keys[i] = k;
    }
  }
  return out;
}

/** The highest card equal to `card` in its hand, which looks natural as a lead. */
export function topOf(card: number, hand: number, live: number): number {
  const s = SHIFT[card];
  const mine = (hand >> s) & 63;
  const l = (live >> s) & 63;
  let r = card - s;
  for (let x = r + 1; x < 6; x++) {
    if (!(l & (1 << x))) continue;
    if (!(mine & (1 << x))) break;
    r = x;
  }
  return s + r;
}

export class TooLong extends Error {}

/** Answers whether hands 0 and 2 can take a number of tricks against any defense. */
export class Solver {
  nodes = 0;
  private h = [0, 0, 0, 0];
  private memo = new Map<number, number>();
  private trump: number;
  private limit: number;

  constructor(trump: number, limit = 1e9) {
    this.trump = trump;
    this.limit = limit;
  }

  /**
   * Whether hands 0 and 2 take at least `need` more tricks, counting the one
   * under way. `hands` excludes the cards in `trick`.
   */
  makes(hands: readonly number[], leader: number, trick: readonly number[], need: number) {
    const h = this.h;
    for (let i = 0; i < 4; i++) h[i] = hands[i];
    const left = countBits(h[(leader + 3) & 3]);
    if (!trick.length) return this.lead(leader, need, left);
    if (need <= 0) return true;
    if (need > left) return false;
    const w = (winnerOf(leader, trick, this.trump) - leader) & 3;
    return this.follow(
      leader,
      trick.length,
      SUIT[trick[0]],
      trick[w],
      (leader + w) & 3,
      need,
      left,
    );
  }

  /** The most tricks hands 0 and 2 can take from here. */
  most(hands: readonly number[], leader: number, trick: readonly number[]): number {
    const left = countBits(hands[(leader + 3) & 3]);
    let lo = 0;
    let hi = left;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if (this.makes(hands, leader, trick, mid)) lo = mid;
      else hi = mid - 1;
    }
    return lo;
  }

  private lead(p: number, need: number, left: number): boolean {
    if (need <= 0) return true;
    if (need > left) return false;
    const h = this.h;
    const live = h[0] | h[1] | h[2] | h[3];
    if (left === 1) {
      const t = this.trump;
      let best = 31 - Math.clz32(h[p]);
      let w = p;
      const led = SUIT[best];
      for (let i = 1; i < 4; i++) {
        const q = (p + i) & 3;
        const c = 31 - Math.clz32(h[q]);
        if (over(c, best, led, t)) {
          best = c;
          w = q;
        }
      }
      return (w & 1) === 0;
    }
    const key = live * 4 + p;
    // The low half is the most known to be made, the high half the least known to fail.
    const seen = this.memo.get(key) ?? 0x70;
    if (need <= (seen & 15)) return true;
    if (need >= seen >> 4) return false;
    const r = this.follow(p, 0, -1, -1, p, need, left);
    const now = this.memo.get(key) ?? 0x70;
    this.memo.set(
      key,
      r ? (now & 0x70) | Math.max(need, now & 15) : (now & 15) | (Math.min(need, now >> 4) << 4),
    );
    return r;
  }

  private follow(
    leader: number,
    n: number,
    led: number,
    best: number,
    w: number,
    need: number,
    left: number,
  ): boolean {
    if (++this.nodes > this.limit) throw new TooLong('Too long');
    const h = this.h;
    const p = (leader + n) & 3;
    const hand = h[p];
    const t = this.trump;
    let mask = n ? hand & (63 << (led * 6)) || hand : hand;
    const live = h[0] | h[1] | h[2] | h[3];
    if (mask & (mask - 1)) mask = distinct(mask, live);
    const max = (p & 1) === 0;
    const ally = n > 0 && (w & 1) === (p & 1);
    const list =
      mask & (mask - 1)
        ? ordered(
            hand,
            mask,
            n ? led * 6 : -1,
            best,
            ally,
            3 - n,
            h[(p + 1) & 3] | h[(p + 3) & 3],
            t,
          )
        : null;
    const count = list ? list.length : 1;
    for (let i = 0; i < count; i++) {
      const c = list ? list[i] : 31 - Math.clz32(mask);
      h[p] = hand ^ (1 << c);
      let r: boolean;
      if (n === 0) r = this.follow(leader, 1, SUIT[c], c, p, need, left);
      else {
        const wins = over(c, best, led, t);
        const nw = wins ? p : w;
        if (n === 3) r = this.lead(nw, nw & 1 ? need : need - 1, left - 1);
        else r = this.follow(leader, n + 1, led, wins ? c : best, nw, need, left);
      }
      h[p] = hand;
      if (r === max) return r;
    }
    return !max;
  }
}

/** One card of each equal run a hand may play now, most natural first. */
export function choices(
  hands: readonly number[],
  leader: number,
  trick: readonly number[],
  trump: number,
): number[] {
  const n = trick.length;
  const p = (leader + n) & 3;
  const hand = hands[p];
  const live = hands[0] | hands[1] | hands[2] | hands[3];
  const foes = hands[(p + 1) & 3] | hands[(p + 3) & 3];
  const mask = distinct(legalBits(hand, n ? trick[0] : -1), live);
  if (!n) {
    const list = ordered(hand, mask, -1, -1, false, 3, foes, trump);
    // A sure winner is led from the top.
    return list.map((c) => ((foes & suitBits(SUIT[c])) >> c ? c : topOf(c, hand, live)));
  }
  const w = winnerOf(leader, trick, trump);
  return ordered(
    hand,
    mask,
    trick[0],
    trick[(w - leader) & 3],
    (w & 1) === (p & 1),
    3 - n,
    foes,
    trump,
  );
}

/** Plays `card` and returns the new hands, leader, trick, and whether hands 0 and 2 took a trick. */
export function after(
  hands: readonly number[],
  leader: number,
  trick: readonly number[],
  card: number,
  trump: number,
) {
  const p = (leader + trick.length) & 3;
  const next = hands.slice();
  next[p] ^= 1 << card;
  const t = trick.concat(card);
  if (t.length < 4) return { hands: next, leader, trick: t, took: 0, won: -1 };
  const won = winnerOf(leader, t, trump);
  return { hands: next, leader: won, trick: [] as number[], took: won & 1 ? 0 : 1, won };
}

/**
 * The most natural card that keeps the outcome: for hands 0 and 2 one that
 * still takes `need`, for the others one that stops them. `found` is false
 * when no card does, and the most natural card comes back.
 */
export function choose(
  solver: Solver,
  hands: readonly number[],
  leader: number,
  trick: readonly number[],
  trump: number,
  need: number,
): { card: number; found: boolean } {
  const list = choices(hands, leader, trick, trump);
  const max = ((leader + trick.length) & 1) === 0;
  for (let i = 0; i < list.length; i++) {
    const a = after(hands, leader, trick, list[i], trump);
    if (solver.makes(a.hands, a.leader, a.trick, need - a.took) === max)
      return { card: list[i], found: true };
  }
  return { card: list[0], found: false };
}
