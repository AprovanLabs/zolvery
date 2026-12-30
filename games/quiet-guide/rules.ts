// The rules of Quiet Guide, shared by the engine, the bots, and the view.
import {
  awaitingVotes,
  type Ballot,
  castVote,
  grid,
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
  type Settings,
  type Stance,
  seatOrder,
  votesBySeat,
} from 'zolvery';

export const SIZE = 7;
export const field = grid(SIZE);
export const BEACONS = 4;
/** Lines 0-6 are rows from the top, 7-13 columns from the left. */
export const LINES = Array.from({ length: SIZE * 2 }, (_, i) => i);

export type Role = 'guide' | 'seeker';
export type Phase = 'search' | 'talk' | 'vote' | 'over';
export type Ending = 'lost' | 'caught' | 'escaped';
/** 0 found a beacon, 1 hot, 2 warm, 3 cold. */
export type Reading = 0 | 1 | 2 | 3;
export const FOUND = 0;
export const HOT = 1;
export const WARM = 2;
export const COLD = 3;

export const cast = hiddenRoles<Role, Role>({ sides: { guide: 'guide', seeker: 'seeker' } });

/** Searches the whole table shares. */
export const SEARCHES = 10;

export const reading = (a: number, b: number) => Math.min(3, field.distance(a, b)) as Reading;
export const isRow = (line: number) => line < SIZE;
export const linesOf = (cell: number) => [field.row(cell), SIZE + field.col(cell)];
export const inLine = (line: number, cell: number) =>
  line < SIZE ? field.row(cell) === line : SIZE + field.col(cell) === line;
export const isLine = (x: unknown): x is number =>
  Number.isInteger(x) && (x as number) >= 0 && (x as number) < LINES.length;

/** The reading a search of `cell` gets from the beacons still hidden. */
export function sense(cell: number, hidden: readonly number[]): Reading {
  let best = 3;
  for (const b of hidden) best = Math.min(best, reading(cell, b));
  return best as Reading;
}

export interface Search {
  seat: number;
  cell: number;
  reading: Reading;
}
export interface Hint {
  seat: number;
  line: number;
  /** How many searches had been made. */
  at: number;
}
export interface Turn {
  cell: number;
  hint?: number | null;
}
export interface Statement {
  stance?: Stance | null;
  hint?: number | null;
}

export interface State {
  roles: Role[];
  beacons: number[];
  /** The line each seeker was told. Null for the guide. */
  clues: (number | null)[];
  first: number;
  budget: number;
  talk: boolean;
  phase: Phase;
  searches: Search[];
  hints: Hint[];
  /** Seats still to speak. */
  queue: number[];
  stances: (Stance | null)[];
  ballots: Ballot<number>[];
  votes: (number | null)[];
  accused: number | null;
  ending: Ending | null;
}

export interface View {
  roles: (Role | null)[];
  /** Beacons this seat knows of: those found, and for the guide all of them. */
  beacons: number[];
  clues: (number | null)[];
  first: number;
  budget: number;
  phase: Phase;
  searches: Search[];
  hints: Hint[];
  speaker: number | null;
  /** Whether each seat has spoken or voted in this phase. */
  done: boolean[];
  stances: (Stance | null)[];
  ballots: Ballot<number>[];
  votes: (number | null)[];
  accused: number | null;
  ending: Ending | null;
}

export function hide(random: Random): number[] {
  for (let tries = 0; tries < 20; tries++) {
    const out: number[] = [];
    for (const c of random.shuffle(field.cells)) {
      if (out.every((b) => field.distance(b, c) > 1)) out.push(c);
      if (out.length === BEACONS) return out;
    }
  }
  return [0, 6, 42, 48];
}

/** One line for each seeker, each chosen on its own, so two seekers may share one. */
export function dealClues(roles: Role[], beacons: number[], random: Random) {
  return roles.map((r) => (r === 'guide' ? null : random.pick(linesOf(random.pick(beacons)))));
}

export function setup(seats: number, settings: Settings, random: Random): State {
  const roles = cast.deal(seats, ['guide'], 'seeker', random);
  const beacons = hide(random);
  return {
    roles,
    beacons,
    clues: dealClues(roles, beacons, random),
    first: random.int(0, seats - 1),
    budget: SEARCHES,
    talk: settings.talk !== 'aloud',
    phase: 'search',
    searches: [],
    hints: [],
    queue: [],
    stances: roles.map(() => null),
    ballots: [],
    votes: [],
    accused: null,
    ending: null,
  };
}

