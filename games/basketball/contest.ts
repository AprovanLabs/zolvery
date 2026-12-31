import {
  checkShot,
  type Random,
  type Replays,
  refuse,
  remember,
  replays,
  type Shot,
  type ShotPlay,
} from 'zolvery';
import { COURTS, flight, handOf, type Outcome, SPOTS, WORTH } from './hoop';

/** Shots each player takes in a round. */
export const EACH = 2;
/** Most points a streak adds to a basket. */
export const MOST_STREAK = 3;

export interface Attempt extends Shot {
  spot: number;
}

export interface Throw extends ShotPlay {
  court: number;
  round: number;
  spot: number;
  /** Which of the round's shots this was, from 0. */
  nth: number;
  outcome: Outcome;
  points: number;
  /** Scores and streaks before the shot. */
  scores: number[];
  streaks: number[];
}

export interface State {
  /** The court of each round. */
  courts: number[];
  round: number;
  /** Shots the shooter has taken this round. */
  nth: number;
  turn: number;
  scores: number[];
  streaks: number[];
  /** Per seat: baskets, swishes, and the longest streak. */
  made: number[];
  swishes: number[];
  best: number[];
  over: boolean;
  replays: Replays<Throw>;
}

/** The first round is always open. Later rounds mix in defenders and beams. */
export function pickCourts(n: number, random: Random): number[] {
  const all = COURTS.map((_, i) => i);
  const open = random.shuffle(all.filter((i) => !COURTS[i].guard && !COURTS[i].beam));
  const tricky = random.shuffle(all.filter((i) => COURTS[i].guard || COURTS[i].beam));
  const rest = random.shuffle([...open.slice(1, 2), ...tricky.slice(0, n - 2)]);
  return [open[0], ...rest].slice(0, n);
}

export function start(seats: number, courts: number[]): State {
  const zero = () => Array<number>(seats).fill(0);
  return {
    courts,
    round: 0,
    nth: 0,
    turn: 0,
    scores: zero(),
    streaks: zero(),
    made: zero(),
    swishes: zero(),
    best: zero(),
    over: false,
    replays: replays(),
  };
}

/** Extra points the next basket earns after `streak` in a row. */
export const streakBonus = (streak: number) => Math.min(streak, MOST_STREAK);

export function pointsFor(spot: number, outcome: Outcome, streak: number) {
  if (outcome !== 'swish' && outcome !== 'bank' && outcome !== 'roll') return 0;
  return WORTH[spot] + (outcome === 'swish' ? 1 : 0) + streakBonus(streak);
}

export function shoot(s: State, args: unknown) {
  const { x, y, power } = checkShot(args);
  const spot = (args as Attempt).spot;
  if (!Number.isInteger(spot) || spot < 0 || spot >= SPOTS.length)
    refuse('Pick a spot to shoot from');
  const shot = { x, y, power };
  const seat = s.turn;
  const court = s.courts[s.round];
  const f = flight(court, spot, shot);
  const points = pointsFor(spot, f.outcome, s.streaks[seat]);
  remember(
    s.replays,
    {
      seat,
      from: [handOf(spot)],
      shot,
      court,
      round: s.round,
      spot,
      nth: s.nth,
      outcome: f.outcome,
      points,
      scores: s.scores.slice(),
      streaks: s.streaks.slice(),
    },
    8,
  );
  s.scores[seat] += points;
  if (f.made) {
    s.made[seat]++;
    s.streaks[seat]++;
    if (f.outcome === 'swish') s.swishes[seat]++;
    s.best[seat] = Math.max(s.best[seat], s.streaks[seat]);
  } else s.streaks[seat] = 0;

  if (++s.nth < EACH) return;
  s.nth = 0;
  if (++s.turn < s.scores.length) return;
  s.turn = 0;
  if (s.round === s.courts.length - 1) s.over = true;
  else s.round++;
}

export function winners(s: State) {
  const top = Math.max(...s.scores);
  return s.scores.map((_, i) => i).filter((i) => s.scores[i] === top);
}

/** Shots a seat has left. */
export function shotsLeft(s: State, seat: number) {
  if (s.over) return 0;
  const later = (s.courts.length - s.round - 1) * EACH;
  if (seat < s.turn) return later;
  return later + EACH - (seat === s.turn ? s.nth : 0);
}
