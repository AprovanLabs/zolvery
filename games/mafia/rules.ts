// The rules of Mafia, shared by the engine, the bots, and the view.
import {
  awaitingVotes,
  type Ballot,
  castVote,
  hasVoted,
  hiddenRoles,
  mostVotes,
  privateVotes,
  type Random,
  readClaim,
  readStance,
  readStatement,
  refuse,
  type Settings,
  type Stance,
  isSeat as seatIn,
  seatOrder,
  votesBySeat,
} from 'zolvery';

export type Role = 'mafia' | 'detective' | 'doctor' | 'town';
export type Claim = Exclude<Role, 'mafia'>;
export type Side = 'town' | 'mafia';
export type Phase = 'night' | 'talk' | 'vote';
export type { Stance };
export type ReportKind = 'mafia' | 'clear' | 'guarded';

export const ROLE_NAMES: Record<Role, string> = {
  mafia: 'Mafia',
  detective: 'Detective',
  doctor: 'Doctor',
  town: 'Townsperson',
};
export const CLAIMS: readonly Claim[] = ['town', 'detective', 'doctor'];
const REPORTS: readonly ReportKind[] = ['mafia', 'clear', 'guarded'];

/** The game is a draw when nobody has won after this many days. */
export const LAST_DAY = 10;

export interface Report {
  kind: ReportKind;
  target: number;
}
export interface Said extends Report {
  by: number;
  day: number;
}
export interface Statement {
  claim?: Claim | null;
  stance?: Stance | null;
  reports?: Report[];
}
export interface Out {
  day: number;
  how: 'night' | 'vote';
}
/** One finished day. */
export interface Past {
  stances: (Stance | null)[];
  /** The seat each player voted for, or null for a skip or a player already out. */
  votes: (number | null)[];
  out: number | null;
}
/** What one player did on one night, and what came of it. */
export interface Deed {
  day: number;
  target: number;
  /** Detective: whether the target is Mafia. Doctor: whether the guard stopped an attack. */
  hit: boolean;
}

export interface State {
  roles: Role[];
  out: (Out | null)[];
  claims: (Claim | null)[];
  /** Players who gave up a claim to be the Detective or the Doctor. */
  shifted: boolean[];
  day: number;
  phase: Phase;
  /** Whether the Mafia strike on the first night. */
  early: boolean;
  /** Whether players make statements in turn before each vote. */
  talk: boolean;
  reveal: boolean;
  /** The seat that speaks first on day 1. */
  first: number;
  /** This night's picks or this day's votes, in the order they were made. */
  picks: Ballot[];
  /** Players still to speak today, in order. */
  queue: number[];
  stances: (Stance | null)[];
  reports: Said[];
  /** Who was killed last night. */
  victim: number | null;
  past: Past[];
  deeds: Deed[][];
  winner: Side | 'none' | null;
}

export interface Seat {
  role: Role | null;
  out: Out | null;
  claim: Claim | null;
  shifted: boolean;
  stance: Stance | null;
  /** Whether this player has acted in the current phase. */
  done: boolean;
}

export interface View {
  seats: Seat[];
  day: number;
  phase: Phase;
  mafia: number;
  early: boolean;
  talk: boolean;
  reveal: boolean;
  speaker: number | null;
  reports: Said[];
  victim: number | null;
  past: Past[];
  /** The viewer's own nights. */
  deeds: Deed[];
  /** Picks the viewer may see: their own, and those of fellow Mafia at night. */
  picks: Ballot[];
  winner: Side | 'none' | null;
}

export const mafiaFor = (n: number) => (n <= 6 ? 1 : n <= 9 ? 2 : 3);
export const cast = hiddenRoles<Role, Side>({
  sides: { mafia: 'mafia', detective: 'town', doctor: 'town', town: 'town' },
  sees: (viewer, other) => (viewer === 'mafia' && other === 'mafia' ? other : null),
});
export const sideOf = cast.side;
export const strikes = (s: { early: boolean; day: number }) => s.early || s.day > 1;

