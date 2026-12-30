// The rules of Sourcomb, shared by the engine, the bots, and the view.
import {
  anonymousVotes,
  awaitingVotes,
  type Ballot,
  castVote,
  countVotes,
  forTable,
  hasMajority,
  hasVoted,
  hiddenRoles,
  isSeat,
  type Random,
  readClaim,
  readSeats,
  readStance,
  readStatement,
  refuse,
  type Settings,
  type Stance,
  seatOrder,
  votesBySeat,
} from 'zolvery';

export type Role = 'bee' | 'scout' | 'guard' | 'wasp' | 'stinger' | 'mimic' | 'shade' | 'stray';
export type Side = 'bees' | 'wasps';
/** What a role learns of another player: a wasp, or someone who may be the Scout. */
export type Sign = 'foe' | 'maybe';
export type Claim = 'scout' | 'guard';
export type Phase = 'pick' | 'talk' | 'vote' | 'fill' | 'guess';
export type Ending = 'filled' | 'soured' | 'stalled' | 'caught';

export const ROLE_NAMES: Record<Role, string> = {
  bee: 'Bee',
  scout: 'Scout',
  guard: 'Guard',
  wasp: 'Wasp',
  stinger: 'Stinger',
  mimic: 'Mimic',
  shade: 'Shade',
  stray: 'Stray',
};

export const cast = hiddenRoles<Role, Side, Sign>({
  sides: {
    bee: 'bees',
    scout: 'bees',
    guard: 'bees',
    wasp: 'wasps',
    stinger: 'wasps',
    mimic: 'wasps',
    shade: 'wasps',
    stray: 'wasps',
  },
  sees(viewer, other, side) {
    if (viewer === 'scout') return side === 'wasps' && other !== 'shade' ? 'foe' : null;
    if (viewer === 'guard') return other === 'scout' || other === 'mimic' ? 'maybe' : null;
    if (viewer === 'bee' || viewer === 'stray' || other === 'stray') return null;
    return side === 'wasps' ? 'foe' : null;
  },
});
export const isWasp = (r: Role) => cast.side(r) === 'wasps';

export const waspsFor = (n: number) => forTable({ 5: 2, 7: 3, 10: 4 }, n);
export const crewSizes = (n: number) =>
  forTable<number[]>(
    {
      5: [2, 3, 2, 3, 3],
      6: [2, 3, 4, 3, 4],
      7: [2, 3, 3, 4, 4],
      8: [3, 4, 4, 5, 5],
    },
    n,
  );
/** Sour cards needed to spoil comb `c`, counted from 0. */
export const needed = (n: number, c: number) => (n >= 7 && c === 3 ? 2 : 1);
export const GOAL = 3;
export const TRIES = 5;

/** The special roles in play. Extra wasps join in this order while there is room. */
export function lineup(n: number, settings: Settings): Role[] {
  const wasps: Role[] = ['stinger'];
  if (settings.guard) wasps.push('mimic');
  if (settings.shade) wasps.push('shade');
  if (settings.stray) wasps.push('stray');
  return [
    'scout',
    ...(settings.guard ? (['guard'] as Role[]) : []),
    ...wasps.slice(0, waspsFor(n)),
  ];
}

export interface Round {
  comb: number;
  leader: number;
  crew: number[];
  votes: boolean[];
  passed: boolean;
  /** What each player said about the crew before the vote. */
  leans: (boolean | null)[];
  /** The crew's cards in shuffled order, true for sour. Null until filled. */
  cards: boolean[] | null;
}

export interface Statement {
  lean?: boolean | null;
  stance?: Stance | null;
  claim?: Claim | null;
  named?: number[];
}

export interface State {
  roles: Role[];
  special: Role[];
  talk: boolean;
  /** A public number that differs between games. */
  lot: number;
  phase: Phase;
  leader: number;
  crew: number[];
  ballots: Ballot<boolean>[];
  /** Who has spoken about this crew. */
  spoke: boolean[];
  leans: (boolean | null)[];
  stances: (Stance | null)[];
  claims: (Claim | null)[];
  named: number[][];
  rounds: Round[];
  /** Sour cards this seat played, by comb. */
  mine: (boolean | null)[][];
  guess: number | null;
  ending: Ending | null;
}

