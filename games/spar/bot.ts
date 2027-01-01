import {
  type PlayingCard,
  type Random,
  rankValue,
  type Seat,
  type Strength,
  sample,
} from 'zolvery';
import { HAND, legal, PACK, type View } from './rules';

// Cards are numbered suit * 16 + rank so that playouts stay cheap.
const num = (c: PlayingCard) => 'CDHS'.indexOf(c[1]) * 16 + rankValue(c);
const ALL = PACK.map(num);
const CARD = new Map(PACK.map((c) => [num(c), c]));
const pays = (c: number) => ((c & 15) === 6 ? 3 : (c & 15) === 7 ? 2 : 1);

/** Cards played out per decision. */
const BUDGET = { medium: 400, hard: 6000 };

let noise = 1;
const roll = () => {
  noise = (noise * 16807) % 2147483647;
  return noise / 2147483647;
};

/** Index of a sensible card. `best` is -1 on a lead. */
function quick(hand: number[], best: number, last: boolean, jitter: number): number {
  const n = hand.length;
  if (n === 1) return n - 1;
  let follow = false;
  if (best >= 0) for (let i = 0; i < n; i++) if (hand[i] >> 4 === best >> 4) follow = true;
  let pick = 0;
  let top = -1e9;
  for (let i = 0; i < n; i++) {
    const c = hand[i];
    const v = c & 15;
    if (follow && c >> 4 !== best >> 4) continue;
    let w: number;
    if (n === 2) {
      // Fight for the lead into the last trick, or keep the stronger card.
      const keep = hand[1 - i] & 15;
      if (best < 0) w = v;
      else if (follow && c > best) w = 20 + (keep <= 7 ? 3 : 0) - v * 0.1;
      else w = keep;
    } else if (best < 0) {
      // Lead high to draw cards out, but save something for the fourth trick.
      let longer = 0;
      for (let j = 0; j < n; j++) if (hand[j] >> 4 === c >> 4) longer++;
      w = v + longer * 0.8;
    } else if (follow && c > best) w = 12 + (last ? -v * 0.5 : v * 0.3);
    else w = -v + (v <= 7 ? 1.5 : 0);
    w += roll() * jitter;
    if (w > top) {
      top = w;
      pick = i;
    }
  }
  return pick;
}

interface World {
  hands: number[][];
  seed: number;
}

export function choose(v: View, me: Seat, strength: Strength, random: Random): PlayingCard {
  const options = legal(v.cards, v.trick);
  if (options.length === 1) return options[0];
  const moves = options.map(num);
  const n = v.scores.length;
  const mine = v.cards.map(num);
  const left = HAND - v.done.length;
  let best = -1;
  let holder = -1;
  for (const p of v.trick) {
    const c = num(p.card);
    if (best < 0 || (c >> 4 === best >> 4 && c > best)) {
      best = c;
      holder = p.seat;
    }
  }
  const closes = v.trick.length === n - 1;
  noise = random.int(1, 2147483646);
  const guess = mine[quick(mine, best, closes, 0)];
  if (strength === 'easy') return CARD.get(random.next() < 0.5 ? random.pick(moves) : guess)!;
  if (strength === 'medium' && random.next() < 0.25) return CARD.get(guess)!;

  // Whoever threw another suit has none of the suit led.
  const seen = new Set(mine);
  const voids = v.scores.map(() => 0);
  const note = (plays: View['trick']) => {
    const led = plays.length ? num(plays[0].card) >> 4 : 0;
    for (const p of plays) {
      const c = num(p.card);
      seen.add(c);
      if (c >> 4 !== led) voids[p.seat] |= 1 << led;
    }
  };
  for (const t of v.done) note(t.plays);
  note(v.trick);
  const pool = ALL.filter((c) => !seen.has(c));
  const counts = v.scores.map((_, i) => (v.trick.some((p) => p.seat === i) ? left - 1 : left));
  const bits = (m: number) => (m & 1) + ((m >> 1) & 1) + ((m >> 2) & 1) + ((m >> 3) & 1);
  const order = v.scores
    .map((_, i) => i)
    .filter((i) => i !== me)
    .sort((a, b) => bits(voids[b]) - bits(voids[a]));
  const most = strength === 'hard' ? 150 : 15;
  const rounds = Math.max(
    2,
    Math.min(most, Math.floor(BUDGET[strength] / (moves.length * left * n))),
  );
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
          if (!(voids[i] & (1 << (rest[k] >> 4)))) {
            h.push(rest[k]);
            rest[k] = rest[rest.length - 1];
            rest.pop();
            k--;
          }
        while (h.length < counts[i]) h.push(rest.pop()!);
        hands[i] = h;
      }
      return { hands, seed: r.int(1, 2147483646) };
    },
    playout: (w, first) => {
      const hands = w.hands.map((h) => h.slice());
      noise = w.seed;
      let who = me;
      let b = best;
      let lead = holder;
      let count = v.trick.length;
      let c = first;
      hands[me].splice(hands[me].indexOf(first), 1);
      for (;;) {
        if (b < 0 || (c >> 4 === b >> 4 && c > b)) {
          b = c;
          lead = who;
        }
        count++;
        who = (who + 1) % n;
        if (count === n) {
          if (!hands[lead].length) {
            const p = pays(b);
            return (lead === me ? p : -p / (n - 1)) + (first === guess ? 0.02 : 0);
          }
          who = lead;
          b = -1;
          count = 0;
        }
        const hand = hands[who];
        const i = quick(hand, b, count === n - 1, 4);
        c = hand[i];
        hand[i] = hand[hand.length - 1];
        hand.pop();
      }
    },
  });
  return CARD.get(found.move ?? guess)!;
}
