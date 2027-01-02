import type { Seat } from 'zolvery';
import { type Card, GUESS, NONE, RING, UNSEEN, type View } from './rules';

/**
 * What one player can work out about who holds each card. `can[c]` has a bit
 * for every seat that may hold card `c`, and bit `n` when it may be hidden.
 */
export interface Notes {
  n: number;
  me: Seat | null;
  can: number[];
  /** Pairs that can't both be hidden. */
  never: [Card, Card][];
  hand: number;
}

export const bit = (s: number) => 1 << s;
export const single = (m: number) => m !== 0 && (m & (m - 1)) === 0;
export function count(m: number) {
  let k = 0;
  for (; m; m &= m - 1) k++;
  return k;
}
export function lowest(m: number) {
  let i = 0;
  while (!(m & 1)) {
    m >>= 1;
    i++;
  }
  return i;
}

/** The known holder of a card, `n` when it is surely hidden, or -1. */
export const holder = (k: Notes, c: Card) => (single(k.can[c]) ? lowest(k.can[c]) : -1);
export const maybe = (k: Notes, c: Card) => (k.can[c] & bit(k.n)) !== 0;

/** Works out what follows from what `me` saw. `deep` also counts the cards in each hand. */
export function notesOf(v: View, me: Seat | null, deep = false): Notes {
  const n = v.at.length;
  const all = (1 << (n + 1)) - 1;
  const open = me === null ? all : all & ~bit(me);
  const k: Notes = {
    n,
    me,
    can: v.known.map((o) => (o >= 0 ? bit(o) : open)),
    never: [],
    hand: v.hand,
  };
  const { can } = k;
  for (const { to, stall: a, who: b, shown } of v.log) {
    if (to === GUESS) {
      if (shown) {
        can[a] = bit(n);
        can[b] = bit(n);
      } else k.never.push([a, b]);
    } else if (shown === NONE) {
      can[a] &= ~bit(to);
      if (b !== UNSEEN) can[b] &= ~bit(to);
    } else if (shown !== UNSEEN) can[shown] = bit(to);
  }
  settle(k, deep);
  return k;
}

function excluded(k: Notes, a: Card, b: Card) {
  for (const e of k.never) if (e[0] === a && e[1] === b) return true;
  return false;
}

/** Every pair that may still be hidden. */
export function pairs(k: Notes): [Card, Card][] {
  const out: [Card, Card][] = [];
  const h = bit(k.n);
  for (let a = 0; a < RING; a++) {
    if (!(k.can[a] & h)) continue;
    for (let b = RING; b < k.can.length; b++)
      if (k.can[b] & h && !excluded(k, a, b)) out.push([a, b]);
  }
  return out;
}

function settle(k: Notes, deep: boolean) {
  const { can, n } = k;
  const h = bit(n);
  const total = can.length;
  let changed = true;
  const set = (c: Card, m: number) => {
    if (m && m !== can[c]) {
      can[c] = m;
      changed = true;
    }
  };
  while (changed) {
    changed = false;
    for (let g = 0; g < 2; g++) {
      const lo = g ? RING : 0;
      const hi = g ? total : RING;
      let left = 0;
      let only = -1;
      for (let c = lo; c < hi; c++)
        if (can[c] & h) {
          left++;
          only = c;
          if (can[c] === h) break;
        }
      if (only < 0) continue;
      if (can[only] === h) {
        for (let c = lo; c < hi; c++) if (c !== only) set(c, can[c] & ~h);
      } else if (left === 1) set(only, h);
    }
    if (changed) continue;
    if (!k.never.length && !deep) break;
    // A card with no partner left can't be hidden.
    let sa = 0;
    let sb = 0;
    for (let a = 0; a < RING; a++) {
      if (!(can[a] & h)) continue;
      for (let b = RING; b < total; b++)
        if (can[b] & h && !excluded(k, a, b)) {
          sa |= 1 << a;
          sb |= 1 << b;
        }
    }
    for (let c = 0; c < total; c++) if (can[c] & h && !((sa | sb) & (1 << c))) set(c, can[c] & ~h);
    if (changed || !deep) continue;
    for (let p = 0; p < n; p++) {
      if (p === k.me) continue;
      const m = bit(p);
      let sure = 0;
      let may = 0;
      for (let c = 0; c < total; c++)
        if (can[c] & m) {
          may++;
          if (can[c] === m) sure++;
        }
      if (sure === may) continue;
      if (sure === k.hand) {
        for (let c = 0; c < total; c++) if (can[c] !== m) set(c, can[c] & ~m);
      } else if (may === k.hand) {
        for (let c = 0; c < total; c++) if (can[c] & m) set(c, m);
      }
    }
  }
}

/** Cards in a group that may still be hidden. */
export function open(k: Notes, villagers: boolean) {
  const out: Card[] = [];
  const [lo, hi] = villagers ? [RING, k.can.length] : [0, RING];
  for (let c = lo; c < hi; c++) if (maybe(k, c)) out.push(c);
  return out;
}