export interface Seat {
  /** Their role, a sign, or null. */
  seen: Role | Sign | null;
  stance: Stance | null;
  lean: boolean | null;
  claim: Claim | null;
  named: number[];
  done: boolean;
}

export interface View {
  seats: Seat[];
  special: Role[];
  talk: boolean;
  lot: number;
  phase: Phase;
  leader: number;
  crew: number[];
  rounds: Round[];
  /** The viewer's own ballot in this phase. */
  ballot: boolean | null;
  /** The viewer's own cards, by comb. */
  mine: (boolean | null)[];
  guess: number | null;
  ending: Ending | null;
}

export function setup(n: number, settings: Settings, random: Random): State {
  const special = lineup(n, settings);
  const roles = special.slice();
  while (cast.members(roles, 'wasps').length < waspsFor(n)) roles.push('wasp');
  const each = <T>(v: () => T) => Array.from({ length: n }, v);
  return {
    roles: cast.deal(n, roles, 'bee', random),
    special,
    talk: settings.talk !== 'aloud',
    lot: random.int(0, 1_000_000),
    phase: 'pick',
    leader: random.int(0, n - 1),
    crew: [],
    ballots: [],
    spoke: each(() => false),
    leans: each(() => null),
    stances: each(() => null),
    claims: each(() => null),
    named: each(() => []),
    rounds: [],
    mine: each(() => [null, null, null, null, null]),
    guess: null,
    ending: null,
  };
}

// Reading a position, from state or view.

type Played = { rounds: Round[] };
export const soured = (r: Round) => (r.cards ? countVotes(r.cards, true) : 0);
export const spoiled = (n: number, r: Round) => soured(r) >= needed(n, r.comb);
export const filled = (g: Played) => g.rounds.filter((r) => r.cards);
/** The comb in play. */
export const combNow = (g: Played) => filled(g).length;
/** Crews turned down in a row for this comb. */
export function rejected(g: Played) {
  let k = 0;
  for (let i = g.rounds.length - 1; i >= 0 && !g.rounds[i].passed; i--) k++;
  return k;
}
export function score(g: Played, n: number) {
  const all = filled(g);
  const bad = all.filter((r) => spoiled(n, r)).length;
  return { good: all.length - bad, bad };
}
export const winnerOf = (e: Ending): Side => (e === 'filled' ? 'bees' : 'wasps');
export const claimsIn = (special: readonly Role[]): Claim[] =>
  special.includes('guard') ? ['scout', 'guard'] : ['scout'];
/** How many players a claimant names. */
export const namesFor = (n: number, special: readonly Role[], c: Claim) =>
  c === 'guard' ? 2 : waspsFor(n) - (special.includes('shade') ? 1 : 0);
export const seenWasp = (s: Seat) =>
  s.seen === 'foe' || (s.seen !== null && s.seen !== 'maybe' && isWasp(s.seen));

const everyone = (s: State) => seatOrder(s.roles.length);

export function turn(s: State): number[] {
  if (s.ending) return [];
  if (s.phase === 'pick') return [s.leader];
  if (s.phase === 'talk') return everyone(s).filter((i) => !s.spoke[i]);
  if (s.phase === 'vote') return awaitingVotes(s.ballots, everyone(s));
  if (s.phase === 'fill') return awaitingVotes(s.ballots, s.crew);
  return [s.roles.indexOf('stinger')];
}

function nextLeader(s: State) {
  s.leader = (s.leader + 1) % s.roles.length;
  s.crew = [];
  s.spoke = s.roles.map(() => false);
  s.leans = s.roles.map(() => null);
  s.phase = 'pick';
}

export function propose(s: State, crew: unknown) {
  if (s.phase !== 'pick') refuse('A crew is already chosen');
  s.crew = readSeats(crew, s.roles.length, crewSizes(s.roles.length)[combNow(s)]);
  s.phase = s.talk ? 'talk' : 'vote';
}

