// The rules of Four Sluices, shared by the engine, the computer players, and the view.
import {
  awaitingVotes,
  type Ballot,
  castVote,
  forTable,
  hasVoted,
  hiddenRoles,
  isSeat,
  mostVotes,
  privateVotes,
  type Random,
  type Result,
  readStance,
  readStatement,
  refuse,
  type Seat,
  type Settings,
  type Stance,
  seatOrder,
  votesBySeat,
} from 'zolvery';

export type Role = 'keeper' | 'pirate';
export const cast = hiddenRoles<Role, Role>({ sides: { keeper: 'keeper', pirate: 'pirate' } });

/** The sluices in the order the current runs. */
export const SLUICES = [0, 1, 2, 3];
export const NAMES = ['Mill', 'Bridge', 'Ferry', 'Dock'];
export const downstream = (s: number) => (s + 1) % 4;
export const upstream = (s: number) => (s + 3) % 4;
/** Whether someone standing at `at` can reach sluice `s`. */
export const reaches = (at: number, s: number) => at === s || downstream(at) === s;
export const isSluice = (s: unknown): s is number => isSeat(s, 4);

export const ROUNDS = 6;
export const JAMS = 4;

export interface Table {
  /** Boats the Keepers need to win outright. */
  goal: number;
  /** Boats waiting each round, one to a sluice. */
  boats: number;
}
export const TABLES: Record<number, Table> = {
  4: { goal: 9, boats: 2 },
  5: { goal: 9, boats: 2 },
  6: { goal: 14, boats: 3 },
};
export const tableFor = (seats: number) => forTable(TABLES, seats);

export type Outcome = 'open' | 'shut' | 'jammed';
export type Phase = 'go' | 'work' | 'talk' | 'vote' | 'over';

export interface Work {
  to: number;
  jam?: boolean;
}

export interface Round {
  /** Whether a boat waits at each sluice. Null where this viewer can't tell. */
  boats: (boolean | null)[];
  /** Where each seat stands. Empty until everyone has chosen. */
  at: number[];
  /** The sluice each seat worked. Null where hidden. */
  to: (number | null)[];
  /** What happened at each sluice. Empty until the round ends. */
  out: Outcome[];
}

interface Common {
  seats: number;
  phase: Phase;
  talk: boolean;
  /** Tells one game from the next on the same screen. */
  lot: number;
  turn: Seat;
  said: (Stance | null)[];
  tried: boolean;
  /** Whoever alone got the most votes. */
  named: Seat | null;
  winner: Role | null;
}

export interface State extends Common {
  roles: Role[];
  rounds: Round[];
  /** The boat each seat spotted this round. */
  spots: number[];
  queue: Seat[];
  ballots: Ballot<number>[];
  jamming: boolean;
}

export interface View extends Common {
  roles: (Role | null)[];
  rounds: Round[];
  /** This viewer's own secret choice in the current step. */
  mine: number | null;
  mineJam: boolean;
  votes: (Seat | null)[];
  acted: boolean[];
}

export const passed = (r: Round) => SLUICES.filter((s) => r.out[s] === 'open' && r.boats[s]).length;
export const jamOf = (r: Round) => r.out.indexOf('jammed');
/** The seats that could reach the jammed sluice. */
export const suspects = (r: Round) => {
  const j = jamOf(r);
  return j < 0 ? [] : r.at.flatMap((a, i) => (reaches(a, j) ? [i] : []));
};

export function score(rounds: readonly Round[]) {
  let boats = 0;
  let jams = 0;
  for (const r of rounds) {
    boats += passed(r);
    if (jamOf(r) >= 0) jams++;
  }
  return { boats, jams };
}

export function resolve(to: readonly number[], jam: number): Outcome[] {
  return SLUICES.map((s) => {
    if (s === jam) return 'jammed';
    let n = 0;
    for (const t of to) if (t === s) n++;
    return n >= 2 ? 'open' : 'shut';
  });
}

function deal(s: State, random: Random) {
  const boats = random.shuffle(SLUICES).slice(0, tableFor(s.seats).boats);
  // Sightings are shared out evenly, so every boat has someone who knows of it.
  const spots: number[] = [];
  random.shuffle(seatOrder(s.seats)).forEach((i, k) => {
    spots[i] = boats[k % boats.length];
  });
  s.spots = spots;
  s.rounds.push({ boats: SLUICES.map((x) => boats.includes(x)), at: [], to: [], out: [] });
  s.phase = 'go';
}

/** Where `seat` may go in the latest round: anywhere at first, then at most one sluice away. */
export function walks(rounds: readonly Round[], seat: Seat): number[] {
  const before = rounds[rounds.length - 2];
  if (!before) return SLUICES;
  const a = before.at[seat];
  return [upstream(a), a, downstream(a)];
}

