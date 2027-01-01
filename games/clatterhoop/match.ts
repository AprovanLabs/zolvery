import { checkShot, leaders, type Replays, refuse, remember, replays, type Shot } from 'zolvery';
import { fly } from './alley';

export const BALLS = 9;
/** Balls each player rolls before handing over. */
export const PER_TURN = 3;
/** Extra turns each player gets to break a tie. */
export const EXTRA = 2;

export interface Play {
  seat: number;
  shot: Shot;
  ring: number;
  points: number;
  /** Which of this seat's balls it was, from 0. */
  n: number;
  /** Scores before this roll. */
  scores: number[];
  /** Whether this roll ended the seat's turn. */
  ends: boolean;
  /** Whether a tie after this roll earned extra balls. */
  extra: boolean;
}

export interface State {
  scores: number[];
  /** Points each ball earned, by seat. */
  rolls: number[][];
  /** Balls each seat gets. */
  balls: number;
  turn: number;
  over: boolean;
  replays: Replays<Play>;
}

export const start = (seats: number): State => ({
  scores: Array(seats).fill(0),
  rolls: Array.from({ length: seats }, () => []),
  balls: BALLS,
  turn: 0,
  over: false,
  replays: replays(),
});

export function roll(s: State, args: unknown) {
  const { x, y, power } = checkShot(args);
  if (y >= 0) refuse('Roll up the lane');
  const shot = { x, y, power };
  const seat = s.turn;
  const { ring, points } = fly(shot);
  const n = s.rolls[seat].length;
  const play: Play = {
    seat,
    shot,
    ring,
    points,
    n,
    scores: s.scores.slice(),
    ends: false,
    extra: false,
  };
  s.scores[seat] += points;
  s.rolls[seat].push(points);
  const many = s.scores.length > 1;
  if (many && (n + 1) % PER_TURN === 0) {
    play.ends = true;
    s.turn = (seat + 1) % s.scores.length;
  }
  if (s.rolls.every((r) => r.length >= s.balls)) {
    play.ends = true;
    if (many && leaders(s.scores).length > 1 && s.balls < BALLS + EXTRA * PER_TURN) {
      s.balls += PER_TURN;
      play.extra = true;
    } else s.over = true;
  }
  remember(s.replays, play, 8);
}
