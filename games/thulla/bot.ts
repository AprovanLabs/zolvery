import {
  bestOf,
  deck,
  nextInPlay,
  type PlayingCard,
  type Random,
  rankValue,
  type Seat,
  type Strength,
  SUITS,
  type Suit,
  sample,
  seatsInPlay,
  suitOf,
  trickWinner,
} from 'zolvery';
import { apply, options, type State, type View } from './rules';

const ALL = deck();
const count = (hand: readonly PlayingCard[], suit: string) => {
  let k = 0;
  for (const c of hand) if (c[1] === suit) k++;
  return k;
};

/** The card to throw when out of the suit led: high, and from a short suit. */
function dump(hand: readonly PlayingCard[], list: readonly PlayingCard[]) {
  return bestOf(list, (c) => rankValue(c) - count(hand, c[1]) * 3)!;
}

/** A quick choice. `risk` is how likely a high card of a suit is to be punished. */
function simple(s: State, risk: (suit: Suit) => number): PlayingCard {
  const seat = s.turn;
  const hand = s.hands[seat];
  const list = options(s, hand);
  if (list.length === 1) return list[0];
  const alive = s.hands.length - s.out.length;
  if (!s.trick.length) {
    return bestOf(list, (c) => {
      const r = rankValue(c);
      const k = count(hand, c[1]);
      const danger = risk(suitOf(c));
      // Safe suits are led high. Risky ones are led low.
      return danger < 0.25 ? r + k : danger > 0.6 ? -r - 6 + k : -r + k * 0.5;
    })!;
  }
  const led = s.trick[0].card[1];
  if (list[0][1] !== led) return dump(hand, list);
  if (s.tricks === 0) return bestOf(list, rankValue)!;
  const top = rankValue(trickWinner(s.trick)!.card);
  const after = alive - s.trick.length - 1;
  const danger = after ? risk(led as Suit) : 0;
  const under = list.filter((c) => rankValue(c) < top);
  const over = list.filter((c) => rankValue(c) > top);
  if (!over.length) return bestOf(under, rankValue)!;
  if (!under.length)
    return danger > 0.3 ? bestOf(over, (c) => -rankValue(c))! : bestOf(over, rankValue)!;
  if (hand.length === 1) return under[0];
  return danger > 0.35 ? bestOf(under, rankValue)! : bestOf(over, rankValue)!;
}

/** How likely someone still to play lacks `suit`, from what `seat` can see. */
function guessRisk(s: State, seat: Seat, seen: Set<PlayingCard>) {
  const n = s.hands.length;
  const memo: Record<string, number> = {};
  return (suit: Suit) => {
    if (memo[suit] !== undefined) return memo[suit];
    let unseen = 0;
    for (const c of ALL) if (c[1] === suit && !seen.has(c)) unseen++;
    let held = 0;
    for (const x of seatsInPlay(n, s.out)) if (x !== seat) held += s.hands[x].length;
    const after = s.trick.length ? n - s.out.length - s.trick.length - 1 : n - s.out.length - 1;
    let safe = 1;
    let x = seat;
    for (let i = 0; i < after; i++) {
      x = nextInPlay(x, n, s.out);
      if (s.voids[x].includes(suit)) {
        safe = 0;
        break;
      }
      if (s.known[x].some((c) => c[1] === suit)) continue;
      const k = s.hands[x].length - s.known[x].length;
      const p = held ? Math.min(0.95, unseen / held) : 0;
      safe *= 1 - (1 - p) ** Math.max(0, k);
    }
    memo[suit] = 1 - safe;
    return 1 - safe;
  };
}

function trueRisk(s: State) {
  return (suit: Suit) => {
    const n = s.hands.length;
    const after = s.trick.length ? n - s.out.length - s.trick.length - 1 : n - s.out.length - 1;
    let x = s.turn;
    for (let i = 0; i < after; i++) {
      x = nextInPlay(x, n, s.out);
      if (!s.hands[x].some((c) => c[1] === suit)) return 1;
    }
    return 0;
  };
}

function seenBy(v: View) {
  const seen = new Set<PlayingCard>([...v.cards, ...v.gone]);
  for (const p of v.trick) seen.add(p.card);
  for (const k of v.known) for (const c of k) seen.add(c);
  return seen;
}