export function setup(n: number, settings: Settings, random: Random): State {
  const roles: Role[] = [...Array<Role>(mafiaFor(n)).fill('mafia'), 'detective', 'doctor'];
  const each = <T>(v: () => T) => Array.from({ length: n }, v);
  return {
    roles: cast.deal(n, roles, 'town', random),
    out: each(() => null),
    claims: each(() => null),
    shifted: each(() => false),
    day: 1,
    phase: 'night',
    early: settings.opening !== 'quiet',
    talk: settings.talk !== 'aloud',
    reveal: settings.reveal !== false,
    first: random.int(0, n - 1),
    picks: [],
    queue: [],
    stances: each(() => null),
    reports: [],
    victim: null,
    past: [],
    deeds: each(() => []),
    winner: null,
  };
}

const living = (s: State) => s.roles.flatMap((_, i) => (s.out[i] ? [] : [i]));

export function turn(s: State): number[] {
  if (s.winner) return [];
  if (s.phase === 'talk') return s.queue.slice(0, 1);
  return awaitingVotes(s.picks, living(s));
}

// Shared legality, read from a view so the engine and the view agree.

/** Whether `me` may pick `target` tonight. */
export function canPick(v: View, me: number, target: number): boolean {
  const t = v.seats[target];
  if (!t || t.out) return false;
  const role = v.seats[me].role;
  if (role === 'doctor') {
    const last = v.deeds[v.deeds.length - 1];
    return !last || last.target !== target || !strikes({ early: v.early, day: last.day });
  }
  if (target === me) return false;
  return !(role === 'mafia' && t.role === 'mafia');
}

export const canVote = (v: View, me: number, target: number) =>
  target !== me && !!v.seats[target] && !v.seats[target].out;

/** How many findings a claimed Detective may still report. */
export const findingsLeft = (v: View, me: number) =>
  v.day - v.reports.filter((r) => r.by === me && r.kind !== 'guarded').length;

/** Whether `target` was in the game last night. */
export function wasThere(v: View, target: number) {
  const out = v.seats[target]?.out;
  return !!v.seats[target] && (!out || (out.day === v.day && out.how === 'night'));
}

export function canReport(v: View, me: number, claim: Claim | null, r: Report): boolean {
  if (!v.seats[r.target]) return false;
  if (r.kind === 'guarded') return claim === 'doctor' && strikes(v) && wasThere(v, r.target);
  return (
    claim === 'detective' &&
    r.target !== me &&
    !v.reports.some((o) => o.by === me && o.target === r.target && o.kind !== 'guarded')
  );
}

// Moves

const isSeat = (s: State, x: unknown): x is number => seatIn(x, s.roles.length);
const isObj = (x: unknown): x is Record<string, any> =>
  typeof x === 'object' && x !== null && !Array.isArray(x);

function judge(s: State) {
  const alive = living(s);
  const bad = alive.filter((i) => s.roles[i] === 'mafia').length;
  if (bad === 0) s.winner = 'town';
  else if (bad >= alive.length - bad) s.winner = 'mafia';
}

export function act(s: State, seat: number, target: unknown) {
  if (s.phase !== 'night') refuse('It is daytime');
  if (!isSeat(s, target)) refuse('Pick a player');
  if (!canPick(view(s, seat), seat, target)) refuse("You can't pick that player tonight");
  castVote(s.picks, seat, target);
  if (turn(s).length) return;

  const picked = votesBySeat(s.picks, s.roles.length);
  const pick = (i: number) => picked[i]!;
  const alive = living(s);
  const hit = strikes(s)
    ? // A tie goes to the one picked most recently.
      mostVotes(
        s.picks.filter((p) => s.roles[p.seat] === 'mafia').map((p) => p.vote),
        'latest',
      )
    : null;
  const doctor = alive.find((i) => s.roles[i] === 'doctor');
  const saved = hit !== null && doctor !== undefined && pick(doctor) === hit;
  for (const i of alive) {
    const t = pick(i);
    const role = s.roles[i];
    const deed = { day: s.day, target: role === 'mafia' && hit !== null ? hit : t, hit: false };
    if (role === 'detective') deed.hit = s.roles[t] === 'mafia';
    if (role === 'doctor') deed.hit = saved;
    if (role === 'mafia') deed.hit = hit !== null && !saved;
    s.deeds[i].push(deed);
  }
  s.victim = saved ? null : hit;
  if (s.victim !== null) s.out[s.victim] = { day: s.day, how: 'night' };
  s.picks = [];
  s.stances = s.roles.map(() => null);
  judge(s);
  if (s.winner) return;
  if (!s.talk) {
    s.phase = 'vote';
    return;
  }
  s.queue = seatOrder(s.roles.length, s.first + s.day - 1).filter((i) => !s.out[i]);
  s.phase = 'talk';
}

