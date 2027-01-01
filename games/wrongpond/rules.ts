import {
  awaitingVotes,
  type Ballot,
  countOf,
  entriesSeen,
  fillEntries,
  type Random,
  type Result,
  refuse,
  routes,
  type Seat,
  type Settings,
  seatOrder,
  submitEntry,
  togetherResult,
} from 'zolvery';
import { g, type Landmark, makeValley, type Valley, walk, wrongMarks } from './valley';

/** Most points in a round. */
export const BEST = 10;
/** Points a round the team needs on average. */
export const PAR = 7;
/** Longest route anyone may draw. */
export const LONGEST = 30;
export const SHORTEST = 3;

export interface Drawn {
  seat: Seat;
  /** Empty when the player was away. */
  route: number[];
  points: number;
}

export interface Round {
  guide: Seat;
  valley: Valley;
  drawn: Drawn[];
  points: number;
}

export interface State {
  seats: number;
  total: number;
  first: Seat;
  /** Mistakes on each map, or 0 for two or three. */
  mistakes: number;
  valley: Valley;
  entries: Ballot<number[]>[];
  rounds: Round[];
}

export interface View {
  seats: number;
  total: number;
  goal: number;
  guide: Seat;
  start: number;
  /** This viewer's map. */
  marks: Landmark[];
  /** The true route, for the guide alone. */
  route: number[] | null;
  /** How many mistakes the followers' map has. */
  mistakes: number;
  ready: boolean[];
  mine: number[] | null;
  rounds: Round[];
}

export function roundsFor(seats: number, length: string) {
  if (length === 'short') return 2;
  return seats === 2 ? 4 : seats;
}

export const goalFor = (rounds: number) => rounds * PAR;
export const scoreOf = (rounds: readonly Round[]) => rounds.reduce((n, r) => n + r.points, 0);

const deal = (mistakes: number, r: Random) => makeValley(r, mistakes || r.int(2, 3));

export function setup(seats: number, settings: Settings, r: Random): State {
  const mistakes = settings.mistakes === '2' ? 2 : settings.mistakes === '3' ? 3 : 0;
  return {
    seats,
    total: roundsFor(seats, String(settings.length)),
    first: r.int(0, seats - 1),
    mistakes,
    valley: deal(mistakes, r),
    entries: [],
    rounds: [],
  };
}

const guideOf = (s: State) => (s.first + s.rounds.length) % s.seats;
const followers = (s: State) => seatOrder(s.seats, guideOf(s)).slice(1);
const over = (s: State) => s.rounds.length >= s.total;

export const turn = (s: State): Seat[] => (over(s) ? [] : awaitingVotes(s.entries, followers(s)));

/** Cells of `marks`, for checking where a route may go. */
export function blocked(marks: readonly Landmark[]): boolean[] {
  const out = g.fill(false);
  for (const m of marks) out[m.at] = true;
  return out;
}

/** Why `route` can't be handed in, or ''. */
export function routeProblem(route: unknown, start: number, shut: readonly boolean[]): string {
  if (!Array.isArray(route) || route[0] !== start) return 'Start your route at the start';
  if (route.length - 1 < SHORTEST) return 'Draw a longer route first';
  if (route.length - 1 > LONGEST) return `A route has at most ${LONGEST} steps`;
  const seen = new Set<number>([start]);
  for (let k = 1; k < route.length; k++) {
    const c = route[k];
    if (!g.isCell(c) || walk(route[k - 1], c) !== 1) return 'Draw one unbroken route';
    if (seen.has(c)) return "A route can't cross itself";
    if (shut[c]) return 'Go around the landmarks';
    seen.add(c);
  }
  return '';
}

