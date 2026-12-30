// Bots read only their own seat's view. Hidden cards are guessed from the cards still unseen.
import {
  bestOf,
  budget,
  type Play,
  type PlayingCard,
  type Random,
  rankValue,
  type Seat,
  type Strength,
  SUITS,
  type Suit,
  sample,
} from 'zolvery';
import { changes, HAND, legal, nextSeat, PACK, RULES, SEATS, trumpsIn, type View } from './table';

/** Most imagined hands played out for one decision. */
export const PLAYOUTS = 48;

const KING = 13;
const ACE = 14;

/** Lookup tables for one trump, built from the kit's euchre rules. */
interface Book {
  trump: Suit;
  suit: Record<string, Suit>;
  power: Record<string, number>;
  /** Power with trump above everything else. */
  worth: Record<string, number>;
  /** Each suit's cards, strongest first. */
  order: Record<Suit, PlayingCard[]>;
}

const books: Partial<Record<Suit, Book>> = {};

function book(trump: Suit): Book {
  let b = books[trump];
  if (b) return b;
  const r = RULES[trump];
  b = { trump, suit: {}, power: {}, worth: {}, order: { C: [], D: [], H: [], S: [] } };
  for (const c of PACK) {
    const s = r.suit(c);
    b.suit[c] = s;
    b.power[c] = r.power(c);
    b.worth[c] = r.power(c) + (s === trump ? 100 : 0);
    b.order[s].push(c);
  }
  for (const s of SUITS) b.order[s].sort((x, y) => r.power(y) - r.power(x));
  books[trump] = b;
  return b;
}

const TRUMP_VALUE: Record<number, number> = {
  16: 1,
  15: 0.9,
  14: 0.8,
  13: 0.65,
  12: 0.55,
  10: 0.5,
  9: 0.45,
  8: 0.45,
};

/** Roughly how many tricks a hand takes with `trump` named. */
export function estimate(cards: readonly PlayingCard[], trump: Suit): number {
  const b = book(trump);
  let sum = 0;
  let trumps = 0;
  const held: Record<string, number> = { C: 0, D: 0, H: 0, S: 0 };
  for (const c of cards) {
    const s = b.suit[c];
    held[s]++;
    const p = b.power[c];
    if (s === trump) {
      trumps++;
      sum += TRUMP_VALUE[p];
    } else if (p === ACE) sum += 0.55;
    else if (p === KING) sum += 0.25;
  }
  if (trumps >= 3) {
    sum += 0.3 * (trumps - 2);
    for (const s of SUITS) if (!held[s]) sum += 0.15;
  }
  return Math.min(HAND, sum);
}

export const bestSuit = (cards: readonly PlayingCard[]) =>
  bestOf(SUITS, (s) => estimate(cards, s))!;

type Seen = Record<string, boolean>;

/** The play winning a trick. The same answer as `trickWinner`, read from the tables. */
function leader({ suit, worth, trump }: Book, trick: readonly Play[]): Play {
  let best = trick[0];
  for (let i = 1; i < trick.length; i++) {
    const c = trick[i].card;
    const o = best.card;
    if (suit[c] === suit[o] ? worth[c] > worth[o] : suit[c] === trump) best = trick[i];
  }
  return best;
}