export function speak(s: State, seat: number, given: unknown) {
  if (s.phase !== 'talk') refuse('It is not time to talk');
  const said = readStatement(given);
  const v = view(s, seat);
  const claim = readClaim(said.claim, CLAIMS);
  const now = claim ?? s.claims[seat];

  const stance = readStance(said.stance, s.roles.length);
  if (stance && !canVote(v, seat, stance.target)) refuse('Choose another player still in the game');

  const reports: Report[] = said.reports ?? [];
  if (!Array.isArray(reports) || reports.length > s.roles.length) refuse('Too much to report');
  let left = findingsLeft(v, seat);
  let guards = 1;
  const made: Said[] = [];
  for (const r of reports) {
    if (!isObj(r) || !REPORTS.includes(r.kind) || !isSeat(s, r.target))
      refuse('That report makes no sense');
    const { kind, target } = r;
    if (!canReport(v, seat, now, { kind, target }))
      refuse(
        kind === 'guarded'
          ? 'Only a claimed Doctor can say whom they guarded'
          : 'Only a claimed Detective can report a check, once per player',
      );
    if (kind === 'guarded') {
      if (guards-- <= 0) refuse('A Doctor guards one player a night');
    } else {
      if (made.some((m) => m.target === target)) refuse('Report each player once');
      if (left-- <= 0) refuse('A Detective checks one player a night');
    }
    made.push({ by: seat, day: s.day, kind, target });
  }

  const before = s.claims[seat];
  if (before && before !== 'town' && now !== before) s.shifted[seat] = true;
  s.claims[seat] = now;
  s.stances[seat] = stance;
  s.reports.push(...made);
  s.queue.shift();
  if (!s.queue.length) s.phase = 'vote';
}

/** The player a vote removes, or null. */
export const verdict = (votes: (number | null)[]) => mostVotes(votes);

export function vote(s: State, seat: number, target: unknown) {
  if (s.phase !== 'vote') refuse('It is not time to vote');
  if (target !== null) {
    if (!isSeat(s, target)) refuse('Vote for a player or skip');
    if (!canVote(view(s, seat), seat, target)) refuse('Vote for another player still in the game');
  }
  castVote(s.picks, seat, target as number | null);
  if (turn(s).length) return;
  const out = verdict(s.picks.map((p) => p.vote));
  const votes = votesBySeat(s.picks, s.roles.length);
  s.past.push({ stances: s.stances, votes, out });
  if (out !== null) s.out[out] = { day: s.day, how: 'vote' };
  s.picks = [];
  judge(s);
  if (s.winner) return;
  if (s.day >= LAST_DAY) {
    s.winner = 'none';
    return;
  }
  s.day++;
  s.phase = 'night';
  s.stances = s.roles.map(() => null);
}

export function view(s: State, me: number | null): View {
  const mine = me === null ? null : s.roles[me];
  const seen = cast.see(s.roles, me, (i) => !!s.winner || (s.reveal && !!s.out[i]));
  const n = s.roles.length;
  const spoke = (i: number) => s.phase === 'talk' && !s.out[i] && !s.queue.includes(i);
  return {
    seats: s.roles.map((_, i) => ({
      role: seen[i],
      out: s.out[i],
      claim: s.claims[i],
      shifted: s.shifted[i],
      stance: s.stances[i],
      done: s.phase === 'talk' ? spoke(i) : hasVoted(s.picks, i),
    })),
    day: s.day,
    phase: s.phase,
    mafia: mafiaFor(n),
    early: s.early,
    talk: s.talk,
    reveal: s.reveal,
    speaker: s.phase === 'talk' ? (s.queue[0] ?? null) : null,
    reports: s.reports,
    victim: s.victim,
    past: s.past,
    deeds: me === null ? [] : s.deeds[me],
    picks: privateVotes(
      s.picks,
      me,
      (i) => s.phase === 'night' && mine === 'mafia' && s.roles[i] === 'mafia',
    ),
    winner: s.winner,
  };
}
