import {
  awaitingVotes,
  type Ballot,
  castVote,
  deal,
  hasVoted,
  privateVotes,
  type Random,
  type Result,
  refuse,
  type Seat,
  seatOrder,
  shuffle,
  votesBySeat,
  without,
} from 'zolvery';

export const KINDS = ['W', 'L', 'S'] as const;
export const KIND_NAMES = ['Wool', 'Linen', 'Silk'];
export const HAND = 6;
export const ROUNDS = 2;
export const PICKS = HAND * ROUNDS;

/** A kind's letter, then the thread on a spool or `X` for a loom. */
export type Weave = string;

export const kindOf = (c: Weave) => 'WLS'.indexOf(c[0]);
export const isLoom = (c: Weave) => c[1] === 'X';
export const threadOf = (c: Weave) => (isLoom(c) ? 0 : Number(c[1]));
export const spool = (kind: number, thread: number): Weave => `${KINDS[kind]}${thread}`;
export const loom = (kind: number): Weave => `${KINDS[kind]}X`;

/** `2 wool` or `a wool loom`. */
export const describe = (c: Weave) => {
  const kind = KIND_NAMES[kindOf(c)].toLowerCase();
  return isLoom(c) ? `a ${kind} loom` : `${threadOf(c)} ${kind}`;
};

/** Thread of each kind, then looms of each kind. */
export type Cloth = number[];

export const clothOf = (cards: readonly Weave[]): Cloth => {
  const out = [0, 0, 0, 0, 0, 0];
  for (const c of cards) weave(out, c);
  return out;
};

/** Adds a card to a cloth in place. */
export function weave(cloth: Cloth, c: Weave) {
  const k = kindOf(c);
  if (isLoom(c)) cloth[k + 3]++;
  else cloth[k] += threadOf(c);
}

export const points = (cloth: Cloth, k: number) => cloth[k] * cloth[k + 3];
export const total = (cloth: Cloth) => points(cloth, 0) + points(cloth, 1) + points(cloth, 2);
export const scores = (kept: readonly (readonly Weave[])[]) => kept.map((c) => total(clothOf(c)));

/** What a card adds to a cloth's score right now. */
export const gain = (cloth: Cloth, c: Weave) =>
  isLoom(c) ? cloth[kindOf(c)] : threadOf(c) * cloth[kindOf(c) + 3];

/**
 * Every card of a round, unshuffled. Each player brings one loom in the first
 * round and two in the second, and spools fill the rest. Kinds and sizes are
 * spread evenly, starting from kind `first`.
 */
export function supply(seats: number, round: number, first = 0): Weave[] {
  const looms = seats * (round + 1);
  const out: Weave[] = [];
  for (let i = 0; i < looms; i++) out.push(loom((first + i) % 3));
  for (let i = 0; i < seats * HAND - looms; i++) {
    const big = ((i % 3) + Math.floor(i / 3)) % 2;
    out.push(spool((first + looms + i) % 3, round + 1 + big));
  }
  return out;
}

const rank = (c: Weave) => kindOf(c) * 10 + (isLoom(c) ? 0 : 9 - threadOf(c));
export const sorted = (cards: readonly Weave[]) => cards.slice().sort((a, b) => rank(a) - rank(b));

export const roundOf = (done: number) => Math.min(ROUNDS - 1, Math.floor(done / HAND));
/** The seat that receives `seat`'s hand. The second round passes the other way. */
export const nextSeat = (seat: Seat, seats: number, round: number): Seat =>
  (seat + (round ? seats - 1 : 1)) % seats;

export interface State {
  hands: Weave[][];
  /** Cards each seat has kept, in order. */
  kept: Weave[][];
  picks: Ballot<Weave>[];
}

export interface View {
  /** This seat's hand, empty for spectators. */
  hand: Weave[];
  kept: Weave[][];
  mine: Weave | null;
  ready: boolean[];
}

const dealRound = (seats: number, round: number, random: Random) =>
  deal(shuffle(supply(seats, round, random.int(0, 2)), random), seats, HAND).hands.map(sorted);

export const start = (seats: number, random: Random): State => ({
  hands: dealRound(seats, 0, random),
  kept: seatOrder(seats).map(() => []),
  picks: [],
});

export const over = (s: { kept: Weave[][] }) => s.kept[0].length >= PICKS;

export const acting = (s: State): Seat[] =>
  over(s) ? [] : awaitingVotes(s.picks, seatOrder(s.kept.length));

export function keep(s: State, seat: Seat, card: unknown, random: Random) {
  if (over(s)) refuse('The game is over');
  if (hasVoted(s.picks, seat)) refuse('You have already chosen');
  if (typeof card !== 'string' || !s.hands[seat].includes(card))
    refuse("That card isn't in your hand");
  castVote(s.picks, seat, card);
  const n = s.kept.length;
  if (s.picks.length < n) return;

  const round = roundOf(s.kept[0].length);
  const chosen = votesBySeat(s.picks, n) as Weave[];
  const passed: Weave[][] = [];
  chosen.forEach((c, i) => {
    s.kept[i].push(c);
    passed[nextSeat(i, n, round)] = without(s.hands[i], c);
  });
  s.picks = [];
  if (passed[0].length > 1) {
    s.hands = passed;
    return;
  }
  // The last card of a round is no choice.
  passed.forEach((h, i) => {
    s.kept[i].push(h[0]);
  });
  s.hands = over(s) ? passed.map(() => []) : dealRound(n, round + 1, random);
}

export function outcome(s: State): Result | null {
  if (!over(s)) return null;
  const all = scores(s.kept);
  const top = Math.max(...all);
  return { winners: seatOrder(all.length).filter((i) => all[i] === top) };
}

export const see = (s: State, seat: Seat | null): View => ({
  hand: seat === null ? [] : s.hands[seat],
  kept: s.kept,
  mine: privateVotes(s.picks, seat)[0]?.vote ?? null,
  ready: s.kept.map((_, i) => hasVoted(s.picks, i)),
});
