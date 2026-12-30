// Bots weigh every possible set of thieves against claims, cards given, and
// whom each player asked, then act on those odds.
import { bestOf, deduce, type GroupClue, type Random, type Strength, whim } from 'zolvery';
import {
  canAsk,
  couldHold,
  current,
  given,
  HAND,
  heldBack,
  MOST_GIVEN,
  ROUNDS,
  remaining,
  sum,
  type Table,
  tableFor,
  type View,
} from './rules';

export type BotMove = ['claim', number] | ['ask', number] | ['give', number];

interface Level {
  /** How much weight doubtful choices carry. */
  read: number;
  /** How much randomness sways choices. */
  noise: number;
}
const LEVELS: Record<Strength, Level> = {
  easy: { read: 0.25, noise: 4 },
  medium: { read: 0.6, noise: 1.8 },
  hard: { read: 1, noise: 0.25 },
};

/** What handing the next turn to a thief costs. */
const PASS = 1.6;
/** How readily a thief lies, gives a low card, and asks the wrong player, by round. */
const LIE = [0.35, 0.55, 0.95];
const STINGY = [0.45, 0.6, 1];
const ASTRAY = [0.6, 0.75, 1];

const seatsOf = (v: View) => v.roles.map((_, i) => i);
const high = (h: readonly number[]) => Math.max(...h);
const low = (h: readonly number[]) => Math.min(...h);
const mean = (xs: number[]) => (xs.length ? sum(xs) / xs.length : 0);

/** The card a keeper who truly holds `total` gives next, or null when no such hand fits. */
function promised(total: number, out: readonly number[]): number | null {
  const l = couldHold(total, out);
  return l.length ? mean(l.map(high)) : null;
}

/** The card a thief who claimed `total` is likely to give next. */
function feared(t: Table, total: number, out: readonly number[]): number {
  const g = t.totals.indexOf(total);
  const xs: number[] = [];
  t.totals.forEach((other, k) => {
    // Thieves mostly claim their own total or a higher one.
    if (k <= g && g - k <= 3) for (const h of couldHold(other, out)) xs.push(low(h));
  });
  if (!xs.length)
    for (const other of t.totals) for (const h of couldHold(other, out)) xs.push(low(h));
  return mean(xs);
}

const faceValue = (t: Table, total: number, out: readonly number[]) =>
  promised(total, out) ?? feared(t, total, out);

/** Evidence from a hand seen in full. */
function judge(hand: number[], claim: number, out: number[]) {
  if (sum(hand) !== claim || heldBack(hand, out)) return 5;
  return -0.3 - 0.8 * out.length;
}

/** The chance that each player is a thief, from what one player sees. */
export function odds(v: View, strength: Strength = 'medium') {
  const n = v.roles.length;
  const t = tableFor(n);
  const { read } = LEVELS[strength];
  const known = v.roles.map((r) => (r === null ? null : r === 'thief'));
  const lean = new Array<number>(n).fill(0);
  const groups: GroupClue[] = [];

  for (const r of v.rounds) {
    if (r.claims[0] === null) continue;
    // Each total is dealt once, so all but one of the players claiming it are lying.
    for (const total of t.totals) {
      const who = seatsOf(v).filter((i) => r.claims[i] === total);
      if (who.length > 1)
        groups.push({
          seats: who,
          weights: [0, 1, 2, 3].map((c) => (c < who.length - 1 ? -5 : 0)),
        });
    }
    const out: number[][] = v.roles.map(() => []);
    for (const d of r.draws) {
      let top = -Infinity;
      let took = 0;
      for (let i = 0; i < n; i++) {
        if (i === d.by || out[i].length >= MOST_GIVEN) continue;
        const e = faceValue(t, r.claims[i]!, out[i]);
        if (e > top) top = e;
        if (i === d.from) took = e;
      }
      const gap = top - took;
      lean[d.by] += (gap > 0.4 ? Math.min(1.8, 0.2 + gap * 0.6) : -0.3) * read;
      const e = promised(r.claims[d.from]!, out[d.from]);
      out[d.from].push(d.card);
      if (!r.hands[d.from] && e !== null) {
        if (promised(r.claims[d.from]!, out[d.from]) === null) lean[d.from] += 5;
        else lean[d.from] += (d.card < e - 0.4 ? (e - d.card) * 0.8 + 0.5 : -0.3) * read;
      }
    }
    for (let i = 0; i < n; i++) {
      const h = r.hands[i];
      if (h) lean[i] += judge(h, r.claims[i]!, out[i]);
    }
  }
  return deduce({ known, count: t.thieves, lean, groups }).odds;
}

