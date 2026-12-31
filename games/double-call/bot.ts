import type { Random, Seat, Strength } from 'zolvery';
import {
  BOUNTY,
  CARDS,
  left,
  type Pick,
  ROUNDS,
  type Round,
  scores,
  sideOf,
  type View,
} from './rules';

/**
 * Each hand is a contest of its own: its owner hides a card and the other
 * player calls it. In points the two contests don't touch, so each is solved
 * alone, over every set of cards that can be left.
 */

/** The balanced mix for one hand in one round. */
export interface Mix {
  cards: number[];
  /** Chance the hider plays each card. */
  hide: number[];
  /** Chance the caller says high. */
  high: number;
  /** Points the hider expects to gain from here on. */
  value: number;
  /** Points expected from the rounds after each card is played. */
  after: number[];
}

const maskOf = (cards: readonly number[]) => cards.reduce((m, c) => m | (1 << (c - 1)), 0);

/** Hider's gain this round from `card` when the caller says high with chance `q`. */
export const gain = (card: number, q: number) =>
  card > 4 ? card - q * (card + BOUNTY) : -BOUNTY + q * (card + BOUNTY);

/** The mix that no caller can beat. */
export function balance(cards: number[], after: number[]): Mix {
  const n = cards.length;
  const at = (i: number, q: number) => after[i] + gain(cards[i], q);
  const best = (q: number, high: boolean) => {
    let b = -1;
    for (let i = 0; i < n; i++) if (cards[i] > 4 === high && (b < 0 || at(i, q) >= at(b, q))) b = i;
    return b;
  };
  const hide = cards.map(() => 0);
  const pure = (i: number, q: number): Mix => {
    hide[i] = 1;
    return { cards, hide, high: q, value: at(i, q), after };
  };

  // Walk to where the best high card and the best low card are worth the same.
  let h = best(0, true);
  let l = best(1, false);
  if (l < 0) return pure(best(1, true), 1);
  if (h < 0) return pure(best(0, false), 0);
  let q = 0.5;
  for (let step = 0; step < n + 2; step++) {
    const span = cards[h] + cards[l] + 2 * BOUNTY;
    q = (at(h, 0) - at(l, 0)) / span;
    if (q <= 0) {
      const top = best(0, false);
      if (at(top, 0) >= at(h, 0)) return pure(top, 0);
      q = 0;
    } else if (q >= 1) {
      const top = best(1, true);
      if (at(top, 1) >= at(l, 1)) return pure(top, 1);
      q = 1;
    }
    const h2 = best(q, true);
    const l2 = best(q, false);
    const movedH = at(h2, q) > at(h, q) + 1e-9;
    const movedL = at(l2, q) > at(l, q) + 1e-9;
    if (!movedH && !movedL) break;
    if (movedH) h = h2;
    if (movedL) l = l2;
  }
  // The hider's share that leaves the caller indifferent.
  const p = (cards[l] + BOUNTY) / (cards[h] + cards[l] + 2 * BOUNTY);
  hide[h] = p;
  hide[l] = 1 - p;
  return { cards, hide, high: q, value: at(h, q), after };
}

/** Solves hands, remembering each set of cards. The rounds left follow from the count. */
export function solver() {
  const memo = new Map<number, Mix>();
  const solve = (mask: number): Mix => {
    const known = memo.get(mask);
    if (known) return known;
    const cards = CARDS.filter((c) => mask & (1 << (c - 1)));
    const last = cards.length <= CARDS.length - ROUNDS + 1;
    const after = cards.map((c) => (last ? 0 : solve(mask & ~(1 << (c - 1))).value));
    const mix = balance(cards, after);
    memo.set(mask, mix);
    return mix;
  };
  return (cards: readonly number[]) => solve(maskOf(cards));
}

const highShare = (m: Mix) => m.cards.reduce((s, c, i) => s + (c > 4 ? m.hide[i] : 0), 0);

/** How far a player has leaned toward high beyond the balanced mix. */
function lean(rounds: readonly Round[], seat: Seat, solve: (c: number[]) => Mix) {
  let hid = 0;
  let called = 0;
  let seen = 0;
  let heard = 0;
  for (let r = 0; r < rounds.length; r++) {
    const past = rounds.slice(0, r);
    const own = solve(left(past, seat));
    const other = solve(left(past, 1 - seat));
    const p = highShare(own);
    // A round with no real choice says nothing about habits.
    if (p > 0.01 && p < 0.99) {
      hid += (sideOf(rounds[r][seat].card) === 'high' ? 1 : 0) - p;
      seen++;
    }
    if (other.high > 0.01 && other.high < 0.99) {
      called += (rounds[r][seat].call === 'high' ? 1 : 0) - other.high;
      heard++;
    }
  }
  // Shrink toward the balanced mix, since a few rounds are mostly noise.
  return { hid: hid / (seen + 2.5), called: called / (heard + 2.5) };
}

const clamp = (x: number) => Math.max(0, Math.min(1, x));

function draw(weights: readonly number[], random: Random): number {
  let total = 0;
  for (const w of weights) total += w;
  let x = random.next() * total;
  let last = 0;
  for (let i = 0; i < weights.length; i++) {
    if (weights[i] <= 0) continue;
    last = i;
    x -= weights[i];
    if (x < 0) return i;
  }
  return last;
}

