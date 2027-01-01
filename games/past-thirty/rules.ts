import {
  bestOf,
  endTurn,
  keptDice,
  lastTurn,
  openDice,
  penalize,
  type Random,
  type Reroll,
  type RoundTally,
  readRival,
  refuse,
  rerollTurn,
  rivalsOf,
  type Seat,
  type Strength,
  startRounds,
  sumDice,
} from 'zolvery';

export const DICE = 6;
export const GOAL = 30;

const climb = rerollTurn({ dice: DICE, lock: true, sort: true });
const hunt = rerollTurn({ dice: DICE, lock: true, least: 0, sort: true });

export interface Ended {
  seat: Seat;
  /** What the six kept dice added up to. */
  total: number;
  /** Dice showing the target face. */
  hits: number;
  /** Penalties handed out. */
  points: number;
  /** Who took them. */
  to: Seat | null;
  /** The dice as the turn ended. */
  dice: number[];
  kept: boolean[];
}

export interface State {
  tally: RoundTally;
  turn: Reroll;
  phase: 'climb' | 'hunt' | 'give';
  /** The face hunted for, once past 30. */
  target: number;
  /** The dice that took the climb past 30. */
  climbed: number[];
  turns: number;
  last: Ended | null;
}

export const usualRounds = (seats: number) => (seats <= 2 ? 5 : seats === 3 ? 4 : 3);

export function start(seats: number, rounds: number): State {
  return {
    tally: startRounds(seats, { rounds, rotate: true }),
    turn: climb.start(),
    phase: 'climb',
    target: 0,
    climbed: [],
    turns: 0,
    last: null,
  };
}

export const keptSum = (s: State) => sumDice(keptDice(s.turn));
export const hitsOf = (s: State) => (s.phase === 'climb' ? 0 : keptDice(s.turn).length);

function finish(s: State, total: number, hits: number, points: number, to: Seat | null) {
  if (to !== null) penalize(s.tally, to, points);
  s.last = { seat: s.tally.turn, total, hits, points, to, dice: s.turn.dice, kept: s.turn.kept };
  s.turns++;
  endTurn(s.tally);
  climb.reset(s.turn);
  s.phase = 'climb';
  s.target = 0;
  s.climbed = [];
}

function settle(s: State) {
  const total = keptSum(s);
  if (total > GOAL) {
    s.phase = 'hunt';
    s.target = total - GOAL;
    s.climbed = s.turn.dice;
    hunt.reset(s.turn);
    return;
  }
  const short = GOAL - total;
  finish(s, total, 0, short, short ? s.tally.turn : null);
}

function pay(s: State, to: Seat) {
  const hits = hitsOf(s);
  finish(s, GOAL + s.target, hits, hits * s.target, to);
}

export function roll(s: State, keep: unknown, random: Random) {
  if (s.phase === 'give') refuse('Choose who takes the penalties');
  if (s.phase === 'hunt') {
    hunt.roll(s.turn, [], random);
    const found = openDice(s.turn).filter((i) => s.turn.dice[i] === s.target);
    if (found.length) hunt.keep(s.turn, found);
    if (found.length && openDice(s.turn).length) return;
    if (!hitsOf(s)) finish(s, GOAL + s.target, 0, 0, null);
    else if (s.tally.scores.length === 2) pay(s, rivalsOf(s.tally)[0]);
    else s.phase = 'give';
    return;
  }
  climb.roll(s.turn, keep, random);
  const open = openDice(s.turn);
  if (open.length === 1) {
    climb.keep(s.turn, open);
    settle(s);
  }
}

/** Keeps every die left. */
export function keepAll(s: State) {
  if (s.phase !== 'climb') refuse('Roll for hits');
  climb.keep(s.turn, openDice(s.turn));
  settle(s);
}

export function give(s: State, to: unknown) {
  if (s.phase !== 'give') refuse('There are no penalties to give');
  pay(s, readRival(s.tally, s.tally.turn, to));
}

// Bots

/** Hits expected from hunting with this many dice. */
const HITS = [0, 0.167, 0.38, 0.643, 0.961, 1.336, 1.768];
/** What a climb is worth in hundredths with 1 to 5 dice left, for each sum kept. */
const WORTH = [
  -2150, -2050, -1950, -1850, -1750, -1650, -1550, -1450, -1350, -1250, -1150, -1050, -950, -850,
  -750, -650, -550, -450, -350, -250, -143, -29, 91, 219, 354, 495, -1776, -1676, -1576, -1476,
  -1376, -1276, -1176, -1076, -976, -876, -776, -676, -576, -476, -376, -274, -167, -53, 67, 194,
  326, -1358, -1258, -1158, -1058, -958, -858, -758, -658, -558, -458, -357, -253, -143, -28, 94,
  222, -916, -816, -716, -616, -516, -415, -312, -206, -93, 25, 149, -456, -354, -249, -138, -22,
  100,
];
const FROM = [0, 0, 26, 47, 63, 74];

const endWorth = (total: number) =>
  total <= GOAL ? total - GOAL : (total - GOAL) * HITS[DICE] * 0.8;

/** What a climb is worth with `sum` kept and `left` dice to roll. */
export const climbWorth = (sum: number, left: number) =>
  left ? WORTH[FROM[left] + sum - (DICE - left)] / 100 : endWorth(sum);

/** The highest `n` open dice. */
export const highest = (t: Reroll, n: number) =>
  openDice(t)
    .sort((a, b) => t.dice[b] - t.dice[a] || a - b)
    .slice(0, n);

function chooseKeep(s: State, strength: Strength, random: Random): number[] {
  const open = openDice(s.turn).length;
  const sum = keptSum(s);
  const counts = Array.from({ length: open }, (_, i) => i + 1);
  const faces = (n: number) => highest(s.turn, n).map((i) => s.turn.dice[i]);
  if (strength === 'hard') {
    const t = s.tally;
    const me = t.scores[t.turn];
    const best = Math.min(...rivalsOf(t).map((r) => t.scores[r]));
    const closing = t.round === t.rounds && lastTurn(t);
    const worth = (n: number) => {
      const total = sum + sumDice(faces(n));
      const left = open - n;
      if (!closing) return climbWorth(total, left);
      // On the very last turn only the lead matters.
      if (left) return climbWorth(total, left);
      const lead = best - me;
      if (total <= GOAL) return lead + total - GOAL > 0 ? 100 : lead + total - GOAL === 0 ? 50 : 0;
      return lead > 0 ? 100 : (total - GOAL) * HITS[DICE] + lead * 0.5;
    };
    return highest(s.turn, bestOf(counts, worth)!);
  }
  const bar = strength === 'easy' ? 4 : 5;
  const n = Math.max(1, faces(open).filter((f) => f >= bar).length);
  if (strength === 'easy' && random.next() < 0.3) return highest(s.turn, random.int(1, open));
  return highest(s.turn, n);
}

function chooseRival(s: State, strength: Strength, random: Random): Seat {
  const rivals = rivalsOf(s.tally);
  if (strength === 'easy') return random.pick(rivals);
  return bestOf(rivals, (r) => -s.tally.scores[r], random)!;
}

export type Play = ['roll', number[]] | ['keep'] | ['give', Seat];

export function choose(s: State, strength: Strength, random: Random): Play {
  if (s.phase === 'give') return ['give', chooseRival(s, strength, random)];
  if (s.phase === 'hunt' || !s.turn.dice.length) return ['roll', []];
  const keep = chooseKeep(s, strength, random);
  return keep.length === openDice(s.turn).length ? ['keep'] : ['roll', keep];
}