export function speak(s: State, seat: number, given: unknown) {
  if (s.phase !== 'talk') refuse('It is not time to talk');
  const said = readStatement(given);
  const n = s.roles.length;
  const lean = said.lean ?? null;
  if (lean !== null && typeof lean !== 'boolean') refuse('Back the crew or doubt it');
  const stance = readStance(said.stance, n);
  if (stance?.target === seat) refuse('Choose another player');
  const claim = readClaim(said.claim, claimsIn(s.special));
  if (claim) {
    const named = readSeats(said.named, n, namesFor(n, s.special, claim));
    if (named.includes(seat)) refuse('Name other players');
    s.claims[seat] = claim;
    s.named[seat] = named;
  } else if (said.named != null && !(Array.isArray(said.named) && !said.named.length))
    refuse('Claim a role to name players');
  s.leans[seat] = lean;
  if (stance) s.stances[seat] = stance;
  s.spoke[seat] = true;
  if (!turn(s).length) s.phase = 'vote';
}

export function vote(s: State, seat: number, yes: unknown) {
  if (s.phase !== 'vote') refuse('It is not time to vote');
  if (typeof yes !== 'boolean') refuse('Approve or reject');
  castVote(s.ballots, seat, yes);
  if (turn(s).length) return;
  const votes = votesBySeat(s.ballots, s.roles.length) as boolean[];
  const passed = hasMajority(votes);
  s.rounds.push({
    comb: combNow(s),
    leader: s.leader,
    crew: s.crew,
    votes,
    passed,
    leans: s.leans,
    cards: null,
  });
  s.ballots = [];
  if (passed) s.phase = 'fill';
  else if (rejected(s) >= TRIES) s.ending = 'stalled';
  else nextLeader(s);
}

export function fill(s: State, seat: number, sour: unknown, random: Random) {
  if (s.phase !== 'fill') refuse('No crew is out');
  if (typeof sour !== 'boolean') refuse('Choose a card');
  if (sour && !isWasp(s.roles[seat])) refuse('Bees always fill the comb');
  castVote(s.ballots, seat, sour);
  if (turn(s).length) return;
  const n = s.roles.length;
  const r = s.rounds[s.rounds.length - 1];
  r.cards = anonymousVotes(s.ballots, random);
  for (const b of s.ballots) s.mine[b.seat][r.comb] = b.vote;
  s.ballots = [];
  const { good, bad } = score(s, n);
  if (bad >= GOAL) s.ending = 'soured';
  else if (good >= GOAL) s.phase = 'guess';
  else nextLeader(s);
}

export function guess(s: State, target: unknown) {
  if (s.phase !== 'guess') refuse('It is not time to guess');
  if (!isSeat(target, s.roles.length)) refuse('Pick a player');
  if (isWasp(s.roles[target])) refuse('Pick a bee');
  s.guess = target;
  s.ending = s.roles[target] === 'scout' ? 'caught' : 'filled';
}

export function view(s: State, me: number | null): View {
  const seen = cast.see(s.roles, me, (i) => {
    if (s.ending) return true;
    if (s.phase !== 'guess' || !isWasp(s.roles[i])) return false;
    return s.roles[i] === 'stinger' ? 'stinger' : 'foe';
  });
  const combs = combNow(s);
  return {
    seats: s.roles.map((_, i) => ({
      seen: seen[i],
      stance: s.stances[i],
      lean: s.leans[i],
      claim: s.claims[i],
      named: s.named[i],
      done: s.phase === 'talk' ? s.spoke[i] : hasVoted(s.ballots, i),
    })),
    special: s.special,
    talk: s.talk,
    lot: s.lot,
    phase: s.phase,
    leader: s.leader,
    crew: s.crew,
    rounds: s.rounds,
    ballot: s.ballots.find((b) => b.seat === me)?.vote ?? null,
    mine: Array.from({ length: combs }, (_, c) => (me === null ? null : (s.mine[me][c] ?? null))),
    guess: s.guess,
    ending: s.ending,
  };
}