/** A sensible card from the trick in front of it. `seen` holds cards already played. */
function instinct(
  b: Book,
  cards: readonly PlayingCard[],
  trick: readonly Play[],
  bidder: boolean,
  seen: Seen | null,
): PlayingCard {
  const { suit, worth, trump } = b;
  if (cards.length === 1) return cards[0];
  let must: Suit | null = null;
  if (trick.length) {
    const led = suit[trick[0].card];
    for (const c of cards) if (suit[c] === led) must = led;
  }

  let low = cards[0];
  let high = cards[0];
  let count = 0;
  for (const c of cards) {
    if (must && suit[c] !== must) continue;
    if (!count++ || worth[c] < worth[low]) low = c;
    if (count === 1 || worth[c] > worth[high]) high = c;
  }
  if (count === 1) return low;
  const isTop = (c: PlayingCard) => {
    for (const o of b.order[suit[c]]) {
      if (o === c) return true;
      if (!seen?.[o] && !cards.includes(o)) return false;
    }
    return true;
  };

  if (!trick.length) {
    let trumps = 0;
    let sure: PlayingCard | null = null;
    for (const c of cards) {
      if (suit[c] === trump) trumps++;
      else if (!sure && isTop(c)) sure = c;
    }
    if (trumps === cards.length) return bidder ? high : low;
    if (bidder && trumps >= 2 && (isTop(high) || (trumps >= 3 && !sure))) return high;
    return sure ?? low;
  }

  const best = leader(b, trick).card;
  let cheap: PlayingCard | null = null;
  let dear: PlayingCard | null = null;
  for (const c of cards) {
    if (must && suit[c] !== must) continue;
    const wins = suit[c] === suit[best] ? worth[c] > worth[best] : suit[c] === trump;
    if (!wins) continue;
    if (!cheap || worth[c] < worth[cheap]) cheap = c;
    if (!dear || worth[c] > worth[dear]) dear = c;
  }
  if (!cheap || !dear) return low;
  if (trick.length === SEATS - 1) return cheap;
  if (suit[cheap] === trump) return isTop(cheap) || trick.length === SEATS - 2 ? cheap : dear;
  if (isTop(dear)) return dear;
  // Second to play, a middling card rarely holds.
  return trick.length === 1 && worth[dear] < KING ? low : dear;
}

interface World {
  hands: PlayingCard[][];
  trick: Play[];
  turn: Seat;
  tricks: number[];
  seen: Seen;
}

const copy = (w: World): World => ({
  hands: w.hands.map((h) => h.slice()),
  trick: w.trick.slice(),
  turn: w.turn,
  tricks: w.tricks.slice(),
  seen: { ...w.seen },
});

function step(b: Book, w: World, card: PlayingCard) {
  const hand = w.hands[w.turn];
  hand.splice(hand.indexOf(card), 1);
  w.seen[card] = true;
  w.trick.push({ seat: w.turn, card });
  if (w.trick.length < SEATS) {
    w.turn = nextSeat(w.turn);
    return;
  }
  w.turn = leader(b, w.trick).seat;
  w.tricks[w.turn]++;
  w.trick = [];
}

function finish(b: Book, w: World, bidder: Seat): number[] {
  while (w.hands[w.turn].length)
    step(b, w, instinct(b, w.hands[w.turn], w.trick, w.turn === bidder, w.seen));
  return w.tricks;
}

/** Higher is better: points taken off my score, less a share of my rivals' gains. */
function gain(tricks: number[], me: Seat, bidder: Seat, bid: number) {
  const ch = changes(tricks, bidder, bid);
  let others = 0;
  for (let i = 0; i < SEATS; i++) if (i !== me) others += ch[i];
  return others / 6 - ch[me];
}

function guesser(v: View, me: Seat, b: Book) {
  const seen: Seen = {};
  const lacks: Record<string, boolean>[] = [{}, {}, {}, {}];
  v.history.forEach((p, i) => {
    seen[p.card] = true;
    const led = b.suit[v.history[i - (i % SEATS)].card];
    if (b.suit[p.card] !== led) lacks[p.seat][led] = true;
  });
  const unseen = PACK.filter((c) => !seen[c] && !v.cards.includes(c));
  // Seats with the most known gaps are dealt first.
  const order = [0, 1, 2, 3]
    .filter((s) => s !== me)
    .sort((x, y) => Object.keys(lacks[y]).length - Object.keys(lacks[x]).length);

  return (random: Random): World => {
    const pool = random.shuffle(unseen);
    const hands: PlayingCard[][] = [[], [], [], []];
    hands[me] = v.cards.slice();
    for (const s of order) {
      for (let i = 0; i < pool.length && hands[s].length < v.held[s]; i++) {
        if (lacks[s][b.suit[pool[i]]]) continue;
        hands[s].push(pool[i]);
        pool.splice(i--, 1);
      }
      while (hands[s].length < v.held[s]) hands[s].push(pool.pop()!);
    }
    return { hands, trick: v.trick, turn: me, tricks: v.tricks, seen };
  };
}

