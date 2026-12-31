// The rules of On Balance, shared by the engine, the bots, and the view.
import {
  awaitingVotes,
  type Ballot,
  castVote,
  countVotes,
  forTable,
  hasVoted,
  hiddenRoles,
  mostVotes,
  privateVotes,
  type Random,
  refuse,
  seatOrder,
  votesBySeat,
} from 'zolvery';
import { OWN, ROUTES } from './valley';

export type Role = 'driver' | 'wrecker';

/** Wreckers know each other. */
export const cast = hiddenRoles<Role, Role>({
  sides: { driver: 'driver', wrecker: 'wrecker' },
  sees: (viewer, other) => (viewer === 'wrecker' && other === 'wrecker' ? other : null),
});

export const ROLE_NAMES: Record<Role, string> = { driver: 'Driver', wrecker: 'Wrecker' };

/** Safe crossings that win for the Drivers, and wrecked ones that win for the Wreckers. */
export const GOALS: Record<Role, number> = { driver: 3, wrecker: 2 };
/** Reports each player holds. */
export const HAND = 2;

export interface Table {
  wreckers: number;
  /** How many players get reports favoring the worse route. One entry is drawn each crossing. */
  astray: number[];
}

export const TABLES: Record<number, Table> = {
  4: { wreckers: 1, astray: [1, 1, 2] },
  5: { wreckers: 1, astray: [1, 2, 2, 2, 2, 3] },
  6: { wreckers: 2, astray: [1, 2, 2, 2, 2, 2, 3] },
  7: { wreckers: 2, astray: [2, 2, 3, 3, 3, 3] },
};
export const tableFor = (n: number) => forTable(TABLES, n);

/** A reason to take route `on` (0 or 1), worth `value`. */
export interface Report {
  on: number;
  value: number;
  text: number;
}

export interface Round {
  /** Indexes into `ROUTES`. */
  routes: number[];
  /** Whose vote breaks a tie. */
  leader: number;
  /** Each player's reports. Null where hidden. */
  hands: (Report[] | null)[];
  /** The report each player showed. Empty until everyone has chosen. */
  shown: Report[];
  /** The route each player voted for. Empty until everyone has voted. */
  votes: number[];
  /** The route taken. */
  taken: number | null;
  /** The better route. Hidden from drivers until the crossing. */
  safe: number | null;
  /** The sum of every report for each route. Only wreckers see it before the end. */
  totals: number[] | null;
}

export type Phase = 'argue' | 'vote';

export interface State {
  roles: Role[];
  /** A public number that differs between games. */
  lot: number;
  phase: Phase;
  order: number[];
  ballots: Ballot<number>[];
  rounds: Round[];
  winner: Role | null;
}

export interface View {
  roles: (Role | null)[];
  lot: number;
  phase: Phase;
  /** Who has chosen in this phase. */
  ready: boolean[];
  /** The viewer's own choice while others are still choosing. */
  mine: number | null;
  rounds: Round[];
  winner: Role | null;
}

export const current = (s: { rounds: Round[] }) => s.rounds[s.rounds.length - 1];

/** The sum of some reports for each route. */
export function sumOf(reports: readonly Report[]) {
  const t = [0, 0];
  for (const r of reports) t[r.on] += r.value;
  return t;
}
/** The route ahead in a pair of totals. */
export const favors = (t: readonly number[]) => (t[0] > t[1] ? 0 : 1);
/** How far a pair of totals leans toward route 0. */
export const lean = (t: readonly number[]) => t[0] - t[1];

/** The report of a hand that was kept back. */
export const kept = (hand: readonly Report[], shown: Report) =>
  hand[
    hand[0].on === shown.on && hand[0].value === shown.value && hand[0].text === shown.text ? 1 : 0
  ];
/** Whether a hand's holder argued against it. */
export const against = (hand: readonly Report[], shown: Report) => favors(sumOf(hand)) !== shown.on;

export const crossed = (r: Round) => r.taken !== null && r.taken === r.safe;
export function score(rounds: readonly Round[]) {
  let good = 0;
  let bad = 0;
  for (const r of rounds) {
    if (r.taken === null) continue;
    if (crossed(r)) good++;
    else bad++;
  }
  return { good, bad };
}

/** The route the votes choose. The leader's vote breaks a tie. */
export const decide = (votes: readonly number[], leader: number) =>
  mostVotes(votes) ?? votes[leader];
export const tied = (votes: readonly number[]) =>
  votes.length > 0 && countVotes(votes, 0) * 2 === votes.length;

/** The make-up of a hand: values for the route it favors and for the other. */
export interface Shape {
  win: number[];
  lose: number[];
  margin: number;
  /** How often it is dealt. */
  share: number;
}

/**
 * The hands in play. Most hold one report for each route, so their holder
 * can argue either way. The rest hold two for the same route.
 */
const DECK: [number[], number[], number][] = [
  [[3], [2], 5],
  [[3], [1], 2],
  [[2], [1], 4],
  [[1, 1], [], 3],
  [[2, 1], [], 4],
  [[3, 1], [], 1],
  [[2, 2], [], 1],
];
const total = (xs: number[]) => xs.reduce((t, x) => t + x, 0);
const MASS = total(DECK.map((d) => d[2]));
export const SHAPES: Shape[] = DECK.map(([win, lose, w]) => ({
  win,
  lose,
  margin: total(win) - total(lose),
  share: w / MASS,
}));

