import { bestOf, deal, type Random, type Strength, sample, shuffle } from 'zolvery';
import {
  type Cloth,
  clothOf,
  gain,
  HAND,
  isLoom,
  kindOf,
  nextSeat,
  PICKS,
  roundOf,
  supply,
  threadOf,
  total,
  type View,
  type Weave,
} from './rules';

/** Playouts the hard bot tries per pick. */
const NODES = 120;

/** Cards as numbers for quick playouts: kind * 4 + thread, with 0 for a loom. */
const code = (c: Weave) => kindOf(c) * 4 + threadOf(c);
const put = (cloth: Cloth, c: number) => {
  const t = c & 3;
  if (t) cloth[c >> 2] += t;
  else cloth[(c >> 2) + 3]++;
};

/** Expected thread and looms of one kind per pick still to come. */
const THREAD = 0.9;
const LOOMS = 0.12;

/** What one more card is worth to a cloth, counting the thread and looms still expected. */
function worth(cloth: Cloth, c: number, thread: number, looms: number) {
  const k = c >> 2;
  const t = c & 3;
  return t ? t * (cloth[k + 3] + looms) : cloth[k] + thread;
}

/** The index of the card a player in a playout takes. `deny` weighs what the next player loses. */
function planned(cloth: Cloth, next: Cloth, hand: number[], left: number, deny: number) {
  const thread = left * THREAD;
  const looms = left * LOOMS;
  let best = 0;
  let top = -1;
  for (let i = 0; i < hand.length; i++) {
    const c = hand[i];
    const w = worth(cloth, c, thread, looms) + deny * worth(next, c, thread, looms);
    if (w > top) {
      top = w;
      best = i;
    }
  }
  return best;
}

/** The cards of this round that nobody has kept and this seat can't see. */
function unseen(v: View, round: number): number[] {
  const n = v.kept.length;
  const seen: Weave[] = v.hand.slice();
  for (const k of v.kept) seen.push(...k.slice(round * HAND));
  for (let first = 0; first < 3; first++) {
    const rest = supply(n, round, first);
    let fits = true;
    for (const c of seen) {
      const i = rest.indexOf(c);
      if (i < 0) {
        fits = false;
        break;
      }
      rest.splice(i, 1);
    }
    if (fits) return rest.map(code);
  }
  return [];
}

export function choose(v: View, seat: number, strength: Strength, random: Random): Weave {
  const { hand } = v;
  if (hand.length === 1) return hand[0];
  const n = v.kept.length;
  const done = v.kept[0].length;
  const left = PICKS - done - 1;
  const round = roundOf(done);
  const cloths = v.kept.map(clothOf);
  const mine = cloths[seat];
  const next = cloths[nextSeat(seat, n, round)];

  if (strength === 'easy') {
    if (random.next() < 0.3) return random.pick(hand);
    return bestOf(hand, (c) => gain(mine, c) + (isLoom(c) ? 0.5 : threadOf(c) * 0.1), random)!;
  }
  if (strength === 'medium') {
    const half = (cloth: Cloth, c: Weave) => worth(cloth, code(c), left * 0.45, left * 0.06);
    return bestOf(hand, (c) => half(mine, c) + 0.15 * half(next, c) + random.next() * 1.5, random)!;
  }

  const options = hand.filter((c, i) => hand[i - 1] !== c);
  if (options.length === 1) return options[0];
  const own = hand.map(code);
  const rest = unseen(v, round);
  const second = round ? [] : supply(n, 1).map(code);

  const world = (r: Random) => {
    const others = deal(shuffle(rest, r), n - 1, hand.length).hands;
    others.splice(seat, 0, own);
    return { hands: others, later: round ? [] : deal(shuffle(second, r), n, HAND).hands };
  };

  const playout = (w: { hands: number[][]; later: number[][] }, card: Weave) => {
    const cs = cloths.map((c) => c.slice());
    let hands = w.hands.map((h) => h.slice());
    const first = own.indexOf(code(card));
    let way = round ? 1 : n - 1;
    let shift = 0;
    for (let at = done; at < PICKS; at++) {
      if (at === HAND && done < HAND) {
        hands = w.later.map((h) => h.slice());
        way = 1;
        shift = 0;
      }
      const remain = PICKS - at - 1;
      for (let i = 0; i < n; i++) {
        const h = hands[(i + shift) % n];
        let j = 0;
        if (h.length > 1) {
          if (at === done && i === seat) j = first;
          else {
            const to = (i + n - way) % n;
            j = planned(cs[i], cs[to], h, remain, i === seat || (at + i) & 1 ? 0.3 : 0);
          }
        }
        put(cs[i], h[j]);
        h[j] = h[h.length - 1];
        h.pop();
      }
      // Hands move one seat on, so each seat takes the hand before it.
      shift += way;
    }
    let rival = 0;
    for (let i = 0; i < n; i++) if (i !== seat) rival = Math.max(rival, total(cs[i]));
    return total(cs[seat]) - 0.7 * rival;
  };

  return sample({ moves: options, world, playout, random, nodes: NODES }).move!;
}