export const searcher = (s: { first: number; searches: unknown[]; roles: unknown[] }) =>
  (s.first + s.searches.length) % s.roles.length;

export const foundIn = (searches: readonly Search[]) =>
  searches.filter((x) => x.reading === FOUND).map((x) => x.cell);

export const hintOf = (hints: readonly Hint[], seat: number) =>
  hints.find((h) => h.seat === seat) ?? null;

export function turn(s: State): number[] {
  if (s.phase === 'search') return [searcher(s)];
  if (s.phase === 'talk') return s.queue.slice(0, 1);
  if (s.phase === 'vote') return awaitingVotes(s.ballots, seatOrder(s.roles.length));
  return [];
}

function giveHint(s: State, seat: number, line: unknown) {
  if (line == null) return;
  if (!isLine(line)) refuse('Choose a row or column');
  if (hintOf(s.hints, seat)) refuse('You have already given your hint');
  s.hints.push({ seat, line, at: s.searches.length });
}

export function search(s: State, seat: number, args: unknown) {
  if (s.phase !== 'search') refuse('The search is over');
  const { cell, hint } = (typeof args === 'object' && args !== null ? args : {}) as Partial<Turn>;
  if (!field.isCell(cell)) refuse('Choose a square on the map');
  if (s.searches.some((x) => x.cell === cell)) refuse('That square has been searched');
  giveHint(s, seat, hint);
  const found = foundIn(s.searches);
  const r = sense(
    cell,
    s.beacons.filter((b) => !found.includes(b)),
  );
  s.searches.push({ seat, cell, reading: r });
  const missing = BEACONS - found.length - (r === FOUND ? 1 : 0);
  if (missing === 0) {
    if (s.talk) {
      s.phase = 'talk';
      s.queue = seatOrder(s.roles.length, seat + 1);
    } else s.phase = 'vote';
  } else if (s.budget - s.searches.length < missing) {
    s.phase = 'over';
    s.ending = 'lost';
  }
}

export function speak(s: State, seat: number, args: unknown) {
  if (s.phase !== 'talk') refuse('It is not time to talk');
  const said = readStatement(args);
  const stance = readStance(said.stance, s.roles.length);
  if (stance && stance.target === seat) refuse('Choose another player');
  giveHint(s, seat, said.hint);
  s.stances[seat] = stance;
  s.queue.shift();
  if (!s.queue.length) s.phase = 'vote';
}

export function vote(s: State, seat: number, target: unknown) {
  if (s.phase !== 'vote') refuse('It is not time to vote');
  if (!isSeat(target, s.roles.length) || target === seat) refuse('Vote for another player');
  castVote(s.ballots, seat, target);
  if (turn(s).length) return;
  s.votes = votesBySeat(s.ballots, s.roles.length);
  s.ballots = [];
  s.accused = mostVotes(s.votes);
  s.ending = s.accused !== null && s.roles[s.accused] === 'guide' ? 'caught' : 'escaped';
  s.phase = 'over';
}

export function view(s: State, me: number | null): View {
  const over = s.phase === 'over';
  const guide = me !== null && s.roles[me] === 'guide';
  return {
    roles: cast.see(s.roles, me, over),
    beacons: over || guide ? s.beacons : foundIn(s.searches),
    clues: s.clues.map((c, i) => (over || i === me ? c : null)),
    first: s.first,
    budget: s.budget,
    phase: s.phase,
    searches: s.searches,
    hints: s.hints,
    speaker: s.phase === 'talk' ? s.queue[0] : null,
    done: s.roles.map((_, i) =>
      s.phase === 'talk' ? !s.queue.includes(i) : s.phase === 'vote' && hasVoted(s.ballots, i),
    ),
    stances: s.stances,
    ballots: privateVotes(s.ballots, me),
    votes: s.votes,
    accused: s.accused,
    ending: s.ending,
  };
}

export function end(s: State): Result | null {
  if (!s.ending) return null;
  if (s.ending === 'lost') return { winners: [], label: 'The beacons stayed hidden' };
  if (s.ending === 'caught') return cast.win(s.roles, 'seeker', 'The seekers caught the guide');
  return cast.win(s.roles, 'guide', 'The guide slipped away');
}
