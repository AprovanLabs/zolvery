// The rules of Even Keel, shared by the engine, the computer players, and the view.
import {
  awaitingVotes,
  type Ballot,
  castVote,
  deal,
  deck,
  followSuit,
  forTable,
  hasVoted,
  hiddenRoles,
  isCard,
  isSeat,
  mostVotes,
  type Play,
  type PlayingCard,
  privateVotes,
  RANKS,
  type Random,
  rankValue,
  readStance,
  readStatement,
  refuse,
  type Seat,
  type Stance,
  seatOrder,
  suitName,
  suitOf,
  trickWinner,
  votesBySeat,
  without,
} from 'zolvery';

/** The 32 cards from two to nine. */
const KIND = { ranks: RANKS.slice(0, 8) };
export const PACK = deck(KIND);

/** Tricks in each leg, legs in a voyage, and cards dealt to each player for a leg. */
export const PER_LEG = 4;
export const LEGS = 2;
export const TRICKS = PER_LEG * LEGS;
export const HAND = 6;

/** Every safe range covers four totals. */
export const WIDTH = 4;
/** Steady tricks the crew needs. */
export const GOAL = 6;
/** Tipped tricks that put the goal out of reach and bring on the vote. */
export const LIMIT = TRICKS - GOAL + 1;

/** The lowest and highest start of a safe range, by table size. */
const STARTS: Record<number, [number, number]> = { 3: [12, 18], 4: [17, 25], 5: [21, 31] };

export type Role = 'crew' | 'stowaway';
export const cast = hiddenRoles<Role, Role>({ sides: { crew: 'crew', stowaway: 'stowaway' } });

/** Inclusive lowest and highest safe total. */
export type Range = [low: number, high: number];

export interface Done {
  plays: Play[];
  winner: Seat;
  range: Range;
}

/** One statement before the vote. A `trick` alone says its speaker had no better card there. */
export interface Statement {
  stance?: Stance | null;
  trick?: number | null;
}

export interface Outcome {
  side: Role;
  /** True when the crew reached its goal without a vote. */
  home: boolean;
  /** The seat the vote named, or null for a tie or no vote. */
  named: Seat | null;
}

export type Phase = 'play' | 'talk' | 'vote' | 'over';

interface Table {
  seats: number;
  phase: Phase;
  /** Whether players make statements before the vote. */
  talk: boolean;
  /** One range for every trick of the voyage. */
  ranges: Range[];
  /** Who plays or speaks next. */
  turn: Seat;
  trick: Play[];
  done: Done[];
  said: (Statement | null)[];
  outcome: Outcome | null;
}

export interface State extends Table {
  roles: Role[];
  hands: PlayingCard[][];
  /** Players still to speak, in order. */
  queue: Seat[];
  ballots: Ballot<Seat>[];
}

export interface View extends Table {
  roles: (Role | null)[];
  cards: PlayingCard[];
  /** How many cards each hand holds. */
  held: number[];
  /** Every hand, once the voyage is over. */
  hands: PlayingCard[][] | null;
  votes: (Seat | null)[];
  /** Who has spoken or voted in this phase. */
  acted: boolean[];
}

export const total = (plays: readonly Play[]) => {
  let sum = 0;
  for (const p of plays) sum += rankValue(p.card);
  return sum;
};
export const inRange = (sum: number, [low, high]: Range) => sum >= low && sum <= high;
export const isSteady = (d: Done) => inRange(total(d.plays), d.range);
export const legOf = (trick: number) => Math.floor(trick / PER_LEG);

export function tally(done: readonly Done[]) {
  let steady = 0;
  for (const d of done) if (isSteady(d)) steady++;
  return { steady, tipped: done.length - steady };
}

/** Tricks a seat took, and how many of those tipped. */
export function taken(done: readonly Done[], seat: Seat) {
  let tricks = 0;
  let tipped = 0;
  for (const d of done)
    if (d.winner === seat) {
      tricks++;
      if (!isSteady(d)) tipped++;
    }
  return { tricks, tipped };
}

export const legal = (cards: readonly PlayingCard[], trick: readonly Play[], free: boolean) =>
  free ? cards.slice() : followSuit(cards, trick);

function ranges(n: number, random: Random): Range[] {
  const [from, to] = forTable(STARTS, n);
  const mid = (from + to) / 2;
  const out: Range[] = [];
  let low = random.next() < 0.5;
  for (let i = 0; i < TRICKS; i++) {
    // Low and high ranges mostly take turns, so both ends of a hand stay useful.
    const start = low
      ? random.int(from, Math.floor(mid - 0.5))
      : random.int(Math.ceil(mid + 0.5), to);
    out.push([start, start + WIDTH - 1]);
    if (random.next() < 0.8) low = !low;
  }
  return out;
}

