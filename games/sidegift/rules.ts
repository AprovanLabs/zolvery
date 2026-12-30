import {
  deck,
  isCard,
  type PlayingCard,
  RANKS,
  type Random,
  type Result,
  rankValue,
  refuse,
  type Seat,
  type Suit,
  suitOf,
} from 'zolvery';

/** A suit that adds up past this scores nothing. */
export const LIMIT = 15;
export const PER_SUIT = 4;
export const ROUNDS = 2;
/** Suits in the order the table shows them. */
export const ORDER: readonly Suit[] = ['S', 'H', 'C', 'D'];
const PACK = RANKS.slice(0, 9);

export interface Pick {
  seat: Seat;
  /** Place of the card taken. */
  at: number;
  /** Place of the card given away. */
  gift: number;
}

export interface Deal {
  /** The cards as dealt, clockwise. */
  ring: PlayingCard[];
  picks: Pick[];
}

export interface State extends Deal {
  round: number;
  turn: Seat;
  /** Each seat's points in every finished round. */
  banked: number[][];
  /** The round before this one. */
  before: Deal | null;
}

export const suitIndex = (c: PlayingCard) => ORDER.indexOf(suitOf(c));

function dealRing(random: Random): PlayingCard[] {
  return random.shuffle(
    ORDER.flatMap((s) => deck({ ranks: PACK, suits: [s] }, random).slice(0, PER_SUIT)),
  );
}

export function start(random: Random): State {
  return { round: 0, turn: 0, ring: dealRing(random), picks: [], banked: [], before: null };
}

/** Places that still hold a card, clockwise. */
export function left({ ring, picks }: Deal): number[] {
  const gone = new Set(picks.flatMap((p) => [p.at, p.gift]));
  return ring.map((_, i) => i).filter((i) => !gone.has(i));
}

/** The next card clockwise after `at`. */
export function after(open: readonly number[], at: number) {
  return open[(open.indexOf(at) + 1) % open.length];
}

/** What each seat's cards add up to in each suit. */
export function totals({ ring, picks }: Deal): number[][] {
  const out = [ORDER.map(() => 0), ORDER.map(() => 0)];
  for (const p of picks) {
    out[p.seat][suitIndex(ring[p.at])] += rankValue(ring[p.at]);
    out[1 - p.seat][suitIndex(ring[p.gift])] += rankValue(ring[p.gift]);
  }
  return out;
}

export const worth = (total: number) => (total > LIMIT ? 0 : total);
export const points = (sums: readonly number[]) => sums.reduce((a, t) => a + worth(t), 0);
export const over = (d: Deal) => d.picks.length * 2 >= d.ring.length;
export const bankedFor = (s: State, seat: Seat) => s.banked.reduce((a, r) => a + r[seat], 0);

export function take(s: State, seat: Seat, card: unknown, random: Random) {
  const open = left(s);
  const at = isCard(card) ? s.ring.indexOf(card) : -1;
  if (at < 0 || !open.includes(at)) refuse("That card isn't in the ring");
  s.picks = [...s.picks, { seat, at, gift: after(open, at) }];
  s.turn = 1 - seat;
  if (!over(s)) return;
  s.banked = [...s.banked, totals(s).map(points)];
  if (s.round + 1 >= ROUNDS) return;
  s.before = { ring: s.ring, picks: s.picks };
  s.round++;
  s.turn = s.round % 2;
  s.ring = dealRing(random);
  s.picks = [];
}

export function outcome(s: State): Result | null {
  if (s.banked.length < ROUNDS) return null;
  const a = bankedFor(s, 0);
  const b = bankedFor(s, 1);
  return { winners: a === b ? [] : [a > b ? 0 : 1] };
}