function guess(v: View, seat: Seat, seen: Set<PlayingCard>, random: Random): State {
  const { cards, left, ...t } = v;
  const pool = random.shuffle(ALL.filter((c) => !seen.has(c)));
  const hands = left.map((k, i) => (i === seat ? cards.slice() : v.known[i].slice(0, k)));
  // Cards drawn back from the waste are hidden too.
  const short = left.reduce((k, x, i) => k + x - hands[i].length, 0) - pool.length;
  if (short > 0) {
    const held = new Set<PlayingCard>([...cards, ...v.trick.map((p) => p.card), ...v.known.flat()]);
    pool.push(...random.shuffle(v.gone.filter((c) => !held.has(c))).slice(0, short));
  }
  // Seats that lack a suit are filled first.
  const order = hands
    .map((_, i) => i)
    .filter((i) => i !== seat)
    .sort((a, b) => v.voids[b].length - v.voids[a].length);
  for (const i of order) {
    for (let j = pool.length - 1; j >= 0 && hands[i].length < left[i]; j--)
      if (!v.voids[i].includes(pool[j][1] as Suit)) hands[i].push(pool.splice(j, 1)[0]);
  }
  for (const i of order)
    while (hands[i].length < left[i] && pool.length) hands[i].push(pool.pop()!);
  return { ...t, hands, waste: t.gone.slice() };
}

function clone(s: State): State {
  return {
    ...s,
    trick: s.trick.slice(),
    out: s.out.slice(),
    known: s.known.map((k) => k.slice()),
    voids: s.voids.map((k) => k.slice()),
    gone: s.gone.slice(),
    waste: s.waste.slice(),
    hands: s.hands.map((h) => h.slice()),
  };
}

function judge(s: State, seat: Seat): number {
  const place = s.out.indexOf(seat);
  if (place === 0) return 400;
  if (place > 0) return 200 - place * 20;
  if (s.over) return -300;
  const hand = s.hands[seat];
  let other = 0;
  let k = 0;
  s.hands.forEach((h, i) => {
    if (i !== seat && h.length) {
      other += h.length;
      k++;
    }
  });
  let weight = 0;
  for (const c of hand) weight += rankValue(c);
  const suits = SUITS.filter((x) => hand.some((c) => c[1] === x)).length;
  return -hand.length * 12 + (k ? (other / k) * 4 : 0) - weight * 0.4 - suits * 3;
}

/** A few cards worth weighing: the ends of each suit. */
function trimmed(s: State, list: PlayingCard[], plain: PlayingCard) {
  const out = [plain];
  const add = (c: PlayingCard | undefined) => {
    if (c && !out.includes(c)) out.push(c);
  };
  const by = list.slice().sort((a, b) => rankValue(a) - rankValue(b));
  if (!s.trick.length) {
    for (const suit of SUITS) {
      const of = by.filter((c) => c[1] === suit);
      add(of[0]);
      add(of[of.length - 1]);
    }
  } else if (list[0][1] !== s.trick[0].card[1]) {
    for (const suit of SUITS) add(by.filter((c) => c[1] === suit).pop());
  } else {
    const top = rankValue(trickWinner(s.trick)!.card);
    add(by.filter((c) => rankValue(c) < top).pop());
    add(by.find((c) => rankValue(c) > top));
    add(by[by.length - 1]);
  }
  return out;
}

export function choose(v: View, seat: Seat, strength: Strength, random: Random): PlayingCard {
  const list = options(v, v.cards);
  if (list.length === 1) return list[0];
  if (strength === 'easy') {
    if (random.next() < 0.5) return random.pick(list);
    return bestOf(list, rankValue)!;
  }
  const seen = seenBy(v);
  const world = guess(v, seat, seen, random);
  const plain = simple(world, guessRisk(world, seat, seen));
  if (strength === 'medium') return random.next() < 0.15 ? random.pick(list) : plain;

  const tries = trimmed(world, list, plain);
  if (tries.length === 1) return plain;
  return sample<State, PlayingCard>({
    moves: tries,
    random,
    nodes: 48,
    world: (r) => guess(v, seat, seen, r),
    playout: (w, m, r) => {
      const s = clone(w);
      apply(s, m, r);
      const until = s.tricks + 4;
      for (let k = 0; k < 30 && !s.over && !s.out.includes(seat); k++) {
        if (s.tricks >= until && !s.trick.length) break;
        const risk = trueRisk(s);
        apply(
          s,
          simple(s, (x) => risk(x) * 0.8 + 0.1),
          r,
        );
      }
      return judge(s, seat) + (m === plain ? 1 : 0);
    },
  }).move!;
}
