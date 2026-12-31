// The rules of Crossed Beacons, shared by the engine, the bots, and the view.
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
/** Searches the whole table shares. */
export const SEARCHES = 14;
/** The search after which the table votes on who the jammer is. */
export const CHECK = 8;
/** Searches gained by catching the jammer. */
export const BONUS = 2;

export type Role = 'jammer' | 'seeker';
export type Phase = 'search' | 'talk' | 'vote' | 'over';
export type Ending = 'found' | 'lost';
/** 0 found a beacon, otherwise the distance to the nearest, up to 3. */
export type Reading = 0 | 1 | 2 | 3;
export const FOUND = 0;
export const NEAR = 1;
export const MID = 2;
export const FAR = 3;
export const MISSES: Reading[] = [NEAR, MID, FAR];

export const cast = hiddenRoles<Role, Role>({ sides: { jammer: 'jammer', seeker: 'seeker' } });

export const reading = (a: number, b: number) => Math.min(FAR, field.distance(a, b)) as Reading;

/** The true reading of `cell` from the beacons still hidden. */
export function sense(cell: number, hidden: readonly number[]): Reading {
  let best = FAR;
  for (const b of hidden) best = Math.min(best, reading(cell, b));
  return best as Reading;
}

export interface Search {
  seat: number;
  cell: number;
  /** What the map shows. */
  reading: Reading;
  /** The false reading that stood here until the jammer was caught. */
  was?: Reading;
}
export interface Turn {
  cell: number;
  /** The reading the jammer reports. Seekers always report the truth. */
  fake?: number | null;
}
export interface Statement {
  stance?: Stance | null;
}

export interface State {
  roles: Role[];
  beacons: number[];
  first: number;
  budget: number;
  talk: boolean;
  phase: Phase;
  searches: Search[];
  /** Seats still to speak. */
  queue: number[];
  stances: (Stance | null)[];
  ballots: Ballot<number>[];
  /** Empty until the vote is over. */
  votes: (number | null)[];
  accused: number | null;
  ending: Ending | null;
}

export interface View {
  roles: (Role | null)[];
  /** Beacons this seat knows of: those found, and for the jammer all of them. */
  beacons: number[];
  first: number;
  budget: number;
  phase: Phase;
  searches: Search[];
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

export function setup(seats: number, settings: Settings, random: Random): State {
  const roles = cast.deal(seats, ['jammer'], 'seeker', random);
  return {
    roles,
    beacons: hide(random),
    first: random.int(0, seats - 1),
    budget: SEARCHES,
    talk: settings.talk !== 'aloud',
    phase: 'search',
    searches: [],
    queue: [],
    stances: roles.map(() => null),
    ballots: [],
    votes: [],
    accused: null,
    ending: null,
  };
}

type Table = Pick<View, 'roles' | 'accused'>;

export const searcher = (s: { first: number; searches: unknown[]; roles: unknown[] }) =>
  (s.first + s.searches.length) % s.roles.length;

/** The jammer's seat once the vote has caught them. */
export const caught = (s: Table) =>
  s.accused !== null && s.roles[s.accused] === 'jammer' ? s.accused : null;

export const canFake = (s: Table, seat: number) => s.roles[seat] === 'jammer' && caught(s) === null;

export const foundIn = (searches: readonly Search[]) =>
  searches.filter((x) => x.reading === FOUND).map((x) => x.cell);

/** What each search would truly have read, given every beacon. */
export function truths(searches: readonly Search[], beacons: readonly number[]): Reading[] {
  let hidden = beacons;
  return searches.map((x) => {
    const r = sense(x.cell, hidden);
    if (x.reading === FOUND) hidden = hidden.filter((b) => b !== x.cell);
    return r;
  });
}

export function turn(s: State): number[] {
  if (s.phase === 'search') return [searcher(s)];
  if (s.phase === 'talk') return s.queue.slice(0, 1);
  if (s.phase === 'vote') return awaitingVotes(s.ballots, seatOrder(s.roles.length));
  return [];
}

export function search(s: State, seat: number, args: unknown) {
  if (s.phase !== 'search') refuse('It is not time to search');
  const { cell, fake } = (typeof args === 'object' && args !== null ? args : {}) as Partial<Turn>;
  if (!field.isCell(cell)) refuse('Choose a square on the map');
  if (s.searches.some((x) => x.cell === cell)) refuse('That square has been searched');
  if (fake != null) {
    if (s.roles[seat] !== 'jammer') refuse('Only the jammer can fake a reading');
    if (!canFake(s, seat)) refuse('You were caught and can no longer fake readings');
    if (!MISSES.includes(fake as Reading)) refuse('Choose 1, 2, or 3+');
  }
  const found = foundIn(s.searches);
  const truth = sense(
    cell,
    s.beacons.filter((b) => !found.includes(b)),
  );
  const r = truth !== FOUND && fake != null ? (fake as Reading) : truth;
  s.searches.push({ seat, cell, reading: r });
  const missing = BEACONS - found.length - (r === FOUND ? 1 : 0);
  if (missing === 0) {
    s.phase = 'over';
    s.ending = 'found';
  } else if (s.budget - s.searches.length < missing) {
    s.phase = 'over';
    s.ending = 'lost';
  } else if (s.searches.length === CHECK) {
    if (s.talk) {
      s.phase = 'talk';
      s.queue = seatOrder(s.roles.length, seat + 1);
    } else s.phase = 'vote';
  }
}

export function speak(s: State, seat: number, args: unknown) {
  if (s.phase !== 'talk') refuse('It is not time to talk');
  const stance = readStance(readStatement(args).stance, s.roles.length);
  if (stance && stance.target === seat) refuse('Choose another player');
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
  if (caught(s) !== null) {
    s.budget += BONUS;
    const real = truths(s.searches, s.beacons);
    s.searches = s.searches.map((x, i) =>
      x.reading === real[i] ? x : { ...x, reading: real[i], was: x.reading },
    );
  }
  s.phase = 'search';
}

export function view(s: State, me: number | null): View {
  const over = s.phase === 'over';
  const jammer = me !== null && s.roles[me] === 'jammer';
  return {
    roles: cast.see(s.roles, me, (i) => over || i === s.accused),
    beacons: over || jammer ? s.beacons : foundIn(s.searches),
    first: s.first,
    budget: s.budget,
    phase: s.phase,
    searches: s.searches,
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
  if (s.ending === 'found') return cast.win(s.roles, 'seeker', 'The seekers found every beacon');
  return cast.win(s.roles, 'jammer', 'The jammer kept the beacons hidden');
}
