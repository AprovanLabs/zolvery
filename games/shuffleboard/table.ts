// Table shuffleboard. Pucks 0 to 3 belong to seat 0 and 4 to 7 to seat 1.
import {
  arena,
  checkShot,
  type Point,
  type Replays,
  refuse,
  remember,
  replays,
  type Shot,
  type ShotPlay,
  type Spots,
} from 'zolvery';

export const W = 1000;
export const H = 420;
export const R = 28;
/** Where pucks are launched from. */
export const START = 70;
/** Lines a puck must clear to score 1, 2, and 3. */
export const LINES = [440, 640, 820];
export const EACH = 4;
export const MOST_ROUNDS = 20;

export const TABLE = arena({
  width: W,
  height: H,
  radius: R,
  reach: 1500,
  glide: 3.6,
  bounce: 0.92,
  edges: 'open',
});

export interface Tally {
  seat: number;
  points: number;
  /** The pucks that score. */
  pucks: number[];
}

export interface Play extends ShotPlay {
  /** Scores before this slide. */
  scores: number[];
  /** Pucks each seat had left before this slide. */
  left: number[];
  /** Whether the puck stopped short. */
  short: boolean;
  /** The round's tally, on its last slide. */
  tally?: Tally;
}

export interface State {
  spots: Spots;
  scores: number[];
  /** Pucks each seat has left this round. */
  left: number[];
  turn: number;
  round: number;
  goal: number;
  over: boolean;
  replays: Replays<Play>;
}

export interface Slide extends Shot {
  /** Where across the table the puck starts. */
  at?: number;
}

export const owner = (i: number) => (i < EACH ? 0 : 1);
/** The puck the seat to move slides next. */
export const nextPuck = (s: State) => s.turn * EACH + EACH - s.left[s.turn];
export const lane = (y: number) => Math.round(Math.max(R + 2, Math.min(H - R - 2, y)));

export function start(goal: number): State {
  return {
    spots: Array(EACH * 2).fill(null),
    scores: [0, 0],
    left: [EACH, EACH],
    turn: 0,
    round: 1,
    goal,
    over: false,
    replays: replays(),
  };
}

/** What a puck resting at `p` is worth. */
export function worth(p: Point): number {
  if (p[0] + R > W) return 4;
  let n = 0;
  for (const line of LINES) if (p[0] - R >= line) n++;
  return n;
}

/** Only the farthest puck's owner scores, for each puck beyond the other side's best. */
export function tally(spots: readonly (Point | null)[]): Tally {
  const best = [-1, -1];
  spots.forEach((p, i) => {
    if (p && p[0] > best[owner(i)]) best[owner(i)] = p[0];
  });
  const out: Tally = { seat: best[1] > best[0] ? 1 : 0, points: 0, pucks: [] };
  if (best[0] === best[1]) return out;
  spots.forEach((p, i) => {
    if (p && owner(i) === out.seat && p[0] > best[1 - out.seat]) {
      out.points += worth(p);
      out.pucks.push(i);
    }
  });
  return out;
}

export function slide(s: State, args: unknown) {
  const { x, y, power } = checkShot(args);
  if (x <= 0) refuse('Slide toward the far end');
  const at = (args as Slide).at ?? H / 2;
  if (!Number.isInteger(at) || lane(at) !== at) refuse('Start on the table');
  const shot = { x, y, power };
  const seat = s.turn;
  const body = nextPuck(s);
  const from = s.spots.slice();
  from[body] = [START, at];
  const rested = TABLE.roll(from, body, shot).spots;
  const mine = rested[body];
  const play: Play = {
    seat,
    from,
    shot,
    body,
    scores: s.scores.slice(),
    left: s.left.slice(),
    short: !!mine && !worth(mine),
  };
  s.spots = rested.map((p) => (p && worth(p) ? p : null));
  s.left[seat]--;
  s.turn = 1 - seat;
  if (!s.left[0] && !s.left[1]) {
    const t = tally(s.spots);
    play.tally = t;
    s.scores[t.seat] += t.points;
    if (s.scores[t.seat] >= s.goal || (s.round >= MOST_ROUNDS && s.scores[0] !== s.scores[1]))
      s.over = true;
    else if (s.round >= MOST_ROUNDS + 5) s.over = true;
    else {
      s.round++;
      s.spots = s.spots.map(() => null);
      s.left = [EACH, EACH];
      // Whoever scored slides first, which gives the other the last puck.
      if (t.points) s.turn = t.seat;
    }
  }
  remember(s.replays, play, 8);
}

export function winners(s: State) {
  const [a, b] = s.scores;
  return a === b ? [0, 1] : [a > b ? 0 : 1];
}