/** The cells from the end of `route` to `to` by a short way with few turns, or null. */
export function wayTo(route: readonly number[], to: number, shut: readonly boolean[]) {
  const head = route[route.length - 1];
  if (shut[to] || route.includes(to)) return null;
  const used = new Set(route);
  const before = route.length > 1 ? head - route[route.length - 2] : 0;
  const found = routes(g, to, {
    open: (c) => c === head || (!shut[c] && !used.has(c)),
    most: LONGEST - (route.length - 1),
  });
  if (found.steps[head] <= 0) return null;
  const out: number[] = [];
  let c = head;
  let dir = before;
  while (c !== to) {
    const next = g.neighbors(c).filter((n) => found.steps[n] === found.steps[c] - 1);
    const n = next.find((m) => m - c === dir) ?? next[0];
    dir = n - c;
    out.push(n);
    c = n;
  }
  return out;
}

const LUCK = 0.35;

/**
 * How closely a drawn route follows the true one, from 0 to `BEST`. A shared
 * cell counts in full and one a step away counts half, measured both ways so
 * that neither a short cut nor a long wander pays.
 */
export function matchOf(truth: readonly number[], drawn: readonly number[]): number {
  if (drawn.length < 2) return 0;
  const near = (route: readonly number[]) => {
    const credit = g.fill(0);
    for (let k = 1; k < route.length; k++)
      for (const n of g.neighbors(route[k])) if (!credit[n]) credit[n] = 1;
    for (let k = 1; k < route.length; k++) credit[route[k]] = 2;
    return credit;
  };
  const sum = (route: readonly number[], credit: number[]) => {
    let n = 0;
    for (let k = 1; k < route.length; k++) n += credit[route[k]];
    return n;
  };
  const got = sum(truth, near(drawn)) + sum(drawn, near(truth));
  const all = 2 * (truth.length + drawn.length - 2);
  // Any two routes across the valley share a little, so that much earns nothing.
  const share = Math.max(0, (got / all - LUCK) / (1 - LUCK));
  // Only a route that matches exactly earns full marks.
  return got === all ? BEST : Math.min(BEST - 1, Math.round(BEST * share));
}

function finish(s: State, r: Random) {
  const guide = guideOf(s);
  const drawn = s.entries
    .slice()
    .sort((a, b) => a.seat - b.seat)
    .map((e) => ({ seat: e.seat, route: e.vote, points: matchOf(s.valley.route, e.vote) }));
  const here = drawn.filter((d) => d.route.length);
  const points = here.length ? Math.round(here.reduce((n, d) => n + d.points, 0) / here.length) : 0;
  s.rounds.push({ guide, valley: s.valley, drawn, points });
  s.entries = [];
  if (!over(s)) s.valley = deal(s.mistakes, r);
}

export function draw(s: State, seat: Seat, route: number[], r: Random) {
  if (over(s)) refuse('The game is over');
  const why = routeProblem(route, s.valley.route[0], blocked(wrongMarks(s.valley)));
  if (why) refuse(why);
  if (submitEntry(s.entries, seat, route.slice(), followers(s))) finish(s, r);
}

/** Leaves out the routes still missing. */
export function carryOn(s: State, r: Random) {
  fillEntries(s.entries, followers(s), () => []);
  finish(s, r);
}

export function end(s: State): Result | null {
  if (!over(s)) return null;
  const score = scoreOf(s.rounds);
  const goal = goalFor(s.total);
  return togetherResult(
    s.seats,
    score,
    goal,
    score >= goal
      ? `Found the way with ${countOf(score)}`
      : `Lost in the valley with ${score} of ${countOf(goal)}`,
  );
}

export function view(s: State, seat: Seat | null): View {
  const guide = guideOf(s);
  const seen = entriesSeen(s.entries, s.seats, seat);
  const leads = seat === guide;
  return {
    seats: s.seats,
    total: s.total,
    goal: goalFor(s.total),
    guide,
    start: s.valley.route[0],
    // Watchers see what the followers see, so a stream gives nothing away.
    marks: leads ? s.valley.marks : wrongMarks(s.valley),
    route: leads ? s.valley.route : null,
    mistakes: s.valley.mistakes.length,
    ready: seen.ready,
    mine: seat === null ? null : seen.entries[seat],
    rounds: s.rounds,
  };
}