/** The share of imagined deals in which this hand, naming trump, takes each number of tricks. */
function forecast(cards: readonly PlayingCard[], trump: Suit, rounds: number, random: Random) {
  const b = book(trump);
  const unseen = PACK.filter((c) => !cards.includes(c));
  const tally = [0, 0, 0, 0, 0, 0];
  const work = budget(rounds);
  while (work.spend()) {
    const pool = random.shuffle(unseen);
    const hands = [cards.slice()];
    for (let i = 0; i < SEATS - 1; i++) hands.push(pool.slice(i * HAND, (i + 1) * HAND));
    const w = { hands, trick: [], turn: 0, tricks: [0, 0, 0, 0], seen: {} };
    tally[finish(b, w, 0)[0]]++;
  }
  return tally.map((n) => n / rounds);
}

/** Points a bid is expected to take off the score. */
const payoff = (odds: number[], bid: number) =>
  odds.reduce((sum, p, t) => sum + p * (t >= bid ? bid : -bid), 0);

const highs = (cards: readonly PlayingCard[]) => cards.filter((c) => rankValue(c) >= KING).length;

/** A bid, or 0 to pass. */
export function chooseBid(v: View, strength: Strength, random: Random): number {
  const suit = bestSuit(v.cards);
  const trumps = trumpsIn(v.cards, suit);
  const e = estimate(v.cards, suit);
  let want = 0;
  if (strength === 'easy') {
    if (trumps >= 3 && highs(v.cards) >= 1) want = Math.round(e + random.next() - 0.3);
  } else if (strength === 'medium') {
    if (trumps >= 2 && highs(v.cards) >= 1) want = Math.floor(e + 0.2);
  } else if (trumps >= 2 && e >= 1.8 && v.bid < HAND) {
    const odds = forecast(v.cards, suit, 24, random);
    // Passing is worth about this much with the same hand.
    let best = Math.max(0.5, e * 0.45);
    for (let n = Math.max(2, v.bid + 1); n <= HAND; n++) {
      const x = payoff(odds, n);
      if (x > best) {
        best = x;
        want = n;
      }
    }
  }
  want = Math.min(HAND, want);
  return want > v.bid ? want : 0;
}

/** Whether to trade a weak hand for the widow, which nobody has seen. */
export function wantsWidow(v: View, strength: Strength): boolean {
  if (v.swapped || strength === 'easy') return false;
  const e = estimate(v.cards, bestSuit(v.cards));
  return e < (strength === 'hard' ? 1.8 : 1.4);
}

export function chooseTrump(v: View, strength: Strength, random: Random): Suit {
  const suit = bestSuit(v.cards);
  if (strength !== 'hard') return suit;
  const e = estimate(v.cards, suit);
  const near = SUITS.filter((s) => s === suit || estimate(v.cards, s) > e - 0.5);
  if (near.length === 1) return suit;
  const rounds = Math.floor(PLAYOUTS / near.length);
  const odds = near.map((s) => payoff(forecast(v.cards, s, rounds, random), v.bid));
  return bestOf(near, (s) => odds[near.indexOf(s)])!;
}

export function chooseCard(v: View, me: Seat, strength: Strength, random: Random): PlayingCard {
  const trump = v.trump!;
  const bidder = v.bidder!;
  const b = book(trump);
  const options = legal(v.cards, v.trick, trump);
  if (options.length === 1) return options[0];
  if (strength === 'easy')
    return random.next() < 0.5
      ? random.pick(options)
      : instinct(b, v.cards, v.trick, me === bidder, null);
  if (strength === 'medium') {
    const seen: Seen = {};
    for (const p of v.history) seen[p.card] = true;
    return instinct(b, v.cards, v.trick, me === bidder, seen);
  }
  return sample({
    // Cheapest first, so ties spend the weaker card.
    moves: options.slice().sort((x, y) => b.worth[x] - b.worth[y]),
    world: guesser(v, me, b),
    playout: (world, card) => {
      const w = copy(world);
      step(b, w, card);
      return gain(finish(b, w, bidder), me, bidder, v.bid);
    },
    random,
    nodes: PLAYOUTS,
  }).move!;
}