function draw(random: Random): Shape {
  let k = random.next();
  for (const s of SHAPES) {
    k -= s.share;
    if (k < 0) return s;
  }
  return SHAPES[0];
}

/**
 * One crossing's hands in seat order. At least one driver is always led
 * astray, and every wrecker holds a report for the worse route.
 */
export function deal(roles: readonly Role[], random: Random): Report[][] {
  const n = roles.length;
  const count = random.pick(tableFor(n).astray);
  const good = random.int(0, 1);
  let astray: number[] = [];
  let picked: Shape[] = [];
  for (let tries = 0; ; tries++) {
    astray = random.shuffle(seatOrder(n)).slice(0, count);
    if (!astray.some((i) => roles[i] === 'driver')) continue;
    let gap = 0;
    picked = roles.map((r, i) => {
      const wrong = astray.includes(i);
      let s = draw(random);
      if (tries > 200) s = SHAPES[wrong ? 0 : 1];
      else if (!wrong && r === 'wrecker') while (!s.lose.length) s = draw(random);
      gap += wrong ? -s.margin : s.margin;
      return s;
    });
    if (gap > 0) break;
  }

  // Each phrase is used once per route and value, the route's own first.
  const used = [0, 1].map(() =>
    [0, 1, 2].map(() => random.shuffle(Array.from({ length: OWN }, (_, i) => i))),
  );
  const spare = [0, 1, 2].map(() => random.int(0, 5));
  const text = (on: number, value: number) => used[on][value - 1].pop() ?? OWN + spare[value - 1]++;

  return picked.map((s, i) => {
    const to = astray.includes(i) ? 1 - good : good;
    const hand: Report[] = [];
    for (const value of s.win) hand.push({ on: to, value, text: text(to, value) });
    for (const value of s.lose) hand.push({ on: 1 - to, value, text: text(1 - to, value) });
    return hand.sort((x, y) => x.on - y.on || y.value - x.value);
  });
}

function open(s: State, leader: number, random: Random) {
  const k = s.rounds.length;
  const hands = deal(s.roles, random);
  const totals = sumOf(hands.flat());
  s.rounds.push({
    routes: [s.order[(2 * k) % ROUTES.length], s.order[(2 * k + 1) % ROUTES.length]],
    leader,
    hands,
    shown: [],
    votes: [],
    taken: null,
    safe: favors(totals),
    totals,
  });
  s.ballots = [];
  s.phase = 'argue';
}

export function setup(n: number, random: Random): State {
  const s: State = {
    roles: cast.deal(n, Array<Role>(tableFor(n).wreckers).fill('wrecker'), 'driver', random),
    lot: random.int(0, 1_000_000),
    phase: 'argue',
    order: random.shuffle(ROUTES.map((_, i) => i)),
    ballots: [],
    rounds: [],
    winner: null,
  };
  open(s, random.int(0, n - 1), random);
  return s;
}

export function turn(s: State): number[] {
  if (s.winner) return [];
  return awaitingVotes(s.ballots, seatOrder(s.roles.length));
}

/** Shows report `k` of the player's hand. */
export function show(s: State, seat: number, k: unknown) {
  if (s.phase !== 'argue') refuse('Everyone has already shown a report');
  if (typeof k !== 'number' || !Number.isInteger(k) || k < 0 || k >= HAND)
    refuse('Choose one of your reports');
  castVote(s.ballots, seat, k);
  if (turn(s).length) return;
  const r = current(s);
  r.shown = votesBySeat(s.ballots, s.roles.length).map((o, i) => r.hands[i]![o!]);
  s.ballots = [];
  s.phase = 'vote';
}

export function vote(s: State, seat: number, route: unknown, random: Random) {
  if (s.phase !== 'vote') refuse('It is not time to vote');
  if (route !== 0 && route !== 1) refuse('Choose one of the two routes');
  castVote(s.ballots, seat, route as number);
  if (turn(s).length) return;
  const n = s.roles.length;
  const r = current(s);
  r.votes = votesBySeat(s.ballots, n) as number[];
  r.taken = decide(r.votes, r.leader);
  s.ballots = [];
  const { good, bad } = score(s.rounds);
  if (good >= GOALS.driver) s.winner = 'driver';
  else if (bad >= GOALS.wrecker) s.winner = 'wrecker';
  else open(s, (r.leader + 1) % n, random);
}

export function view(s: State, me: number | null): View {
  const over = !!s.winner;
  const wrecker = me !== null && s.roles[me] === 'wrecker';
  return {
    roles: cast.see(s.roles, me, over),
    lot: s.lot,
    phase: s.phase,
    ready: s.roles.map((_, i) => hasVoted(s.ballots, i)),
    mine: privateVotes(s.ballots, me)[0]?.vote ?? null,
    rounds: s.rounds.map((r) => ({
      routes: r.routes,
      leader: r.leader,
      hands: r.hands.map((h, i) => (over || i === me ? h : null)),
      shown: r.shown,
      votes: r.votes,
      taken: r.taken,
      safe: r.taken !== null || wrecker ? r.safe : null,
      totals: over || wrecker ? r.totals : null,
    })),
    winner: s.winner,
  };
}
