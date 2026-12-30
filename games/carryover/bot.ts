import {
  bestOf,
  type PlayingCard,
  type Random,
  rankValue,
  type Seat,
  type Strength,
  sample,
  suitOf,
} from 'zolvery';
import { HAND, PACK_RANKS, PACK_SUITS, type View } from './rules';

// Cards are numbered suit * 9 + rank so that playouts stay cheap.
const ALL = Array.from({ length: 27 }, (_, c) => c);
const SUIT = ALL.map((c) => Math.floor(c / 9));
const VAL = ALL.map((c) => (c % 9) + 2);
const num = (c: PlayingCard) => PACK_SUITS.indexOf(suitOf(c)) * 9 + rankValue(c) - 2;
const card = (c: number): PlayingCard => `${PACK_RANKS[c % 9]}${PACK_SUITS[SUIT[c]]}`;
const wins = (led: number, c: number) => SUIT[c] === SUIT[led] && c > led;

/** Cards played out per decision. */
const BUDGET = { medium: 250, hard: 3000 };
const NOISE = 5;

/** A quick judgment of one card. */
function worth(v: number, led: number, beat: boolean, prize: number): number {
  if (led < 0) return prize > 6 ? v * 0.6 : -v;
  if (beat) return prize * 2 - 10 - v * 0.8;
  return -v * 0.4;
}

interface World {
  hands: number[][];
  leader: number;
  led: number;
  prize: number;
  seed: number;
}

// A cheap stream for playout noise. The match's own stream costs too much here.
let noise = 1;

/** Index of a sensible card in `hand`. */
function quick(hand: number[], led: number, prize: number): number {
  const n = hand.length;
  if (n === 1) return 0;
  let only = -1;
  if (led >= 0) {
    for (let i = 0; i < n; i++)
      if (SUIT[hand[i]] === SUIT[led]) {
        only = SUIT[led];
        break;
      }
  }
  let best = 0;
  let top = -1e9;
  for (let i = 0; i < n; i++) {
    const c = hand[i];
    if (only >= 0 && SUIT[c] !== only) continue;
    noise = (noise * 16807) % 2147483647;
    const w = worth(VAL[c], led, only >= 0 && c > led, prize) + (noise / 2147483647) * NOISE;
    if (w > top) {
      top = w;
      best = i;
    }
  }
  return best;
}

function take(hand: number[], i: number) {
  const c = hand[i];
  hand[i] = hand[hand.length - 1];
  hand.pop();
  return c;
}

function playout(w: World, first: number, me: number): number {
  const hands = [w.hands[0].slice(), w.hands[1].slice()];
  let leader = w.leader;
  let led = w.led;
  let prize = w.prize;
  let diff = 0;
  // Every move meets the same noise in a world.
  noise = w.seed;
  let c = take(hands[me], hands[me].indexOf(first));
  for (;;) {
    const other = 1 - leader;
    if (led < 0) {
      led = c;
      c = take(hands[other], quick(hands[other], led, prize));
    }
    const beat = wins(led, c);
    const winner = beat ? other : leader;
    diff += winner === me ? prize : -prize;
    prize = VAL[beat ? c : led];
    leader = other;
    led = -1;
    if (!hands[leader].length) return diff;
    c = take(hands[leader], quick(hands[leader], -1, prize));
  }
}

/** Best margin for `me` from here with both hands known. Only for short endings. */
function solve(
  hands: number[][],
  leader: number,
  led: number,
  prize: number,
  me: number,
  alpha: number,
  beta: number,
): number {
  const who = led < 0 ? leader : 1 - leader;
  const hand = hands[who];
  const n = hand.length;
  if (!n) return 0;
  let only = -1;
  if (led >= 0) for (let i = 0; i < n; i++) if (SUIT[hand[i]] === SUIT[led]) only = SUIT[led];
  const max = who === me;
  let best = max ? -1e9 : 1e9;
  for (let i = 0; i < n; i++) {
    const c = hand[i];
    if (only >= 0 && SUIT[c] !== only) continue;
    hand[i] = hand[n - 1];
    hand.pop();
    let v: number;
    if (led < 0) v = solve(hands, leader, c, prize, me, alpha, beta);
    else {
      const beat = only >= 0 && c > led;
      const gain = (beat ? who : leader) === me ? prize : -prize;
      v = gain + solve(hands, who, -1, VAL[beat ? c : led], me, alpha - gain, beta - gain);
    }
    hand.push(hand[i]);
    hand[i] = c;
    if (max) {
      if (v > best) best = v;
      if (v > alpha) alpha = v;
    } else {
      if (v < best) best = v;
      if (v < beta) beta = v;
    }
    if (alpha >= beta) break;
  }
  return best;
}

function solved(w: World, first: number, me: number): number {
  const hands = [w.hands[0].slice(), w.hands[1].slice()];
  take(hands[me], hands[me].indexOf(first));
  if (w.led < 0) return solve(hands, me, first, w.prize, me, -1e9, 1e9);
  const beat = wins(w.led, first);
  const gain = beat ? w.prize : -w.prize;
  return gain + solve(hands, me, -1, VAL[beat ? first : w.led], me, -1e9, 1e9);
}

/** For each rank the opponent still holds, the cards it could be. */
function guesses(v: View, me: Seat): number[][] {
  const known = new Set(v.cards.map(num));
  const gone = new Set<number>();
  const voids = new Set<number>();
  const note = (plays: View['trick']) => {
    for (const p of plays) {
      const c = num(p.card);
      known.add(c);
      if (p.seat !== me) gone.add(c % 9);
    }
    if (plays.length === 2 && plays[1].seat !== me) {
      const [a, b] = [num(plays[0].card), num(plays[1].card)];
      if (SUIT[a] !== SUIT[b]) voids.add(SUIT[a]);
    }
  };
  for (const t of v.done) note(t.plays);
  note(v.trick);
  const out: number[][] = [];
  for (let r = 0; r < HAND; r++) {
    if (gone.has(r)) continue;
    const all = [r, r + 9, r + 18].filter((c) => !known.has(c));
    const fit = all.filter((c) => !voids.has(SUIT[c]));
    out.push(fit.length ? fit : all);
  }
  return out;
}

export function choose(v: View, me: Seat, strength: Strength, random: Random): PlayingCard {
  const hand = v.cards.map(num);
  const led = v.trick.length ? num(v.trick[0].card) : -1;
  const same = led < 0 ? [] : hand.filter((c) => SUIT[c] === SUIT[led]);
  const opts = same.length ? same : hand;
  if (opts.length === 1) return card(opts[0]);
  const pick = bestOf(opts, (c) => worth(VAL[c], led, led >= 0 && wins(led, c), v.prize), random)!;
  if (strength === 'easy') return card(random.next() < 0.4 ? random.pick(opts) : pick);

  const pool = guesses(v, me);
  const cost = hand.length * 2 * opts.length;
  const exact = strength === 'hard' && hand.length <= 4;
  const rounds = Math.max(2, Math.min(exact ? 10 : 40, Math.floor(BUDGET[strength] / cost)));
  const found = sample<World, number>({
    moves: opts,
    world: (r) => {
      const theirs = pool.map((g) => r.pick(g));
      return {
        hands: me ? [theirs, hand] : [hand, theirs],
        leader: v.leader,
        led,
        prize: v.prize,
        seed: r.int(1, 2147483646),
      };
    },
    // The rule of thumb breaks near ties.
    playout: (w, c) => (exact ? solved(w, c, me) : playout(w, c, me)) + (c === pick ? 0.2 : 0),
    random,
    nodes: rounds * opts.length,
  });
  return card(found.move ?? pick);
}
