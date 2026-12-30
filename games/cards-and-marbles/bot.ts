// A Cards and Marbles player that sees only its own hand.
import { type PlayingCard, type Random, type Strength, WIN } from 'zolvery';
import {
  ARM,
  apply,
  BASE,
  CENTER,
  CORNER,
  copyTable,
  entryOf,
  homeCount,
  ownerOf,
  sevens,
  spotOf,
  type Table,
  tableOf,
  type Use,
  uses,
} from './board';
import { playableCards, rescue, toll, type View } from './rules';

export type Choice =
  | ['play', { card: PlayingCard; path: number[]; swap?: number }]
  | ['discard', PlayingCard]
  | ['roll', PlayingCard];

/** Worth of one marble in steps. */
function worth(t: Table, p: number) {
  if (p === BASE) return 0;
  const entry = entryOf(t);
  // Any forward card leaves by the last corner, so the center is worth nearly that.
  if (p === CENTER) return 14 + (t.seats - 1) * ARM + CORNER - 4;
  if (p > entry) return 14 + entry + 22 + (p - entry) * 0.5;
  return 14 + p + (p === 0 ? 3 : 0);
}

/** Chance that a rival lands on marble `i` before its owner moves again. */
function danger(t: Table, i: number, counts: readonly number[]) {
  const p = t.at[i];
  if (p <= 0 && p !== CENTER) return 0;
  if (p > entryOf(t)) return 0;
  const seat = ownerOf(t, i);
  const len = t.seats * ARM;
  let safe = 1;
  const per = (o: number) => 1 - (1 - 0.075) ** Math.max(1, counts[o] || 3);
  if (p === CENTER) {
    for (let j = 0; j < t.at.length; j++) {
      const o = ownerOf(t, j);
      const q = t.at[j];
      if (o === seat || q < 0 || q > len - 2) continue;
      const gap = (CORNER - (q % ARM) + ARM) % ARM;
      if (gap < 13) safe *= 1 - per(o) * 0.6;
    }
    return 1 - safe;
  }
  const spot = spotOf(t, seat, p);
  // A rival in the center may come out by the corner behind this spot.
  const mid = t.occ[len];
  if (mid >= 0 && ownerOf(t, mid) !== seat) {
    const o = ownerOf(t, mid);
    const d = ((spot - CORNER + ARM) % ARM) + 1;
    if (d <= 13 && d !== 4) safe *= 1 - per(o) * 0.8;
  }
  // A rival waiting to come out onto this spot.
  if (spot % ARM === 0) {
    const o = spot / ARM;
    for (let j = o * t.each; j < (o + 1) * t.each; j++)
      if (t.at[j] === BASE) {
        safe *= 1 - 0.15 * Math.max(1, counts[o] || 3) * 0.8;
        break;
      }
  }
  for (let d = 1; d <= 13; d++) {
    const j = t.occ[(spot - d + len) % len];
    if (j < 0) continue;
    const o = ownerOf(t, j);
    if (o !== seat && d !== 4) {
      const q = t.at[j];
      if (q + d <= len - 2 || (d === 7 && q + d <= len + 2)) safe *= 1 - per(o) * 0.8;
    }
    if (t.at[j] === 0) break;
  }
  const ahead = t.occ[(spot + 4) % len];
  if (ahead >= 0 && ownerOf(t, ahead) !== seat) safe *= 1 - per(ownerOf(t, ahead)) * 0.7;
  return 1 - safe;
}

interface Judge {
  seat: number;
  counts: number[];
  care: number;
  spite: number;
}

const LEVELS = {
  easy: { care: 0, spite: 0.5, keep: 0, noise: 120, look: 0 },
  medium: { care: 0.5, spite: 0.4, keep: 1, noise: 20, look: 0 },
  hard: { care: 1.3, spite: 0.2, keep: 1.5, noise: 0.5, look: 6 },
};

function score(t: Table, j: Judge) {
  if (homeCount(t, j.seat) === t.each) return WIN;
  let total = 0;
  for (let i = 0; i < t.at.length; i++) {
    const p = t.at[i];
    if (p === BASE) continue;
    const o = ownerOf(t, i);
    const w = worth(t, p);
    if (o === j.seat)
      total += j.care ? w * (1 - Math.min(0.95, j.care * danger(t, i, j.counts))) : w;
    else total -= w * j.spite;
  }
  return total;
}