/**
 * Spreads each side's share over the cards of that side that are nearly as
 * good, so the same cards don't always open the game.
 */
function spread(m: Mix, q: number, slack: number, shift: number): number[] {
  const p = highShare(m);
  const share = p > 0.01 && p < 0.99 ? clamp(p + shift) : p;
  const worth = m.cards.map((c, i) => m.after[i] + gain(c, q));
  const out = m.cards.map(() => 0);
  for (const high of [false, true]) {
    const side = high ? share : 1 - share;
    if (side <= 0) continue;
    let top = -Infinity;
    m.cards.forEach((c, i) => {
      if (c > 4 === high) top = Math.max(top, worth[i]);
    });
    const w = m.cards.map((c, i) =>
      c > 4 === high ? Math.max(0, 1 - (top - worth[i]) / slack) : 0,
    );
    const sum = w.reduce((a, b) => a + b, 0);
    w.forEach((x, i) => {
      out[i] += (side * x) / sum;
    });
  }
  return out;
}

/** Chance the hider's gain this round is each amount, as [gain, chance] pairs. */
function outcomes(cards: readonly number[], hide: readonly number[], q: number) {
  const out: [number, number][] = [];
  let caught = 0;
  cards.forEach((c, i) => {
    if (!hide[i]) return;
    const miss = c > 4 ? 1 - q : q;
    caught += hide[i] * (1 - miss);
    if (miss > 0) out.push([c, hide[i] * miss]);
  });
  if (caught > 0) out.push([-BOUNTY, caught]);
  return out;
}

const result = (lead: number) => (lead > 0 ? 1 : lead === 0 ? 0.5 : 0) + lead * 0.001;

/** On the last round, the pair of choices most likely to win. */
function finish(
  lead: number,
  mine: number[],
  theirs: number[],
  theirHide: number[],
  theirHigh: number,
  random: Random,
): Pick {
  let top = -Infinity;
  let best: Pick[] = [];
  for (const card of mine)
    for (const call of ['low', 'high'] as const) {
      const won = outcomes([card], [1], theirHigh);
      const lost = outcomes(theirs, theirHide, call === 'high' ? 1 : 0);
      let v = 0;
      for (const [a, pa] of won) for (const [b, pb] of lost) v += pa * pb * result(lead + a - b);
      if (v > top + 1e-9) {
        top = v;
        best = [{ card, call }];
      } else if (v > top - 1e-9) best.push({ card, call });
    }
  return random.pick(best);
}

/**
 * `read` and `habit`: trust in the opponent's calling and hiding habits.
 * `loose`: how much they are expected to hide cards in proportion to what they
 * hold. `press`: how far to lean on that guess. `slip`: chance of playing by feel.
 */
const STYLE = {
  medium: { read: 0.5, loose: 0.6, habit: 0.2, press: 0.6, slack: 2, slip: 0.2, finish: 0 },
  hard: { read: 1.3, loose: 0.6, habit: 0.4, press: 0.7, slack: 0.5, slip: 0, finish: 0.7 },
};

export function choose(v: View, me: Seat, strength: Strength, random: Random): Pick {
  const them = 1 - me;
  const mine = left(v.rounds, me);
  const theirs = left(v.rounds, them);
  const held = theirs.filter((c) => c > 4).length / theirs.length;

  const style = strength === 'easy' ? null : STYLE[strength];
  if (!style || (style.slip && random.next() < style.slip)) {
    // Plays by feel: favors bigger cards and calls whichever side has more left.
    const card =
      mine[
        draw(
          mine.map((c) => 2 + (c > 4 ? c - 4 : c)),
          random,
        )
      ];
    return { card, call: random.next() < 0.25 + 0.5 * held ? 'high' : 'low' };
  }

  const solve = solver();
  const own = solve(mine);
  const other = solve(theirs);
  const habit = lean(v.rounds, them, solve);

  // What the opponent is likely to do.
  const open = own.high > 0 && own.high < 1;
  const theirHigh = open ? clamp(own.high + habit.called * style.read) : own.high;
  const theirShift = style.loose * (held - highShare(other)) + habit.hid * style.habit;
  const theirHide = spread(other, other.high, 0.8, theirShift);

  if (v.rounds.length === ROUNDS - 1 && style.finish && random.next() < style.finish) {
    const total = scores(v.rounds);
    return finish(total[me] - total[them], mine, theirs, theirHide, theirHigh, random);
  }

  // Hide on the side the opponent calls less often.
  const shift = (own.high - theirHigh) * 1.5;
  const card = mine[draw(spread(own, own.high, style.slack, shift), random)];

  // Call the side that pays more against that guess.
  let q = other.high;
  if (q > 0 && q < 1) {
    let edge = 0;
    theirs.forEach((c, i) => {
      edge += theirHide[i] * (gain(c, 0) - gain(c, 1));
    });
    q = clamp(q + Math.max(-1, Math.min(1, edge / 4)) * style.press);
  }
  return { card, call: random.next() < q ? 'high' : 'low' };
}