const dealHands = (n: number, random: Random) => deal(deck(KIND, random), n, HAND).hands;

export function setup(n: number, settings: { talk?: unknown }, random: Random): State {
  return {
    seats: n,
    phase: 'play',
    talk: settings.talk !== 'aloud',
    ranges: ranges(n, random),
    turn: random.int(0, n - 1),
    trick: [],
    done: [],
    said: Array(n).fill(null),
    outcome: null,
    roles: cast.deal(n, ['stowaway'], 'crew', random),
    hands: dealHands(n, random),
    queue: [],
    ballots: [],
  };
}

export function turn(s: State): Seat[] {
  if (s.phase === 'play') return [s.turn];
  if (s.phase === 'talk') return s.queue.slice(0, 1);
  if (s.phase === 'vote') return awaitingVotes(s.ballots, seatOrder(s.seats));
  return [];
}

function finish(s: State, outcome: Outcome) {
  s.phase = 'over';
  s.outcome = outcome;
}

export function playCard(s: State, seat: Seat, card: unknown, random: Random) {
  if (s.phase !== 'play') refuse('No more cards are played');
  const hand = s.hands[seat];
  if (!isCard(card) || !hand.includes(card)) refuse('That card is not in your hand');
  if (!legal(hand, s.trick, s.roles[seat] === 'stowaway').includes(card))
    refuse(`Follow ${suitName(suitOf(s.trick[0].card))}`);
  s.hands[seat] = without(hand, card);
  s.trick.push({ seat, card });
  if (s.trick.length < s.seats) {
    s.turn = (seat + 1) % s.seats;
    return;
  }
  const winner = trickWinner(s.trick)!.seat;
  s.done.push({ plays: s.trick, winner, range: s.ranges[s.done.length] });
  s.trick = [];
  s.turn = winner;
  const { steady, tipped } = tally(s.done);
  if (steady >= GOAL) finish(s, { side: 'crew', home: true, named: null });
  else if (tipped >= LIMIT) {
    if (s.talk) {
      s.phase = 'talk';
      s.queue = seatOrder(s.seats, winner);
    } else s.phase = 'vote';
  } else if (s.done.length % PER_LEG === 0) s.hands = dealHands(s.seats, random);
}

export function speak(s: State, seat: Seat, given: unknown) {
  if (s.phase !== 'talk') refuse('It is not time to talk');
  const said = readStatement(given);
  const stance = readStance(said.stance, s.seats);
  if (stance?.target === seat) refuse('Choose another player');
  const trick: unknown = said.trick ?? null;
  if (
    trick !== null &&
    !(typeof trick === 'number' && Number.isInteger(trick) && trick >= 0 && trick < s.done.length)
  )
    refuse('Choose a trick that was played');
  s.said[seat] = { stance, trick: trick as number | null };
  s.queue.shift();
  if (!s.queue.length) s.phase = 'vote';
}

export function vote(s: State, seat: Seat, target: unknown) {
  if (s.phase !== 'vote') refuse('There is no vote now');
  if (!isSeat(target, s.seats)) refuse('Vote for a player');
  if (target === seat) refuse('Vote for someone else');
  castVote(s.ballots, seat, target);
  if (s.ballots.length < s.seats) return;
  const named = mostVotes(s.ballots.map((b) => b.vote));
  const found = named !== null && s.roles[named] === 'stowaway';
  finish(s, { side: found ? 'crew' : 'stowaway', home: false, named });
}

export function view(s: State, seat: Seat | null): View {
  const { hands, roles, ballots, queue, ...table } = s;
  const over = s.phase === 'over';
  const seen = s.phase === 'play' ? s.done.length + 2 : s.done.length;
  return {
    ...table,
    turn: s.phase === 'talk' ? queue[0] : s.turn,
    ranges: s.ranges.slice(0, seen),
    roles: cast.see(roles, seat, over),
    cards: seat === null ? [] : hands[seat],
    held: hands.map((h) => h.length),
    hands: over ? hands : null,
    votes: votesBySeat(over ? ballots : privateVotes(ballots, seat), s.seats),
    acted: roles.map((_, i) =>
      s.phase === 'talk' ? s.said[i] !== null : s.phase === 'vote' && hasVoted(ballots, i),
    ),
  };
}
