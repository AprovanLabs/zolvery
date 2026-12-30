// Chooses moves from what one seat sees.
import {
  bestOf,
  MAHJONG,
  mahjongRank,
  type Random,
  type Seat,
  type Strength,
  type MahjongTile as T,
  without,
} from 'zolvery';
import {
  type Claim,
  canWin,
  claimed,
  held,
  kongsFor,
  need,
  SEATS,
  seenBy,
  shift,
  suited,
  type Take,
  type View,
  windOf,
} from './rules';

export type Choice = ['discard', T] | ['win'] | ['kong', T] | ['claim', Claim] | ['next'];

const KINDS = MAHJONG.kinds;
const AT = new Map(KINDS.map((k, i) => [k, i]));

/** Kinds near enough to `hand` to help it. */
function nearby(hand: readonly T[]): T[] {
  const on = new Array<boolean>(KINDS.length).fill(false);
  let prev: T | null = null;
  for (const t of hand) {
    if (t === prev) continue;
    prev = t;
    const i = AT.get(t)!;
    on[i] = true;
    if (i < 27) {
      const base = i - (i % 9);
      for (let j = Math.max(base, i - 2); j <= Math.min(base + 8, i + 2); j++) on[j] = true;
    }
  }
  return KINDS.filter((_, i) => on[i]);
}

interface Mind {
  v: View;
  seat: Seat;
  strength: Strength;
  random: Random;
  left: (t: T) => number;
  /** Kinds worth a bonus as a set. */
  prized: (t: T) => boolean;
}

function mind(v: View, seat: Seat, strength: Strength, random: Random): Mind {
  const seen = seenBy(v);
  const wind = `${windOf(seat, v.hand) + 1}w`;
  return {
    v,
    seat,
    strength,
    random,
    left: (t) => 4 - (seen.get(t) ?? 0),
    prized: (t) => t[1] === 'r' || t === wind,
  };
}

/** How many unseen tiles would bring `hand` closer. */
function help(m: Mind, hand: T[], n: number, d: number) {
  let sum = 0;
  const kinds = d === 0 ? MAHJONG.waits(hand, n) : nearby(hand);
  const trial = hand.slice();
  trial.push(hand[0]);
  for (const k of kinds) {
    const left = m.left(k);
    if (left <= 0) continue;
    if (d === 0) sum += left;
    else {
      trial[trial.length - 1] = k;
      if (MAHJONG.away(trial, n) < d) sum += left;
    }
  }
  return sum;
}

/** A rough worth of one tile in a hand, for easy play and for breaking ties. */
function worth(m: Mind, hand: readonly T[], t: T) {
  const same = held(hand, t);
  let w = same >= 3 ? 12 : same === 2 ? 5 : 0;
  if (same === 1 && m.left(t) === 0) w -= 3;
  if (same === 2 && m.left(t) === 0) w -= 2;
  if (suited(t)) {
    const r = mahjongRank(t);
    w += 2 - Math.abs(r - 5) * 0.4;
    for (const by of [-2, -1, 1, 2]) {
      if (r + by < 1 || r + by > 9) continue;
      if (hand.includes(shift(t, by))) w += Math.abs(by) === 1 ? 2.5 : 1.2;
    }
  } else {
    if (m.prized(t)) w += same >= 2 ? 4 : 0.8;
  }
  return w;
}

/** How risky `t` is late in a hand, when someone has shown many sets. */
function danger(m: Mind, t: T) {
  const { v } = m;
  let risk = 0;
  for (const i of SEATS) {
    if (i === m.seat) continue;
    const shown = v.melds[i].length;
    if (shown < 2 && v.left > 30) continue;
    if (v.discards.some((d) => d.seat === i && d.tile === t)) continue;
    const r = mahjongRank(t);
    const shape = !suited(t) ? m.left(t) * 0.6 : 2.5 - Math.abs(r - 5) * 0.4;
    risk += shape * (shown >= 3 ? 1.5 : 0.7);
  }
  return risk;
}

const distinct = (hand: readonly T[]) => hand.filter((t, i) => hand[i - 1] !== t);

/** The best tile to let go, and how far the hand is afterwards. */
function choose(m: Mind, hand: T[], n: number, careful = true) {
  const kinds = distinct(hand);
  if (m.strength === 'easy') {
    const tile = bestOf(kinds, (t) => -worth(m, hand, t) + m.random.next() * 4)!;
    return { tile, d: MAHJONG.away(without(hand, tile), n), help: 0 };
  }
  const options = kinds.map((t) => {
    const rest = without(hand, t);
    return { t, rest, d: MAHJONG.away(rest, n), w: worth(m, hand, t) };
  });
  const d = Math.min(...options.map((o) => o.d));
  const hard = m.strength === 'hard';
  const most = !careful ? 2 : hard ? 5 : 3;
  const close = options
    .filter((o) => o.d === d)
    .sort((a, b) => a.w - b.w)
    .slice(0, most)
    .map((o) => ({ ...o, help: help(m, o.rest, n, d) }));
  const pick = bestOf(
    close,
    (o) =>
      o.help * (d === 0 ? 2 : d === 1 ? 1 : 0.6) -
      o.w -
      (hard && d >= 2 ? danger(m, o.t) : 0) +
      (hard ? 0 : m.random.next() * 8),
    m.random,
  )!;
  return { tile: pick.t, d, help: pick.help };
}

function answer(m: Mind): Take | 'pass' {
  const { v, seat, strength } = m;
  if (v.offers.includes('win')) return 'win';
  const t = v.discards[v.discards.length - 1].tile;
  const n = need(v.melds[seat]);
  if (strength === 'easy') {
    const o = v.offers[0];
    if (o === 'three') return m.random.next() < 0.8 ? o : 'pass';
    return m.random.next() < 0.5 ? o : 'pass';
  }
  const before = MAHJONG.away(v.tiles, n);
  const hard = strength === 'hard';
  let best: Take | 'pass' = 'pass';
  let top = 0;
  for (const o of v.offers) {
    let rest = v.tiles;
    for (const x of without(claimed(t, o), t)) rest = without(rest, x);
    const after = MAHJONG.away(rest, n - 1);
    const same = o === 'three' || o === 'four';
    let gain = (before - after) * 10;
    if (o === 'four') gain += 6;
    if (same && m.prized(t)) gain += v.length > 1 ? 11 : 2;
    if (hard && after === before && o !== 'four' && gain > 0) {
      // A sideways claim must leave more tiles to hope for.
      if (choose(m, rest, n - 1, false).help < help(m, v.tiles, n, before)) gain -= 6;
    }
    if (!hard && gain > 0 && m.random.next() < 0.2) gain = 0;
    if (gain > top) [best, top] = [o, gain];
  }
  return best;
}

export function decide(v: View, seat: Seat, strength: Strength, random: Random): Choice {
  if (v.phase === 'over') return ['next'];
  const m = mind(v, seat, strength, random);
  if (v.phase === 'claim') return ['claim', { at: v.discards.length, take: answer(m) }];
  const melds = v.melds[seat];
  if (v.drawn && canWin(v.tiles, melds)) return ['win'];
  const n = need(melds);
  for (const k of kongsFor(v.tiles, melds, v.left)) {
    const four = held(v.tiles, k) === 4;
    const rest = four ? v.tiles.filter((t) => t !== k) : without(v.tiles, k);
    if (strength === 'easy' || MAHJONG.away(rest, four ? n - 1 : n) <= MAHJONG.away(v.tiles, n))
      return ['kong', k];
  }
  return ['discard', choose(m, v.tiles, n).tile];
}
