import {
  awaitingVotes,
  type Ballot,
  castVote,
  hasVoted,
  privateVotes,
  type Result,
  refuse,
  type Seat,
  seatOrder,
  votesBySeat,
} from 'zolvery';

export const CARDS = [1, 2, 3, 4, 5, 6, 7, 8];
export const ROUNDS = 6;
/** What a right call earns. */
export const BOUNTY = 4;
const SEATS = seatOrder(2);

export type Call = 'low' | 'high';
export const CALLS: readonly Call[] = ['low', 'high'];

/** One seat's secret choice for a round. */
export interface Pick {
  card: number;
  call: Call;
}

/** A finished round, one pick per seat. */
export type Round = Pick[];

export interface State {
  rounds: Round[];
  picks: Ballot<Pick>[];
}

export interface View {
  rounds: Round[];
  /** This seat's pick for the round under way. */
  mine: Pick | null;
  /** Which seats have picked this round. */
  ready: boolean[];
}

export const sideOf = (card: number): Call => (card > 4 ? 'high' : 'low');

/** Cards `seat` has not played. */
export const left = (rounds: readonly Round[], seat: Seat) =>
  CARDS.filter((c) => !rounds.some((r) => r[seat].card === c));

export interface Settled {
  /** The seat that scores. */
  to: Seat;
  points: number;
  /** Whether the call on this card was right. */
  caught: boolean;
}

/** What comes of the card `hider` hid. */
export function settle(round: Round, hider: Seat): Settled {
  const caller = 1 - hider;
  const { card } = round[hider];
  return round[caller].call === sideOf(card)
    ? { to: caller, points: BOUNTY, caught: true }
    : { to: hider, points: card, caught: false };
}

export function scores(rounds: readonly Round[]): number[] {
  const out = [0, 0];
  for (const r of rounds)
    for (const s of SEATS) {
      const { to, points } = settle(r, s);
      out[to] += points;
    }
  return out;
}

export const start = (): State => ({ rounds: [], picks: [] });

export const acting = (s: State): Seat[] =>
  s.rounds.length >= ROUNDS ? [] : awaitingVotes(s.picks, SEATS);

export function pick(s: State, seat: Seat, args: unknown) {
  if (s.rounds.length >= ROUNDS) refuse('The game is over');
  if (hasVoted(s.picks, seat)) refuse('You have already chosen');
  const { card, call } = (typeof args === 'object' && args !== null ? args : {}) as Partial<Pick>;
  if (!left(s.rounds, seat).includes(card as number)) refuse("That card isn't in your hand");
  if (!CALLS.includes(call as Call)) refuse('Call high or low');
  castVote(s.picks, seat, { card: card!, call: call! });
  if (s.picks.length < SEATS.length) return;
  s.rounds = [...s.rounds, votesBySeat(s.picks, SEATS.length) as Round];
  s.picks = [];
}

export function outcome(s: State): Result | null {
  if (s.rounds.length < ROUNDS) return null;
  const [a, b] = scores(s.rounds);
  return { winners: a === b ? [] : [a > b ? 0 : 1] };
}

export function see(s: State, seat: Seat | null): View {
  return {
    rounds: s.rounds,
    mine: privateVotes(s.picks, seat)[0]?.vote ?? null,
    ready: SEATS.map((i) => hasVoted(s.picks, i)),
  };
}