/** What keeping a card for later is worth. */
function keep(t: Table, seat: number, rank: string, left: number) {
  if (left <= 1) return 0;
  let waiting = false;
  for (let i = seat * t.each; i < (seat + 1) * t.each; i++) if (t.at[i] === BASE) waiting = true;
  const scale = (left - 1) / 4;
  switch (rank) {
    case 'A':
      return (waiting ? 9 : 2) * scale;
    case 'K':
      return (waiting ? 9 : 3) * scale;
    case 'J':
      return 6 * scale;
    case '7':
      return 5 * scale;
    case '4':
      return 5 * scale;
  }
  return 0;
}

interface Option {
  card: PlayingCard;
  use: Use;
  after: Table;
  value: number;
  /** The position's own score. */
  raw?: number;
}

function options(t: Table, seat: number, card: PlayingCard, j: Judge): Option[] {
  const rank = card[0];
  const out: Option[] = [];
  if (rank === '7') {
    const seen = new Set<string>();
    let found = 0;
    const take = (after: Table, path: number[]) => {
      const key = after.at.slice(seat * t.each, (seat + 1) * t.each).join();
      if (seen.has(key)) return;
      seen.add(key);
      found++;
      out.push({ card, use: { path }, after, value: score(after, j) });
    };
    sevens(t, seat, take, 7, [], [], 2);
    if (!found) {
      let more = 0;
      sevens(t, seat, (after, path) => {
        take(after, path);
        return ++more > 40;
      });
    }
    return out;
  }
  for (const use of uses(t, seat, rank)) {
    const after = copyTable(t);
    apply(after, rank, use);
    out.push({ card, use, after, value: score(after, j) });
  }
  return out;
}

/** The best plain follow-up from the rest of the hand. */
function followUp(o: Option, hand: readonly PlayingCard[], j: Judge) {
  const from = o.raw ?? o.value;
  let best = from;
  let tried = '';
  for (const c of hand) {
    const r = c[0];
    if (c === o.card || r === '7' || r === 'J' || tried.includes(r)) continue;
    tried += r;
    for (const u of uses(o.after, j.seat, r)) {
      const after = copyTable(o.after);
      apply(after, r, u);
      const v = score(after, j);
      if (v > best) best = v;
    }
  }
  return Math.min(best - from, 60);
}

/** The card to spend on a roll: the one least worth keeping. */
function spend(t: Table, seat: number, hand: readonly PlayingCard[], strength: Strength) {
  let best = toll(hand);
  if (strength === 'easy') return best;
  for (const c of hand) if (keep(t, seat, c[0], 5) < keep(t, seat, best[0], 5)) best = c;
  return best;
}

export function choose(v: View, seat: number, strength: Strength, random: Random): Choice {
  const t = tableOf(v);
  const cards = playableCards(t, seat, v.hand);
  if (!cards.length) {
    if (v.dice && rescue(t, seat)) return ['roll', spend(t, seat, v.hand, strength)];
    return ['discard', v.hand[0]];
  }
  const level = LEVELS[strength] ?? LEVELS.medium;
  const j: Judge = { seat, counts: v.counts, care: level.care, spite: level.spite };
  let all: Option[] = [];
  let tried = '';
  for (const c of cards) {
    if (tried.includes(c[0])) continue;
    tried += c[0];
    const cost = level.keep * keep(t, seat, c[0], v.hand.length);
    for (const o of options(t, seat, c, j)) {
      o.raw = o.value;
      o.value -= cost;
      o.value += random.next() * level.noise;
      all.push(o);
    }
  }
  all.sort((a, b) => b.value - a.value);
  if (level.look && v.hand.length > 1 && all[0].value < WIN / 2) {
    all = all.slice(0, level.look);
    for (const o of all) o.value += 0.5 * followUp(o, v.hand, j);
    all.sort((a, b) => b.value - a.value);
  }
  const { card, use } = all[0];
  return [
    'play',
    use.swap === undefined ? { card, path: use.path } : { card, path: use.path, swap: use.swap },
  ];
}
