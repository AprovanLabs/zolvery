import { aceLow, type PlayingCard } from 'zolvery';

export interface Combo {
  kind: 'fifteen' | 'pair' | 'run' | 'flush' | 'nobs' | 'thirty-one' | 'go' | 'last';
  label: string;
  points: number;
  cards: PlayingCard[];
}

export const pip = (r: number) => Math.min(r, 10);
export const sum = (combos: readonly Combo[]) => combos.reduce((t, c) => t + c.points, 0);

const PAIRS = ['', '', 'Pair', 'Three of a kind', 'Four of a kind'];

/**
 * Walks every scoring combination of four cards, with or without a starter
 * last, given as ranks 1 to 13. Returns the total.
 */
function walk(
  r: number[],
  flush: number,
  nobs: boolean,
  tell?: (kind: Combo['kind'], label: string, points: number, mask: number) => void,
) {
  let total = 0;
  const len = r.length;
  const sums = SUMS;
  sums[0] = 0;
  for (let m = 1; m < 1 << len; m++) {
    const s = sums[m & (m - 1)] + pip(r[LOW[m]]);
    sums[m] = s;
    if (s === 15) {
      total += 2;
      tell?.('fifteen', 'Fifteen', 2, m);
    }
  }

  const n = COUNT;
  n.fill(0);
  for (let i = 0; i < len; i++) n[r[i]]++;
  const of = (lo: number, hi: number) => {
    let m = 0;
    for (let i = 0; i < len; i++) if (r[i] >= lo && r[i] <= hi) m |= 1 << i;
    return m;
  };
  for (let i = 0; i < len; i++) {
    const k = n[r[i]];
    if (k < 2 || r.indexOf(r[i]) !== i) continue;
    const p = k * (k - 1);
    total += p;
    tell?.('pair', PAIRS[k], p, of(r[i], r[i]));
  }
  for (let lo = 1; lo <= 11; lo++) {
    if (!n[lo] || n[lo - 1]) continue;
    let hi = lo;
    let ways = n[lo];
    while (hi < 13 && n[hi + 1]) ways *= n[++hi];
    const size = hi - lo + 1;
    if (size >= 3) {
      total += size * ways;
      tell?.(
        'run',
        ways === 1
          ? `Run of ${size}`
          : ways === 2
            ? `Double run of ${size}`
            : ways === 3
              ? 'Triple run'
              : 'Four runs of 3',
        size * ways,
        of(lo, hi),
      );
      break;
    }
  }
  if (flush) {
    total += flush;
    tell?.('flush', 'Flush', flush, flush === 5 ? 31 : 15);
  }
  if (nobs) {
    total += 1;
    tell?.('nobs', 'Jack in suit', 1, 1 << r.indexOf(11));
  }
  return total;
}
const SUMS = new Int8Array(32);
const COUNT = new Int8Array(15);
const LOW = Array.from({ length: 32 }, (_, m) => (m ? 31 - Math.clz32(m & -m) : 0));

function flushOf(cards: readonly PlayingCard[], starter: PlayingCard | null, crib: boolean) {
  const s = cards[0][1];
  if (cards[1][1] !== s || cards[2][1] !== s || cards[3][1] !== s) return 0;
  return starter?.[1] === s ? 5 : crib ? 0 : 4;
}

const hasNobs = (cards: readonly PlayingCard[], starter: PlayingCard) => {
  for (let i = 0; i < 4; i++) if (cards[i][0] === 'J' && cards[i][1] === starter[1]) return true;
  return false;
};

/** What four cards are worth with the starter. */
export function worth(cards: readonly PlayingCard[], starter: PlayingCard, crib = false) {
  const r = [
    aceLow(cards[0]),
    aceLow(cards[1]),
    aceLow(cards[2]),
    aceLow(cards[3]),
    aceLow(starter),
  ];
  return walk(r, flushOf(cards, starter, crib), hasNobs(cards, starter));
}

/** Every combination four cards make, with the starter once it is known. */
export function count(
  cards: readonly PlayingCard[],
  starter: PlayingCard | null,
  crib = false,
): Combo[] {
  const all = starter ? [...cards, starter] : cards;
  const out: Combo[] = [];
  walk(
    all.map(aceLow),
    flushOf(cards, starter, crib),
    !!starter && hasNobs(cards, starter),
    (kind, label, points, m) => {
      out.push({ kind, label, points, cards: all.filter((_, i) => m & (1 << i)) });
    },
  );
  return out;
}

/** Points for the card just played onto `seq`, given as ranks. */
function pegs(
  seq: readonly number[],
  total: number,
  tell?: (kind: Combo['kind'], label: string, points: number, n: number) => void,
) {
  let got = 0;
  const add = (kind: Combo['kind'], label: string, points: number, n: number) => {
    got += points;
    tell?.(kind, label, points, n);
  };
  const len = seq.length;
  if (total === 15) add('fifteen', 'Fifteen', 2, len);
  if (total === 31) add('thirty-one', 'Thirty-one', 2, len);
  let same = 1;
  while (same < len && seq[len - 1 - same] === seq[len - 1]) same++;
  if (same > 1) add('pair', PAIRS[same], same * (same - 1), same);
  else if (len >= 3) {
    let mask = 0;
    let lo = 14;
    let hi = 0;
    let run = 0;
    for (let k = 1; k <= len; k++) {
      const r = seq[len - k];
      if (mask & (1 << r)) break;
      mask |= 1 << r;
      if (r < lo) lo = r;
      if (r > hi) hi = r;
      if (k >= 3 && hi - lo === k - 1) run = k;
    }
    if (run) add('run', `Run of ${run}`, run, run);
  }
  return got;
}

export const countOf = (seq: readonly PlayingCard[]) => seq.reduce((t, c) => t + pip(aceLow(c)), 0);

export function pegged(seq: readonly PlayingCard[]): Combo[] {
  const out: Combo[] = [];
  pegs(seq.map(aceLow), countOf(seq), (kind, label, points, n) =>
    out.push({ kind, label, points, cards: seq.slice(seq.length - n) }),
  );
  return out;
}

/** The same score for ranks alone, for bots. */
export const pegPoints = (seq: readonly number[], total: number) => pegs(seq, total);
