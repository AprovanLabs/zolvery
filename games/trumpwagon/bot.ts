import {
  bestOf,
  type Play,
  type PlayingCard,
  RANKS,
  type Random,
  rankValue,
  type Seat,
  type Strength,
  SUITS,
  sample,
  suitOf,
} from 'zolvery';
import { ahead } from './map';
import { HAND, nextLead, packRanks, stops, type View, wagon } from './rules';

// Cards are numbered suit * 16 + rank so that playouts stay cheap.
const num = (c: PlayingCard) => SUITS.indexOf(suitOf(c)) * 16 + rankValue(c);
const card = (c: number): PlayingCard => `${RANKS[(c & 15) - 2]}${SUITS[c >> 4]}`;
const suit = (c: number) => c >> 4;
const rank = (c: number) => c & 15;
const wins = (c: number, best: number, trump: number) =>
  c >> 4 === best >> 4 ? c > best : c >> 4 === trump;

/** Cards played out per decision. */
const BUDGET = { medium: 240, hard: 1400 };

interface Board {
  seats: number;
  near: number[][];
  suits: number[];
  points: number[];
  low: number;
}

interface World {
  hands: number[][];
  route: number[];
  leader: number;
  trick: number[];
  gain: number[];
  seed: number;
}

let noise = 1;
const jitter = () => {
  noise = (noise * 16807) % 2147483647;
  return noise / 2147483647;
};

/** What holding `hand` is worth when `trump` rules the next trick. */
function edge(b: Board, hand: number[], trump: number): number {
  let e = 0;
  const span = 15 - b.low;
  for (let i = 0; i < hand.length; i++) {
    const c = hand[i];
    const v = (rank(c) - b.low + 1) / span;
    if (suit(c) === trump) e += 0.45 + v * 0.6;
    else if (v > 0.8) e += 0.25;
  }
  return e;
}

function stopWorth(b: Board, hand: number[], route: number[], to: number, left: number): number {
  let w = b.points[to];
  if (left <= 0) return w;
  w += edge(b, hand, b.suits[to]) * 0.9;
  if (left > 1) {
    let most = 0;
    let n = 0;
    for (const j of b.near[to]) {
      if (route.includes(j)) continue;
      n++;
      if (b.points[j] > most) most = b.points[j];
    }
    w += n ? most * 0.15 + Math.min(n, 3) * 0.1 : -0.3;
  }
  return w;
}

function pickStop(b: Board, hand: number[], route: number[], left: number): number {
  const open = ahead(b.near, route);
  let best = open[0];
  let top = -1e9;
  for (const to of open) {
    const w = stopWorth(b, hand, route, to, left);
    if (w > top) {
      top = w;
      best = to;
    }
  }
  return best;
}

/** The stake of the current trick for the holder of `hand`. */
function stake(b: Board, hand: number[], route: number[], left: number): number {
  let top = 0;
  for (const to of ahead(b.near, route)) top = Math.max(top, stopWorth(b, hand, route, to, left));
  return top;
}

function options(hand: number[], trick: number[]): number[] {
  if (!trick.length) return hand;
  const led = suit(trick[0]);
  const same = hand.filter((c) => suit(c) === led);
  return same.length ? same : hand;
}

function bestIn(trick: number[], trump: number): number {
  let k = 0;
  for (let i = 1; i < trick.length; i++) if (wins(trick[i], trick[k], trump)) k = i;
  return k;
}

