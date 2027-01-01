import {
  type PlayingCard,
  type Random,
  rankValue,
  type Seat,
  type Strength,
  sample,
} from 'zolvery';
import { HAND, legal, top, type View } from './rules';

/** Cards played out per decision. */
const BUDGET = { medium: 300, hard: 6000 };

/**
 * Index of a sensible card in an ascending hand. `high` is 0 on a lead.
 * Strong hands lead high to strip low cards; weak ones shed middling cards.
 */
function quick(hand: number[], high: number, seats: number, roll: number): number {
  const n = hand.length;
  if (n === 1) return 0;
  const strong = seats <= 3 ? 12 : 13;
  if (!high) {
    if (hand[n - 1] >= strong && roll < 0.75) return n - 1;
    if (n === 2) return roll < 0.6 ? 1 : 0;
    // Shed a card from the upper middle.
    return Math.max(1, Math.min(n - 1, Math.floor(n * (0.45 + roll * 0.5))));
  }
  if (hand[n - 1] < high) return 0;
  let i = 0;
  while (hand[i] < high) i++;
  if (i === 0) return n > 2 && roll < 0.3 ? n - 2 : n - 1;
  if (n === 2) return 1;
  // Keep a good low card unless the price of going over is steep.
  if (roll < 0.12) return 0;
  if (hand[n - 1] >= strong && roll > 0.55) return n - 1;
  return i;
}

let noise = 1;
const roll = () => {
  noise = (noise * 16807) % 2147483647;
  return noise / 2147483647;
};

interface World {
  hands: number[][];
  seed: number;
}

export function choose(v: View, me: Seat, strength: Strength, random: Random): PlayingCard {
  const options = legal(v.cards, v.trick);
  const card = new Map<number, PlayingCard>();
  for (const c of options) if (!card.has(rankValue(c))) card.set(rankValue(c), c);
  const moves = [...card.keys()];
  if (moves.length === 1) return options[0];

  const n = v.scores.length;
  const mine = v.cards.map(rankValue);
  const high = top(v.trick);
  let holder = -1;
  let best = 0;
  for (const p of v.trick)
    if (rankValue(p.card) >= best) {
      best = rankValue(p.card);
      holder = p.seat;
    }
  const played = v.trick.length;
  const left = HAND - v.done.length;

  const guess = mine[quick(mine, high, n, strength === 'easy' ? random.next() : 0.65)];
  if (strength === 'easy') return card.get(random.next() < 0.35 ? random.pick(moves) : guess)!;

  // What earlier plays tell: a card given up under the best was that seat's lowest.
  const seen = new Array(15).fill(0);
  const floor = new Array(n).fill(2);
  for (const c of mine) seen[c]++;
  const note = (plays: View['trick']) => {
    let h = 0;
    for (const p of plays) {
      const c = rankValue(p.card);
      seen[c]++;
      if (c < h) floor[p.seat] = Math.max(floor[p.seat], c);
      else h = c;
    }
  };
  for (const t of v.done) note(t.plays);
  note(v.trick);
  const pool: number[] = [];
  for (let c = 2; c <= 14; c++) for (let k = seen[c]; k < 4; k++) pool.push(c);
  const counts = v.scores.map((_, i) => (v.trick.some((p) => p.seat === i) ? left - 1 : left));
  const order = v.scores
    .map((_, i) => i)
    .filter((i) => i !== me)
    .sort((a, b) => floor[b] - floor[a]);

  const cost = moves.length * left * n;
  const most = strength === 'hard' ? 120 : 12;
  const rounds = Math.max(2, Math.min(most, Math.floor(BUDGET[strength] / cost)));
  const found = sample<World, number>({
    moves,
    random,
    nodes: rounds * moves.length,
    world: (r) => {
      const rest = r.shuffle(pool);
      const hands: number[][] = [];
      hands[me] = mine;
      for (const i of order) {
        const h: number[] = [];
        for (let k = 0; k < rest.length && h.length < counts[i]; k++)
          if (rest[k] >= floor[i]) {
            h.push(rest[k]);
            rest[k] = rest[rest.length - 1];
            rest.pop();
            k--;
          }
        while (h.length < counts[i]) h.push(rest.pop()!);
        hands[i] = h.sort((a, b) => a - b);
      }
      return { hands, seed: r.int(1, 2147483646) };
    },
    playout: (w, first) => {
      const hands = w.hands.map((h) => h.slice());
      noise = w.seed;
      let who = me;
      let h = high;
      let lead = holder;
      let count = played;
      let c = first;
      hands[me].splice(hands[me].indexOf(first), 1);
      for (;;) {
        if (c >= h) {
          h = c;
          lead = who;
        }
        count++;
        who = (who + 1) % n;
        if (count === n) {
          if (!hands[lead].length) {
            const loss = lead === me ? h : -h / (n - 1);
            return -loss + (first === guess ? 0.15 : 0);
          }
          who = lead;
          h = 0;
          count = 0;
        }
        const hand = hands[who];
        c = hand.splice(quick(hand, h, n, roll()), 1)[0];
      }
    },
  });
  return card.get(found.move ?? guess)!;
}
