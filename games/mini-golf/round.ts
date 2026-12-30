import { checkShot, type Point, type Replays, remember, replays, type ShotPlay } from 'zolvery';
import { COURSES, ground } from './course';

/** Strokes allowed on one hole. */
export const MOST = 6;

export interface Putt extends ShotPlay {
  hole: number;
  /** Strokes on this hole after the putt. */
  strokes: number;
  /** Every seat's total before the putt. */
  totals: number[];
  /** Strokes on this hole and balls of every seat before the putt. */
  counts: number[];
  others: (Point | null)[];
  end: 'in' | 'wet' | 'out' | null;
}

export interface State {
  /** Indexes of the holes played. */
  holes: number[];
  at: number;
  balls: (Point | null)[];
  strokes: number[];
  /** Finished holes per seat. */
  cards: number[][];
  turn: number;
  over: boolean;
  replays: Replays<Putt>;
}

export const dist = (a: Point, b: Point) =>
  Math.sqrt((a[0] - b[0]) * (a[0] - b[0]) + (a[1] - b[1]) * (a[1] - b[1]));
export const total = (card: number[]) => card.reduce((a, b) => a + b, 0);
export const parOf = (holes: number[]) => total(holes.map((h) => COURSES[h].par));
export const totals = (s: State) => s.cards.map((c, i) => total(c) + s.strokes[i]);

export function start(seats: number, holes: number[]): State {
  const tee = COURSES[holes[0]].tee;
  return {
    holes,
    at: 0,
    balls: Array.from({ length: seats }, () => [tee[0], tee[1]] as Point),
    strokes: Array(seats).fill(0),
    cards: Array.from({ length: seats }, () => []),
    turn: 0,
    over: false,
    replays: replays(),
  };
}

/** The ball farthest from the cup plays next. */
function next(s: State, first: number) {
  const cup = COURSES[s.holes[s.at]].cup;
  let best = -1;
  let far = -1;
  for (let k = 0; k < s.balls.length; k++) {
    const i = (first + k) % s.balls.length;
    const b = s.balls[i];
    if (!b) continue;
    const d = dist(b, cup);
    if (d > far) {
      far = d;
      best = i;
    }
  }
  return best;
}

export function putt(s: State, args: unknown) {
  const { x, y, power } = checkShot(args);
  const shot = { x, y, power };
  const hole = s.holes[s.at];
  const seat = s.turn;
  const from = s.balls[seat]!;
  const roll = ground(hole).roll([from], 0, shot);
  const drop = roll.drops[0];
  const play: Putt = {
    seat,
    from: [from],
    shot,
    hole,
    strokes: 0,
    totals: totals(s),
    counts: s.strokes.slice(),
    others: s.balls.map((b, i) => (i === seat ? null : b)),
    end: null,
  };
  s.strokes[seat]++;
  if (drop && drop.hole >= 0) play.end = 'in';
  else if (drop) {
    play.end = 'wet';
    s.strokes[seat]++;
  } else s.balls[seat] = roll.spots[0];
  if (play.end !== 'in' && s.strokes[seat] >= MOST) play.end = 'out';
  s.strokes[seat] = Math.min(MOST, s.strokes[seat]);
  play.strokes = s.strokes[seat];
  remember(s.replays, play, 24);
  if (play.end === 'in' || play.end === 'out') s.balls[seat] = null;

  const n = s.balls.length;
  const after = next(s, (seat + 1) % n);
  if (after >= 0) {
    s.turn = after;
    return;
  }
  for (let i = 0; i < n; i++) s.cards[i].push(s.strokes[i]);
  if (s.at === s.holes.length - 1) {
    s.over = true;
    s.strokes = s.strokes.map(() => 0);
    return;
  }
  // The best score on the last hole tees off first.
  let lead = 0;
  for (let i = 1; i < n; i++) if (s.strokes[i] < s.strokes[lead]) lead = i;
  s.at++;
  const tee = COURSES[s.holes[s.at]].tee;
  s.balls = s.balls.map(() => [tee[0], tee[1]] as Point);
  s.strokes = s.strokes.map(() => 0);
  s.turn = lead;
}

export function winners(s: State) {
  const t = s.cards.map(total);
  const low = Math.min(...t);
  return t.map((_, i) => i).filter((i) => t[i] === low);
}