/** A quick judgment of one card. `after` players still follow. */
function cardWorth(
  b: Board,
  hand: number[],
  c: number,
  trick: number[],
  trump: number,
  prize: number,
  after: number,
  route: number[],
): number {
  const span = 15 - b.low;
  const v = (rank(c) - b.low + 1) / span;
  const s = suit(c);
  // Cards of suits the wagon can reach next are worth keeping.
  let keep = v * 0.8;
  const here = route[route.length - 1];
  for (const j of b.near[here])
    if (b.suits[j] === s && !route.includes(j)) {
      keep += 0.35;
      break;
    }
  const want = prize - 1.6;
  if (!trick.length) {
    if (s === trump) return want * v * 0.9 - keep * 0.6 - 0.2;
    return (v > 0.75 ? v * (0.6 + want * 0.5) : -v * 0.5) - keep * 0.5 + (v < 0.4 ? 0.3 : 0);
  }
  const best = trick[bestIn(trick, trump)];
  if (wins(c, best, trump)) {
    const hold = after === 0 ? 1 : 0.45 + 0.55 * v - (after - 1) * 0.12;
    const cost = after === 0 ? keep * 0.5 : keep * 0.6;
    return (prize * 0.55 + 0.2) * hold - cost + (hand.length === 1 ? 5 : 0);
  }
  return -keep;
}

function quickCard(b: Board, w: World, seat: number, trump: number, prize: number): number {
  const hand = w.hands[seat];
  const opts = options(hand, w.trick);
  if (opts.length === 1) return opts[0];
  const after = b.seats - w.trick.length - 1;
  let best = opts[0];
  let top = -1e9;
  for (const c of opts) {
    const x = cardWorth(b, hand, c, w.trick, trump, prize, after, w.route) + jitter() * 0.4;
    if (x > top) {
      top = x;
      best = c;
    }
  }
  return best;
}

function drop(hand: number[], c: number) {
  const i = hand.indexOf(c);
  hand[i] = hand[hand.length - 1];
  hand.pop();
}

function land(b: Board, w: World, seat: number, to: number) {
  w.route.push(to);
  w.gain[seat] += b.points[to];
  w.leader = nextLead(w.leader, seat, b.seats);
}

function finish(b: Board, w: World, me: number, limit: number): number {
  let played = w.route.length - 1;
  for (let n = 0; played < HAND && n < limit; n++, played++) {
    const trump = b.suits[w.route[played]];
    const left = HAND - played - 1;
    let prize = 0;
    for (const to of ahead(b.near, w.route)) if (b.points[to] > prize) prize = b.points[to];
    while (w.trick.length < b.seats) {
      const seat = (w.leader + w.trick.length) % b.seats;
      const c = quickCard(b, w, seat, trump, prize);
      drop(w.hands[seat], c);
      w.trick.push(c);
    }
    const won = (w.leader + bestIn(w.trick, trump)) % b.seats;
    w.trick = [];
    land(b, w, won, pickStop(b, w.hands[won], w.route, left));
  }
  let other = 0;
  for (let i = 0; i < b.seats; i++) if (i !== me) other += w.gain[i];
  let v = w.gain[me] - other / (b.seats - 1);
  if (played < HAND) v += edge(b, w.hands[me], b.suits[w.route[played]]) * 0.6;
  return v;
}

const copy = (w: World): World => ({
  hands: w.hands.map((h) => h.slice()),
  route: w.route.slice(),
  leader: w.leader,
  trick: w.trick.slice(),
  gain: w.gain.map(() => 0),
  seed: w.seed,
});

function boardOf(v: View): Board {
  const seats = v.scores.length;
  return {
    seats,
    near: v.land.near,
    suits: v.land.suits.map((s) => SUITS.indexOf(s)),
    points: v.land.points,
    low: 15 - packRanks(seats).length,
  };
}