export function setup(n: number, settings: Settings, random: Random): State {
  const s: State = {
    seats: n,
    phase: 'go',
    talk: settings.talk !== 'aloud',
    lot: random.int(0, 1e9),
    turn: random.int(0, n - 1),
    said: Array(n).fill(null),
    tried: false,
    named: null,
    winner: null,
    roles: cast.deal(n, ['pirate'], 'keeper', random),
    rounds: [],
    spots: [],
    queue: [],
    ballots: [],
    jamming: false,
  };
  deal(s, random);
  return s;
}

export function turn(s: State): Seat[] {
  if (s.phase === 'over') return [];
  if (s.phase === 'talk') return s.queue.slice(0, 1);
  return awaitingVotes(s.ballots, seatOrder(s.seats));
}

const current = (s: State) => s.rounds[s.rounds.length - 1];

function collect(s: State): number[] | null {
  if (s.ballots.length < s.seats) return null;
  const all = votesBySeat(s.ballots, s.seats) as number[];
  s.ballots = [];
  return all;
}

function finish(s: State, winner: Role) {
  s.winner = winner;
  s.phase = 'over';
}

export function go(s: State, seat: Seat, to: unknown) {
  if (s.phase !== 'go') refuse('Everyone is already in place');
  if (!isSluice(to)) refuse('Choose a sluice');
  if (!walks(s.rounds, seat).includes(to)) refuse('Stay put or move one sluice along');
  castVote(s.ballots, seat, to);
  const all = collect(s);
  if (!all) return;
  current(s).at = all;
  s.phase = 'work';
}

export function work(s: State, seat: Seat, given: unknown, random: Random) {
  if (s.phase !== 'work') refuse('Nobody is working the sluices now');
  const { to, jam = false } = (given && typeof given === 'object' ? given : {}) as Work;
  const r = current(s);
  if (!isSluice(to) || !reaches(r.at[seat], to))
    refuse('Choose your own sluice or the next one downstream');
  if (typeof jam !== 'boolean') refuse('Choose to help or jam');
  if (jam && s.roles[seat] !== 'pirate') refuse('Keepers always help');
  castVote(s.ballots, seat, to);
  if (jam) s.jamming = true;
  const all = collect(s);
  if (!all) return;
  r.to = all;
  r.out = resolve(all, s.jamming ? all[s.roles.indexOf('pirate')] : -1);
  s.jamming = false;

  const { boats, jams } = score(s.rounds);
  if (boats >= tableFor(s.seats).goal) return finish(s, 'keeper');
  if (jams < JAMS && s.rounds.length < ROUNDS) return deal(s, random);
  s.tried = true;
  if (s.talk) {
    s.phase = 'talk';
    s.queue = seatOrder(s.seats, s.turn);
  } else s.phase = 'vote';
}

export function speak(s: State, seat: Seat, given: unknown) {
  if (s.phase !== 'talk') refuse('It is not time to talk');
  const stance = readStance(readStatement(given).stance, s.seats);
  if (stance?.target === seat) refuse('Choose another player');
  s.said[seat] = stance;
  s.queue.shift();
  if (s.queue.length) s.turn = s.queue[0];
  else s.phase = 'vote';
}

export function vote(s: State, seat: Seat, target: unknown) {
  if (s.phase !== 'vote') refuse('There is no vote now');
  if (!isSeat(target, s.seats)) refuse('Vote for a player');
  if (target === seat) refuse('Vote for someone else');
  castVote(s.ballots, seat, target);
  if (s.ballots.length < s.seats) return;
  s.named = mostVotes(votesBySeat(s.ballots, s.seats));
  finish(s, s.named !== null && s.roles[s.named] === 'pirate' ? 'keeper' : 'pirate');
}

export function end(s: State): Result | null {
  if (!s.winner) return null;
  const label = !s.tried
    ? `The Keepers got ${score(s.rounds).boats} boats through`
    : s.winner === 'keeper'
      ? 'The Keepers caught the Pirate'
      : 'The Pirate escaped the vote';
  return cast.win(s.roles, s.winner, label);
}

export function view(s: State, seat: Seat | null): View {
  const { roles, rounds, spots, queue, ballots, jamming, ...rest } = s;
  const over = s.phase === 'over';
  const mine = privateVotes(ballots, seat)[0]?.vote ?? null;
  const pirate = seat !== null && roles[seat] === 'pirate';
  return {
    ...rest,
    roles: cast.see(roles, seat, over),
    rounds: rounds.map((r) => {
      if (over) return r;
      if (r.out.length) return { ...r, to: r.to.map((t, i) => (i === seat ? t : null)) };
      return {
        ...r,
        boats: r.at.length
          ? r.boats
          : r.boats.map((_, x) => (seat !== null && spots[seat] === x ? true : null)),
      };
    }),
    mine: s.phase === 'vote' ? null : mine,
    mineJam: s.phase === 'work' && pirate && jamming,
    votes: votesBySeat(
      over ? ballots : s.phase === 'vote' ? privateVotes(ballots, seat) : [],
      s.seats,
    ),
    acted: roles.map((_, i) =>
      s.phase === 'talk' ? !queue.includes(i) : !over && hasVoted(ballots, i),
    ),
  };
}
