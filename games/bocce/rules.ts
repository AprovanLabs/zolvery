// Bocce. Body 0 is the pallino. Balls 1 to 4 belong to side 0 and 5 to 8 to side 1.
import {
  alternateSides,
  checkShot,
  clampTo,
  type Point,
  type Random,
  type Replays,
  type Result,
  refuse,
  remember,
  replays,
  type Shot,
  type ShotPlay,
  type Spots,
  sideWinners,
  teamOf,
} from 'zolvery';
import { gap, H, JACK, JACK_FAR, JACK_NEAR, play, R, START } from './ground';

/** Balls each side throws in a round. */
export const EACH = 4;

export interface Throw extends Shot {
  /** Where across the court the throw starts. */
  at?: number;
  /** A high throw over the balls in the way. */
  lob?: boolean;
}

export interface Tally {
  side: number;
  points: number;
  /** The balls that score, nearest first. */
  balls: number[];
  /** How far the other side's nearest ball lies, or -1 when it has none. */
  edge: number;
}

export interface Play extends ShotPlay {
  shot: Throw;
  body: number;
  round: number;
  scores: number[];
  left: number[];
  tally?: Tally;
}

export interface State {
  spots: Spots;
  scores: number[];
  /** Balls each seat has left this round. */
  left: number[];
  turn: number;
  /** The seat that opened this round. */
  opener: number;
  round: number;
  goal: number;
  over: boolean;
  replays: Replays<Play>;
}

export const sideOf = (i: number) => (i <= EACH ? 0 : 1);
export const share = (seats: number) => (EACH * 2) / seats;
export const lane = (y: number) => Math.round(clampTo(y, R + 15, H - R - 15));
export const mostRounds = (goal: number) => goal + 3;

const fresh = (seats: number) => Array<number>(seats).fill(share(seats));
/** A clear court with the pallino somewhere in its far part. */
function empty(random: Random): Spots {
  const spots: Spots = Array(EACH * 2 + 1).fill(null);
  spots[JACK] = [random.int(JACK_NEAR, JACK_FAR), random.int(110, H - 110)];
  return spots;
}

export function start(goal: number, seats: number, random: Random): State {
  return {
    spots: empty(random),
    scores: [0, 0],
    left: fresh(seats),
    turn: 0,
    opener: 0,
    round: 1,
    goal,
    over: false,
    replays: replays(),
  };
}

/** Balls a side has left. */
export function sideLeft(left: readonly number[], side: number) {
  let n = 0;
  for (let i = side; i < left.length; i += 2) n += left[i];
  return n;
}

/** The body thrown next. */
export function nextBody(s: State) {
  const side = teamOf(s.turn);
  return 1 + side * EACH + EACH - sideLeft(s.left, side);
}

/** The nearest ball's side scores one for each ball nearer than the other side's best. */
export function tally(spots: readonly (Point | null)[]): Tally {
  const jack = spots[JACK];
  const out: Tally = { side: 0, points: 0, balls: [], edge: -1 };
  if (!jack) return out;
  const far: number[] = [];
  const best = [Infinity, Infinity];
  for (let i = 1; i < spots.length; i++) {
    const p = spots[i];
    far[i] = p ? gap(p, jack) : Infinity;
    const side = sideOf(i);
    if (far[i] < best[side]) best[side] = far[i];
  }
  if (best[0] === best[1]) return out;
  out.side = best[1] < best[0] ? 1 : 0;
  const edge = best[1 - out.side];
  if (edge < Infinity) out.edge = edge;
  for (let i = 1 + out.side * EACH; i <= EACH + out.side * EACH; i++)
    if (far[i] < edge) out.balls.push(i);
  out.balls.sort((a, b) => far[a] - far[b]);
  out.points = out.balls.length;
  return out;
}

/** The seat on `side` that throws next: partners take turns. */
function seatFor(s: State, side: number, after: number) {
  const n = s.left.length;
  let pick = -1;
  for (let k = 1; k <= n; k++) {
    const i = (after + k) % n;
    if (teamOf(i) === side && s.left[i] > 0 && (pick < 0 || s.left[i] > s.left[pick])) pick = i;
  }
  return pick;
}

export function check(args: unknown): Throw {
  const { x, y, power } = checkShot(args);
  if (x <= 0 || Math.abs(y) > x * 4) refuse('Throw toward the far end');
  const { at = H / 2, lob = false } = args as Throw;
  if (!Number.isInteger(at) || lane(at) !== at) refuse('Start on the throwing line');
  if (typeof lob !== 'boolean') refuse('Choose a roll or a lob');
  return lob ? { x, y, power, at, lob } : { x, y, power, at };
}

export function toss(s: State, args: unknown, random: Random) {
  const shot = check(args);
  const seat = s.turn;
  const side = teamOf(seat);
  const body = nextBody(s);
  const from = s.spots.slice();
  from[body] = [START, shot.at!];
  const p: Play = {
    seat,
    from,
    shot,
    body,
    round: s.round,
    scores: s.scores.slice(),
    left: s.left.slice(),
  };
  s.spots = play(from, body, shot).spots;
  s.left[seat]--;
  const t = tally(s.spots);
  const mine = sideLeft(s.left, side);
  const theirs = sideLeft(s.left, 1 - side);
  if (mine || theirs) {
    // The side that isn't nearest throws until it is, or runs out.
    let next = t.points ? 1 - t.side : 1 - side;
    if (!sideLeft(s.left, next)) next = 1 - next;
    s.turn = seatFor(s, next, seat);
  } else {
    p.tally = { ...t, edge: Math.round(t.edge) };
    s.scores[t.side] += t.points;
    const [a, b] = s.scores;
    const most = mostRounds(s.goal);
    if (s.scores[t.side] >= s.goal || (s.round >= most && a !== b) || s.round >= most + 3)
      s.over = true;
    else {
      // Whoever scored opens the next round. Partners take turns opening.
      const n = s.left.length;
      const opens = t.points ? t.side : teamOf(s.opener);
      s.opener = n > 2 ? (s.round % 2) * 2 + opens : opens;
      s.round++;
      s.spots = empty(random);
      s.left = fresh(n);
      s.turn = s.opener;
    }
  }
  remember(s.replays, p, 10);
}

export function outcome(s: State): Result | null {
  return s.over ? { winners: sideWinners(s.scores, alternateSides(s.left.length)) } : null;
}