/** Guesses the hidden hands from the cards seen and the suits each seat failed to follow. */
function guesser(v: View, b: Board, me: Seat) {
  const seen = new Set(v.cards.map(num));
  const voids = v.left.map(() => 0);
  const note = (plays: Play[]) => {
    for (const p of plays) {
      const c = num(p.card);
      seen.add(c);
      const led = suit(num(plays[0].card));
      if (suit(c) !== led) voids[p.seat] |= 1 << led;
    }
  };
  for (const t of v.done) note(t.plays);
  note(v.trick);
  const pool: number[] = [];
  for (let s = 0; s < 4; s++)
    for (let r = b.low; r <= 14; r++) if (!seen.has(s * 16 + r)) pool.push(s * 16 + r);
  const mine = v.cards.map(num);
  const trick = v.trick.map((p) => num(p.card));
  return (r: Random): World => {
    const rest = r.shuffle(pool);
    const hands: number[][] = [];
    for (let i = 0; i < b.seats; i++) hands.push(i === me ? mine : []);
    // Seats with known gaps draw first.
    const order = hands.map((_, i) => i).filter((i) => i !== me);
    order.sort((x, y) => (voids[y] ? 1 : 0) - (voids[x] ? 1 : 0));
    for (const i of order) {
      for (let k = rest.length - 1; k >= 0 && hands[i].length < v.left[i]; k--)
        if (!(voids[i] & (1 << suit(rest[k])))) hands[i].push(rest.splice(k, 1)[0]);
      while (hands[i].length < v.left[i]) hands[i].push(rest.pop()!);
    }
    return {
      hands,
      route: v.route,
      leader: v.leader,
      trick,
      gain: v.left.map(() => 0),
      seed: r.int(1, 2147483646),
    };
  };
}

function search(
  v: View,
  b: Board,
  me: Seat,
  moves: number[],
  strength: 'medium' | 'hard',
  random: Random,
  first: (w: World, m: number) => void,
): number {
  const limit = Math.min(HAND - (v.route.length - 1), strength === 'hard' ? 6 : 3);
  const cost = Math.max(1, limit) * b.seats * moves.length;
  const rounds = Math.max(
    strength === 'hard' ? 5 : 2,
    Math.min(30, Math.floor(BUDGET[strength] / cost)),
  );
  return sample<World, number>({
    moves,
    world: guesser(v, b, me),
    playout: (world, m) => {
      const w = copy(world);
      noise = w.seed;
      first(w, m);
      return finish(b, w, me, limit) + (m === moves[0] ? 0.1 : 0);
    },
    random,
    nodes: rounds * moves.length,
  }).move!;
}

/** Medium sometimes moves on instinct, which leaves room for hard above it. */
const hasty = (strength: Strength, random: Random) => strength === 'medium' && random.next() < 0.5;

export function chooseStop(v: View, me: Seat, strength: Strength, random: Random): number {
  const b = boardOf(v);
  const open = stops(v);
  if (open.length === 1) return open[0];
  const hand = v.cards.map(num);
  const left = HAND - v.done.length;
  const worth = (to: number) => stopWorth(b, hand, v.route, to, left);
  if (strength === 'easy') return bestOf(open, (to) => b.points[to] + random.next() * 1.5)!;
  const moves = open.slice().sort((x, y) => worth(y) - worth(x));
  if (hasty(strength, random)) return moves[0];
  return search(v, b, me, moves, strength, random, (w, m) => land(b, w, me, m));
}

export function chooseCard(v: View, me: Seat, strength: Strength, random: Random): PlayingCard {
  const b = boardOf(v);
  const hand = v.cards.map(num);
  const trick = v.trick.map((p) => num(p.card));
  const opts = options(hand, trick);
  if (opts.length === 1) return card(opts[0]);
  const trump = b.suits[wagon(v)];
  const prize = stake(b, hand, v.route, HAND - v.done.length - 1) - 0.8;
  const after = b.seats - trick.length - 1;
  const worth = (c: number) => cardWorth(b, hand, c, trick, trump, prize, after, v.route);
  if (strength === 'easy')
    return card(random.next() < 0.3 ? random.pick(opts) : bestOf(opts, worth, random)!);
  if (hasty(strength, random)) return card(bestOf(opts, worth, random)!);
  const moves = opts
    .slice()
    .sort((x, y) => worth(y) - worth(x))
    .slice(0, 5);
  return card(
    search(v, b, me, moves, strength, random, (w, c) => {
      drop(w.hands[me], c);
      w.trick.push(c);
    }),
  );
}
