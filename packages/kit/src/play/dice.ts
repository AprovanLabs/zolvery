// Dice and the turns of games that race pieces along a track.
import type { Random, Seat } from '../api';
import { refuse } from '../core';

/** The values on a die's faces, or a count of faces numbered from 1. */
export type Faces = number | readonly number[];

const SIX: readonly number[] = [1, 2, 3, 4, 5, 6];
/** A die that counts 0 or 1, like a coin or a throwing stick. */
export const BINARY: readonly number[] = [0, 1];

const facesOf = (faces: Faces): readonly number[] =>
  typeof faces !== 'number'
    ? faces
    : faces === 6
      ? SIX
      : Array.from({ length: faces }, (_, i) => i + 1);

/** Throws `count` dice. */
export function rollDice(random: Random, count = 2, faces: Faces = 6): number[] {
  const out: number[] = [];
  for (let i = 0; i < count; i++)
    out.push(
      typeof faces === 'number' ? random.die(faces) : faces[random.int(0, faces.length - 1)],
    );
  return out;
}

export function sumDice(dice: readonly number[]): number {
  let n = 0;
  for (let i = 0; i < dice.length; i++) n += dice[i];
  return n;
}

/**
 * Counts the marked faces of two-sided dice. A throw with none marked counts
 * one more than there are dice, so four blank dice make 5. No dice count 0.
 */
export const countLots = (dice: readonly number[]): number =>
  dice.length ? sumDice(dice) || dice.length + 1 : 0;

/** Every count `countLots` can give for `count` dice, lowest first, with its chance. */
export const lotOdds = (count = 4): Odds<number>[] =>
  diceTotals(count, BINARY)
    .map(({ value, p }) => ({ value: value || count + 1, p }))
    .sort((a, b) => a.value - b.value);

/** The dice to play for a throw: a pair of equal dice is played twice over. */
export const withDoubles = (dice: readonly number[]): number[] =>
  dice.length === 2 && dice[0] === dice[1] ? [dice[0], dice[0], dice[0], dice[0]] : dice.slice();

export interface Odds<T> {
  value: T;
  /** Probability, from 0 to 1. */
  p: number;
}

/** Every distinct throw of `count` dice, ignoring order, with its chance. */
export function diceThrows(count = 2, faces: Faces = 6): Odds<number[]>[] {
  const f = facesOf(faces);
  const found = new Map<string, Odds<number[]>>();
  const p = 1 / f.length ** count;
  const now: number[] = [];
  const walk = () => {
    if (now.length === count) {
      const value = now.slice().sort((a, b) => a - b);
      const key = value.join();
      const known = found.get(key);
      if (known) known.p += p;
      else found.set(key, { value, p });
      return;
    }
    for (const v of f) {
      now.push(v);
      walk();
      now.pop();
    }
  };
  walk();
  return [...found.values()];
}

/** Every total `count` dice can show, lowest first, with its chance. */
export function diceTotals(count = 2, faces: Faces = 6): Odds<number>[] {
  const f = facesOf(faces);
  let sums = new Map<number, number>([[0, 1]]);
  for (let i = 0; i < count; i++) {
    const next = new Map<number, number>();
    for (const [s, p] of sums)
      for (const v of f) next.set(s + v, (next.get(s + v) ?? 0) + p / f.length);
    sums = next;
  }
  return [...sums].sort((a, b) => a[0] - b[0]).map(([value, p]) => ({ value, p }));
}

/** The chance that a throw lands on one of `values`. */
export function chanceOf(odds: readonly Odds<number>[], values: readonly number[]): number {
  let p = 0;
  for (const o of odds) if (values.includes(o.value)) p += o.p;
  return p;
}

// Tracks

/**
 * Where a piece lands after moving `by` squares from `from` on a track that
 * ends at `end`, or -1 when it overshoots and `exact` is required.
 */
export function stepAlong(from: number, by: number, end: number, exact = true): number {
  const to = from + by;
  if (to <= end) return to;
  return exact ? -1 : end;
}

/** Squares a side still has to travel. `track[i]` counts the pieces `i` squares along. */
export function distanceLeft(track: readonly number[], end = track.length - 1): number {
  let n = 0;
  for (let i = 0; i < end; i++) n += track[i] * (end - i);
  return n;
}

// Turns

export interface Throw {
  seat: Seat;
  dice: number[];
}

/** The part of a race game's state that `raceTurns` keeps. */
export interface Race {
  turn: Seat;
  /** The dice waiting to be played. Empty before the throw. */
  dice: number[];
  /** The latest throw, kept after it is played so it can still be shown. */
  thrown: Throw | null;
  /** Throws that allowed no move since the last one played. */
  passed: Throw[];
  /** How many throws have been made. */
  throws: number;
}

export const raceStart = (turn: Seat = 0): Race => ({
  turn,
  dice: [],
  thrown: null,
  passed: [],
  throws: 0,
});

export interface RaceRules<S extends Race> {
  seats?: number;
  roll(random: Random, state: S): number[];
  /** Whether the seat to move can play `state.dice`. */
  canMove(state: S): boolean;
  /**
   * Throws for the seat to move without waiting for `roll`. A function decides
   * each time, for games where a choice may come before the throw.
   */
  auto?: boolean | ((state: S) => boolean);
}

/** Most dead throws passed over in one go. */
const MAX_PASSES = 24;

/**
 * Runs the roll-and-move cycle of a race game. A throw that allows no move
 * passes the turn. Every function changes `state` in place.
 */
export function raceTurns<S extends Race>(rules: RaceRules<S>) {
  const seats = rules.seats ?? 2;
  const next = (s: S) => {
    s.turn = (s.turn + 1) % seats;
  };

  const give = (s: S, dice: number[]) => {
    s.dice = dice;
    s.thrown = { seat: s.turn, dice };
    s.throws++;
    if (rules.canMove(s)) return true;
    s.passed = s.passed.concat(s.thrown).slice(-6);
    s.dice = [];
    next(s);
    return false;
  };

  const auto = (s: S) => (typeof rules.auto === 'function' ? rules.auto(s) : !!rules.auto);
  const settle = (s: S, random: Random) => {
    for (let i = 0; i < MAX_PASSES && !s.dice.length && auto(s); i++)
      if (give(s, rules.roll(random, s))) return;
  };

  return {
    /** Throws now if `auto` allows. Call it once in `setup`. */
    start: settle,
    /** Throws for the seat to move. Refuses when dice are already waiting. */
    roll(s: S, random: Random) {
      if (s.dice.length) refuse('Play the dice you rolled');
      s.passed = [];
      if (!give(s, rules.roll(random, s))) settle(s, random);
    },
    /** Hands the seat to move a throw decided elsewhere, such as an opening roll. */
    give(s: S, dice: number[], random: Random) {
      if (!give(s, dice)) settle(s, random);
    },
    /** Refuses unless dice are waiting. */
    ready(s: S) {
      if (!s.dice.length) refuse('Roll first');
    },
    /** Ends the turn after a move. `again` keeps it with the same seat. */
    done(s: S, random: Random, again = false) {
      s.dice = [];
      s.passed = [];
      if (!again) next(s);
      settle(s, random);
    },
  };
}