const pick = (list: number[], f: (i: number) => number, noise: number, random: Random) =>
  bestOf(list, (i) => f(i) + random.next() * noise, random)!;

/** Cards still to be given in the whole game. */
const cardsLeft = (v: View, t: Table) =>
  (ROUNDS - v.rounds.length) * t.draws + t.draws - current(v).draws.length;

/** A steady temper for this bot in this game. */
const temper = (v: View, me: number, salt: number) =>
  whim(me, salt, sum(v.rounds[0].hands[me] ?? [0]), v.rounds[0].claims[me] ?? 9, v.roles.length);

/**
 * How hard a thief should push now, from 0 to 1. Thieves hide early unless
 * the gauge is running ahead or they are already found out.
 */
function urgency(v: View, me: number, base: number[]) {
  const t = tableFor(v.roles.length);
  const k = v.rounds.length - 1;
  if (k === ROUNDS - 1) return base[k];
  const left = cardsLeft(v, t);
  // Below about 0.9 needed per card, the keepers are on course.
  const pace = (t.top - v.gauge) / left;
  let u = base[k] + Math.max(-0.25, Math.min(0.4, (0.9 - pace) * 1.2));
  u += (temper(v, me, 3) - 0.5) * 0.3;
  const exposed = v.rounds.some((r, j) => {
    const h = r.hands[me]!;
    return j < k && given(r, me).length > 0 && judge(h, r.claims[me]!, given(r, me)) > 0;
  });
  return exposed ? 1 : Math.max(0, Math.min(1, u));
}

function claimFor(v: View, me: number, random: Random): number {
  const t = tableFor(v.roles.length);
  const total = sum(current(v).hands[me]!);
  if (v.roles[me] !== 'thief') return total;
  const g = t.totals.indexOf(total);
  const m = t.totals.length;
  let c = g;
  if (random.next() < urgency(v, me, LIE)) {
    if (g < m - 2) c = Math.min(m - 1, Math.max(g + 1, Math.ceil(m / 2) - 1) + random.int(0, 1));
    else if (random.next() < 0.3) c = g - 2;
  }
  return t.totals[c];
}

function askFor(v: View, me: number, strength: Strength, random: Random): number {
  const t = tableFor(v.roles.length);
  const r = current(v);
  const opts = seatsOf(v).filter((i) => canAsk(r, me, i));
  const more = cardsLeft(v, t) > 1;
  const face = (i: number) => faceValue(t, r.claims[i]!, given(r, i));
  const fear = (i: number) => feared(t, r.claims[i]!, given(r, i));
  const { noise } = LEVELS[strength];
  const p = odds(v, strength);
  const value = (i: number) => (1 - p[i]) * face(i) + p[i] * fear(i) - (more ? p[i] * PASS : 0);
  if (v.roles[me] === 'thief') {
    if (strength === 'easy' && random.next() < 0.5) return random.pick(opts);
    const u = urgency(v, me, ASTRAY);
    return pick(opts, (i) => (1 - 2 * u) * value(i), 0.4 + noise * 0.5, random);
  }
  return pick(opts, value, noise, random);
}

function giveFor(v: View, me: number, strength: Strength, random: Random): number {
  const t = tableFor(v.roles.length);
  const r = current(v);
  const hand = r.hands[me]!;
  const out = given(r, me);
  const left = remaining(hand, out)!;
  if (v.roles[me] !== 'thief') return high(left);
  const lo = low(left);
  const hi = high(left);
  if (v.gauge + lo <= 0) return lo;
  if (v.gauge + hi >= t.top) return lo;
  // A lie already told will show when the round ends.
  if (r.claims[me]! > sum(hand) || heldBack(hand, out)) return lo;
  if (strength === 'easy' && random.next() < 0.4) return random.pick(left);
  const u = urgency(v, me, STINGY);
  if (random.next() >= u) return hi;
  // Before the end, a middling card does some harm and draws less notice.
  if (v.rounds.length < ROUNDS && left.length === HAND && strength !== 'easy') {
    const mid = left.slice().sort((a, b) => a - b)[1];
    if (temper(v, me, 7) < 0.3 && mid < hi) return mid;
  }
  return lo;
}

export function choose(v: View, me: number, strength: Strength, random: Random): BotMove {
  if (v.phase === 'claim') return ['claim', claimFor(v, me, random)];
  if (v.phase === 'ask') return ['ask', askFor(v, me, strength, random)];
  return ['give', giveFor(v, me, strength, random)];
}
