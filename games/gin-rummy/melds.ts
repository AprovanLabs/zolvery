// Arranging a hand into sets and runs. Cards are numbers here: suit * 13 + rank.
import { findMelds, type PlayingCard } from 'zolvery';

const RANKS = 'A23456789TJQK';
const SUITS = 'SHCD';

const ALL: PlayingCard[] = [];
const IDS: Record<string, number> = {};
for (let s = 0; s < 4; s++)
  for (let r = 0; r < 13; r++) {
    const c = (RANKS[r] + SUITS[s]) as PlayingCard;
    IDS[c] = ALL.length;
    ALL.push(c);
  }

export const idOf = (c: PlayingCard) => IDS[c];
export const cardOf = (i: number) => ALL[i];
/** 0 for an ace up to 12 for a king. */
export const rank = (i: number) => i % 13;
export const suit = (i: number) => (i / 13) | 0;
export const worth = (i: number) => Math.min(10, (i % 13) + 1);
const total = (ids: readonly number[]) => ids.reduce((t, i) => t + worth(i), 0);

export interface Layout {
  melds: number[][];
  dead: number[];
  points: number;
}

export function arrange(ids: readonly number[]): Layout {
  const m = findMelds(ids.map(cardOf));
  return {
    melds: m.melds.map((x) => x.map(idOf).sort((a, b) => a - b)),
    dead: m.deadwood.map(idOf),
    points: m.points,
  };
}
export const deadwood = (ids: readonly number[]) => findMelds(ids.map(cardOf)).points;

const isSet = (meld: number[]) => rank(meld[0]) === rank(meld[1]);

function fits(meld: number[], i: number) {
  if (isSet(meld)) return rank(meld[0]) === rank(i);
  if (suit(meld[0]) !== suit(i)) return false;
  return i === meld[0] - 1 || i === meld[meld.length - 1] + 1;
}

/** Adds every card that fits onto `melds`. Returns the melds grown, what was added, and the rest. */
export function layOff(melds: number[][], dead: readonly number[]) {
  const grown = melds.map((m) => m.slice());
  const laid: number[] = [];
  let rest = dead.slice();
  for (let more = true; more; ) {
    more = false;
    for (const i of rest) {
      const m = grown.find((x) => fits(x, i));
      if (!m) continue;
      if (i === m[0] - 1 && !isSet(m)) m.unshift(i);
      else m.push(i);
      laid.push(i);
      rest = rest.filter((x) => x !== i);
      more = true;
    }
  }
  return { grown, laid, rest };
}

/** The defender's best arrangement once layoffs onto the knocker's melds count. */
export function defend(ids: readonly number[], against: number[][]) {
  const tryWith = (off: number[]) => {
    const plain = arrange(ids.filter((i) => !off.includes(i)));
    const { grown, laid, rest } = layOff(against, [...off, ...plain.dead]);
    return { layout: { melds: plain.melds, dead: rest, points: total(rest) }, grown, laid };
  };
  let best = tryWith([]);
  // Laying a card off can beat keeping it in a meld of one's own.
  const first = layOff(against, ids).laid;
  const n = Math.min(first.length, 5);
  for (let mask = 1; mask < 1 << n; mask++) {
    const off = first.filter((_, k) => k < n && mask & (1 << k));
    if (layOff(against, off).rest.length) continue;
    const t = tryWith(off);
    if (t.layout.points < best.layout.points) best = t;
  }
  return best;
}
