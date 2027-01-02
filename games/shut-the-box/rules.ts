import {
  bestOf,
  chanceOf,
  countOf,
  diceTotals,
  endTurn,
  penalize,
  type Random,
  type Result,
  type RoundTally,
  refuse,
  rollDice,
  roundsResult,
  type Seat,
  type Strength,
  startRounds,
  sumDice,
  sumsTo,
} from 'zolvery';
import { expected } from './odds';

export const TILES = [1, 2, 3, 4, 5, 6, 7, 8, 9];
export const DAILY_ROUNDS = 3;
/** With this many points or fewer left open, one die is rolled. */
export const ONE_DIE = 6;

export interface Ended {
  seat: Seat;
  /** Tiles left open. */
  open: number[];
  /** The roll nothing added up to. Empty when the box was shut. */
  dice: number[];
  points: number;
}

export interface State {
  tally: RoundTally;
  /** Tiles still open. */
  open: number[];
  /** The dice waiting to be matched. Empty before a roll. */
  dice: number[];
  /** The tiles shut last this turn. */
  shut: number[];
  rolls: number;
  throws: number;
  /** Turns finished. */
  turns: number;
  last: Ended | null;
}

export const usualRounds = (seats: number) => (seats <= 2 ? 3 : 2);

export function start(seats: number, rounds: number): State {
  return {
    tally: startRounds(seats, { rounds, rotate: true }),
    open: TILES.slice(),
    dice: [],
    shut: [],
    rolls: 0,
    throws: 0,
    turns: 0,
    last: null,
  };
}

export const diceFor = (open: readonly number[]) => (sumDice(open) <= ONE_DIE ? 1 : 2);

/** Every group of open tiles that adds up to `total`. */
export const ways = (open: readonly number[], total: number): number[][] =>
  sumsTo(open, total, (t) => t).map((w) => w.slice().sort((a, b) => a - b));

function finish(s: State, random: Random) {
  // Each turn uses up the same chance, so a daily seed gives everyone the same rolls.
  for (let r = s.rolls; r < TILES.length; r++) rollDice(random, 2);
  const points = sumDice(s.open);
  penalize(s.tally, s.tally.turn, points);
  s.last = { seat: s.tally.turn, open: s.open, dice: s.dice, points };
  s.turns++;
  endTurn(s.tally);
  s.open = s.tally.over ? s.open : TILES.slice();
  s.dice = [];
  s.shut = [];
  s.rolls = 0;
}

export function roll(s: State, random: Random) {
  if (s.dice.length) refuse('Shut tiles first');
  s.dice = rollDice(random, 2).slice(0, diceFor(s.open));
  s.rolls++;
  s.throws++;
  if (!ways(s.open, sumDice(s.dice)).length) finish(s, random);
}

export function shut(s: State, tiles: unknown, random: Random) {
  if (!s.dice.length) refuse('Roll first');
  if (!Array.isArray(tiles) || !tiles.length || tiles.length > TILES.length)
    refuse('Choose tiles to shut');
  const picked: number[] = [];
  for (const t of tiles) {
    if (!s.open.includes(t) || picked.includes(t)) refuse('That tile is not open');
    picked.push(t);
  }
  const total = sumDice(s.dice);
  if (sumDice(picked) !== total) refuse(`Choose tiles that add up to ${total}`);
  s.open = s.open.filter((t) => !picked.includes(t));
  s.shut = picked.sort((a, b) => a - b);
  s.dice = [];
  if (!s.open.length) finish(s, random);
}

export function outcome(s: State): Result | null {
  const t = s.tally;
  if (!t.over) return null;
  if (t.scores.length === 1)
    return { winners: [0], label: t.scores[0] ? `${countOf(t.scores[0])} left` : 'Shut every box' };
  return roundsResult(t);
}

const mask = (tiles: readonly number[]) => tiles.reduce((m, t) => m | (1 << (t - 1)), 0);
const ONE = diceTotals(1);
const TWO = diceTotals(2);

/** The chance that the next roll can be matched. */
function safety(open: readonly number[]) {
  const odds = diceFor(open) === 1 ? ONE : TWO;
  return chanceOf(
    odds,
    odds.filter((o) => ways(open, o.value).length).map((o) => o.value),
  );
}

export function choose(s: State, strength: Strength, random: Random): number[] {
  const all = ways(s.open, sumDice(s.dice));
  if (all.length === 1) return all[0];
  if (strength === 'easy') return random.pick(all);
  const rest = (w: number[]) => s.open.filter((t) => !w.includes(t));
  if (strength === 'medium') return bestOf(all, (w) => safety(rest(w)) - w.length * 0.01, random)!;
  return bestOf(all, (w) => -expected(mask(rest(w))))!;
}
