import {
  aceLow,
  bestOf,
  deal,
  deck,
  isCard,
  type PlayingCard,
  type Random,
  type Rank,
  type Result,
  refuse,
  type Seat,
  type Strength,
  sortByRank,
} from 'zolvery';

export const MOST = 4;
/** Turns each player gets before the fewest cards wins. */
export const LAPS = 15;
/** Aces through sevens, so each player meets every rank at any table size. */
const RANKS: Rank[] = ['A', '2', '3', '4', '5', '6', '7'];

export interface Claim {
  seat: Seat;
  count: number;
  rank: Rank;
}

export interface Doubt {
  claim: Claim;
  by: Seat;
  cards: PlayingCard[];
  lied: boolean;
  taker: Seat;
  took: number;
}

interface Table {
  ranks: Rank[];
  /** Index into `ranks` of the rank to claim next. */
  at: number;
  turn: Seat;
  /** Claims made so far. */
  turns: number;
  /** The claim that may still be doubted. */
  claim: Claim | null;
  /** Seats that let a final claim stand. */
  trusted: Seat[];
  /** How many of each rank were claimed in the pile. */
  claimed: Record<string, number>;
  doubt: Doubt | null;
  /** The turn on which the latest doubt came. */
  doubted: number;
  /** Cards everyone saw each seat pick up and hasn't seen leave. */
  known: PlayingCard[][];
  over: boolean;
  winners: Seat[];
}

export interface State extends Table {
  hands: PlayingCard[][];
  /** Face-down cards, oldest first. */
  pile: PlayingCard[];
  /** For each seat, the cards it put in the pile. */
  buried: PlayingCard[][];
}

export interface View extends Table {
  cards: PlayingCard[];
  left: number[];
  pile: number;
  mine: PlayingCard[];
}

export const limit = (seats: number) => seats * LAPS;
const sort = (cards: readonly PlayingCard[]) => sortByRank(cards, { low: true, power: aceLow });

export function start(seats: number, random: Random): State {
  const ranks = RANKS.slice();
  const pack = deck({ ranks }, random);
  const hands = deal(pack, seats, Math.ceil(pack.length / seats)).hands.map(sort);
  return {
    ranks,
    at: 0,
    turn: 0,
    turns: 0,
    claim: null,
    trusted: [],
    claimed: {},
    doubt: null,
    doubted: -1,
    known: hands.map(() => []),
    over: false,
    winners: [],
    hands,
    pile: [],
    buried: hands.map(() => []),
  };
}

/** Whether the latest claim emptied its player's hand. */
export const isFinal = (claim: Claim | null, left: readonly number[]) =>
  !!claim && left[claim.seat] === 0;

/** Whether the latest claim must be doubted or let stand before play goes on. */
export const closing = (t: Pick<Table, 'claim' | 'turns'>, left: readonly number[]) =>
  !!t.claim && (isFinal(t.claim, left) || t.turns >= limit(left.length));

export function acting(s: State): Seat[] {
  const left = s.hands.map((h) => h.length);
  if (isFinal(s.claim, left))
    return s.hands.flatMap((_, i) => (i === s.claim!.seat || s.trusted.includes(i) ? [] : [i]));
  return [s.turn];
}
const closes = (s: State) =>
  closing(
    s,
    s.hands.map((h) => h.length),
  );

function finish(s: State, winners: Seat[]) {
  s.over = true;
  s.winners = winners.length === s.hands.length ? [] : winners;
}

function settle(s: State) {
  s.claim = null;
  s.trusted = [];
  if (s.turns < limit(s.hands.length)) return;
  const least = Math.min(...s.hands.map((h) => h.length));
  finish(
    s,
    s.hands.flatMap((h, i) => (h.length === least ? [i] : [])),
  );
}

export function lay(s: State, seat: Seat, cards: unknown) {
  if (closes(s)) refuse('Doubt that last play or let it stand');
  if (seat !== s.turn) refuse("It isn't your turn");
  const hand = s.hands[seat];
  if (!Array.isArray(cards) || cards.length < 1 || cards.length > MOST)
    refuse('Play one to four cards');
  cards.forEach((c, i) => {
    if (!isCard(c) || !hand.includes(c) || cards.indexOf(c) !== i)
      refuse("That card isn't in your hand");
  });
  const rank = s.ranks[s.at];
  s.hands[seat] = hand.filter((c) => !cards.includes(c));
  s.pile = s.pile.concat(cards);
  s.buried[seat] = s.buried[seat].concat(cards);
  s.claim = { seat, count: cards.length, rank };
  s.claimed[rank] = (s.claimed[rank] ?? 0) + cards.length;
  s.trusted = [];
  s.turns++;
  s.at = (s.at + 1) % s.ranks.length;
  s.turn = (seat + 1) % s.hands.length;
  // Others can't tell which cards left, so they forget what was claimed.
  let gone = cards.length;
  s.known[seat] = s.known[seat].filter((c) => !(c[0] === rank && gone-- > 0));
  s.known[seat] = s.known[seat].slice(0, s.hands[seat].length);
}

