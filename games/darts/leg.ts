import { type Point, type Replays, refuse, remember, replays } from 'zolvery';
import { EDGE, type Hit, hitAt, value } from './board';

export const DARTS = 3;
export const MOST_ROUNDS = 30;

export interface Throw {
  seat: number;
  at: Point;
  hit: Hit;
  /** Darts already in the board this turn. */
  before: Point[];
  /** Scores before this throw. */
  scores: number[];
  /** What this turn has scored so far. */
  sum: number;
  end: 'turn' | 'bust' | 'out' | null;
}

export interface State {
  scores: number[];
  /** Whether the last dart must be a double. */
  double: boolean;
  turn: number;
  round: number;
  /** Darts in the board this turn. */
  darts: Point[];
  /** The thrower's score when the turn began. */
  began: number;
  over: boolean;
  replays: Replays<Throw>;
}

export function start(seats: number, from: number, double: boolean): State {
  return {
    scores: Array(seats).fill(from),
    double,
    turn: 0,
    round: 1,
    darts: [],
    began: from,
    over: false,
    replays: replays(),
  };
}

export function judge(left: number, h: Hit, double: boolean): 'ok' | 'bust' | 'out' {
  const after = left - value(h);
  if (after === 0) return !double || h.times === 2 ? 'out' : 'bust';
  if (after < (double ? 2 : 0)) return 'bust';
  return 'ok';
}

export function toss(s: State, args: unknown) {
  const p = args as Point;
  if (
    !Array.isArray(p) ||
    p.length !== 2 ||
    !p.every((v) => Number.isInteger(v) && Math.abs(v) <= EDGE)
  )
    refuse('Throw at the board');
  const at: Point = [p[0], p[1]];
  const seat = s.turn;
  const hit = hitAt(at);
  const verdict = judge(s.scores[seat], hit, s.double);
  const play: Throw = {
    seat,
    at,
    hit,
    before: s.darts.slice(),
    scores: s.scores.slice(),
    sum: 0,
    end: null,
  };
  s.darts.push(at);
  if (verdict === 'bust') {
    s.scores[seat] = s.began;
    play.end = 'bust';
  } else {
    s.scores[seat] -= value(hit);
    play.sum = s.began - s.scores[seat];
    if (verdict === 'out') {
      play.end = 'out';
      s.over = true;
    } else if (s.darts.length === DARTS) play.end = 'turn';
  }
  remember(s.replays, play, 12);
  if (play.end === 'bust' || play.end === 'turn') {
    s.darts = [];
    s.turn = (seat + 1) % s.scores.length;
    if (s.turn === 0) s.round++;
    if (s.round > MOST_ROUNDS) s.over = true;
    s.began = s.scores[s.turn];
  }
}

export function winners(s: State) {
  const low = Math.min(...s.scores);
  return s.scores.map((_, i) => i).filter((i) => s.scores[i] === low);
}

const beds = (times: number, from = 20): Hit[] =>
  Array.from({ length: from }, (_, i) => ({ n: from - i, times }));
const SINGLES = beds(1);
const DOUBLES: Hit[] = [...beds(2), { n: 25, times: 2 }];
const TREBLES = beds(3);
const EASIEST: Hit[] = [...SINGLES, { n: 25, times: 1 }, ...DOUBLES, ...TREBLES];

/** The easiest single dart that finishes from `left`. */
export function finisher(left: number, double: boolean): Hit | null {
  return (double ? DOUBLES : EASIEST).find((h) => value(h) === left) ?? null;
}

/** A good bed to aim at with `left` to go. */
export function suggest(left: number, double: boolean, trebles = true): Hit {
  const now = finisher(left, double);
  if (now) return now;
  const big: Hit = { n: 20, times: trebles ? 3 : 1 };
  if (left > (trebles ? 110 : 70)) return big;
  // Leave an easy finish.
  const setups = trebles && left > 60 ? [...SINGLES, ...TREBLES] : SINGLES;
  for (const want of double ? [40, 32, 36, 24, 16, 20, 8, 4] : [20, 19, 18, 16, 12, 10]) {
    const h = setups.find((x) => left - value(x) === want);
    if (h) return h;
  }
  for (const h of setups) {
    const rest = left - value(h);
    if (rest > 1 && (!double || rest % 2 === 0) && finisher(rest, double)) return h;
  }
  return left > 61 ? big : { n: 1, times: 1 };
}