export function doubt(s: State, seat: Seat, turn: unknown) {
  const claim = s.claim;
  if (!claim || turn !== s.turns) refuse('That play can no longer be doubted');
  if (!acting(s).includes(seat)) refuse("You can't doubt that play");
  const cards = s.pile.slice(-claim.count);
  const lied = cards.some((c) => c[0] !== claim.rank);
  const taker = lied ? claim.seat : seat;
  s.doubt = { claim, by: seat, cards, lied, taker, took: s.pile.length };
  s.doubted = s.turns;
  s.hands[taker] = sort(s.hands[taker].concat(s.pile));
  s.known[taker] = s.known[taker].concat(cards);
  s.pile = [];
  s.buried = s.hands.map(() => []);
  s.claimed = {};
  if (!lied && !s.hands[claim.seat].length) {
    s.claim = null;
    finish(s, [claim.seat]);
    return;
  }
  settle(s);
}

export function trust(s: State, seat: Seat) {
  const claim = s.claim;
  if (!claim || !closes(s)) refuse('Play cards to let that stand');
  if (!acting(s).includes(seat)) refuse('You already let it stand');
  if (s.hands[claim.seat].length) {
    settle(s);
    return;
  }
  s.trusted.push(seat);
  if (!acting(s).length) {
    s.claim = null;
    finish(s, [claim.seat]);
  }
}

export const outcome = (s: State): Result | null => (s.over ? { winners: s.winners } : null);

export function see({ hands, pile, buried, ...t }: State, seat: Seat | null): View {
  return {
    ...t,
    cards: seat === null ? [] : hands[seat],
    left: hands.map((h) => h.length),
    pile: pile.length,
    mine: seat === null ? [] : buried[seat],
  };
}

const countOf = (cards: readonly PlayingCard[], rank: string) =>
  cards.filter((c) => c[0] === rank).length;

/** How likely a claim is false, as one seat sees it. */
export function suspicion(v: View, me: Seat, strength: Strength): number {
  const c = v.claim!;
  let seen = countOf(v.cards, c.rank);
  if (strength !== 'easy') {
    seen += countOf(v.mine, c.rank);
    v.known.forEach((k, i) => {
      if (i !== me && i !== c.seat) seen += countOf(k, c.rank);
    });
  }
  if (seen + c.count > 4) return 1;
  const sure = countOf(v.known[c.seat], c.rank);
  if (strength !== 'easy' && sure >= c.count) return 0;
  const held = v.left[c.seat] + c.count;
  const unseen = v.ranks.length * 4 - v.cards.length - v.mine.length;
  const share = Math.min(1, held / Math.max(1, unseen));
  const free = 4 - seen;
  // Chance the claimer held enough of the free cards.
  let p = [1, 0, 0, 0, 0];
  for (let i = 0; i < free; i++) {
    const q = [0, 0, 0, 0, 0];
    for (let k = 0; k <= 4; k++) {
      q[k] += p[k] * (1 - share);
      if (k < 4) q[k + 1] += p[k] * share;
    }
    p = q;
  }
  let enough = 0;
  for (let k = c.count; k <= 4; k++) enough += p[k];
  // Most players who hold the rank tell the truth, and most bluffs are a single card.
  const honest = enough * [0, 0.7, 0.6, 0.8, 1][c.count];
  const fake = (1 - enough) * [0, 0.35, 0.15, 0.08, 0.08][c.count] + 0.03;
  let lie = fake / (fake + honest);
  if (strength === 'hard' && (v.claimed[c.rank] ?? 0) + countOf(v.cards, c.rank) > 4) lie += 0.2;
  return Math.min(0.97, lie);
}

export function wantsDoubt(v: View, me: Seat, strength: Strength, random: Random): boolean {
  if (!v.claim) return false;
  const lie = suspicion(v, me, strength);
  if (lie >= 1) return strength !== 'easy' || random.next() < 0.7;
  if (isFinal(v.claim, v.left)) return random.next() < (lie > 0.1 ? 0.55 : 0.1);
  if (lie === 0) return false;
  const noise = strength === 'easy' ? 0.5 : 0.3;
  const bar = 0.6 + Math.min(0.15, v.pile / 100) - (v.left[v.claim.seat] <= 2 ? 0.15 : 0);
  return lie + (random.next() - 0.5) * noise > bar;
}

export function chooseCards(v: View, strength: Strength, random: Random): PlayingCard[] {
  const n = v.ranks.length;
  const seats = v.left.length;
  const rank = v.ranks[v.at];
  const honest = v.cards.filter((c) => c[0] === rank);
  const rest = v.cards.filter((c) => c[0] !== rank);
  // Turns until this seat claims a rank again.
  const wait = (c: PlayingCard) => {
    for (let k = 1; k <= n; k++) if (v.ranks[(v.at + k * seats) % n] === c[0]) return k;
    return n;
  };
  const spare = () =>
    strength === 'easy'
      ? random.pick(rest)
      : bestOf(rest, (c) => wait(c) + countOf(v.cards, c[0]) * 0.3, random)!;
  if (honest.length) {
    const out = honest.slice(0, MOST);
    const bluff = strength === 'hard' ? 0.15 : 0.1;
    if (rest.length && out.length < 3 && random.next() < bluff) out.push(spare());
    return out;
  }
  const first = spare();
  const out = [first];
  const more = rest.filter((c) => c !== first);
  if (more.length && random.next() < (v.pile > 8 ? 0.1 : 0.25))
    out.push(bestOf(more, wait, random)!);
  return out;
}
