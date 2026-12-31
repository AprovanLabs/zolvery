// The shapes cards are played in. Ranks run from 0 (a three) to 12 (a two).
import { type PlayingCard, rankValue, sortByRank } from 'zolvery';

export const RANKS_HELD = 13;
/** Twos are the highest cards and stay out of runs. */
export const TWO = 12;
export const SHORTEST_RUN = 3;

/** 0 for a three up to 12 for a two. */
export const power = (card: PlayingCard) => (rankValue(card) + 10) % 13;

export const sorted = (cards: readonly PlayingCard[]) => sortByRank(cards, { low: true, power });

/** A play without its suits. `rank` is the lowest rank in it. */
export interface Shape {
  run: boolean;
  rank: number;
  size: number;
}

/** Three or four of a kind, which beat every other shape. */
export const isBomb = (s: Shape) => !s.run && s.size >= 3;

export function count(cards: readonly PlayingCard[]): number[] {
  const c = Array<number>(RANKS_HELD).fill(0);
  for (const card of cards) c[power(card)]++;
  return c;
}

export function shapeOf(cards: readonly PlayingCard[]): Shape | null {
  const size = cards.length;
  if (!size) return null;
  const r = cards.map(power).sort((a, b) => a - b);
  if (r[size - 1] === r[0]) return size <= 4 ? { run: false, rank: r[0], size } : null;
  if (size < SHORTEST_RUN || r[size - 1] === TWO) return null;
  for (let i = 1; i < size; i++) if (r[i] !== r[i - 1] + 1) return null;
  return { run: true, rank: r[0], size };
}

export function tops(s: Shape, on: Shape | null): boolean {
  if (!on) return true;
  if (isBomb(s)) return !isBomb(on) || s.size > on.size || (s.size === on.size && s.rank > on.rank);
  return s.run === on.run && s.size === on.size && s.rank > on.rank;
}

/** Every shape in a hand that beats `on`, or every shape when leading. */
export function shapesIn(c: readonly number[], on: Shape | null): Shape[] {
  const out: Shape[] = [];
  for (let rank = 0; rank < RANKS_HELD; rank++) {
    const k = c[rank];
    if (!k) continue;
    for (let size = 1; size <= k; size++) {
      if (on) {
        if (size >= 3) {
          if (isBomb(on) && (size < on.size || (size === on.size && rank <= on.rank))) continue;
        } else if (on.run || size !== on.size || rank <= on.rank) continue;
      }
      out.push({ run: false, rank, size });
    }
  }
  if (on && !on.run) return out;
  const least = on ? on.size : SHORTEST_RUN;
  const most = on ? on.size : TWO;
  for (let rank = on ? on.rank + 1 : 0; rank + least <= TWO; rank++) {
    let size = 0;
    while (rank + size < TWO && c[rank + size] && size < most) {
      size++;
      if (size >= least) out.push({ run: true, rank, size });
    }
  }
  return out;
}

/** Adds a shape's cards to `c`, or takes them away with `by` -1. */
export function shift(c: number[], s: Shape, by: number) {
  if (s.run) for (let i = 0; i < s.size; i++) c[s.rank + i] += by;
  else c[s.rank] += by * s.size;
}

/** Cards from a sorted hand that make `shape`, using `prefer` first. */
export function cardsFor(
  hand: readonly PlayingCard[],
  s: Shape,
  prefer: readonly PlayingCard[] = [],
): PlayingCard[] {
  const pool = [...prefer, ...hand.filter((c) => !prefer.includes(c))];
  const out: PlayingCard[] = [];
  if (s.run) for (let i = 0; i < s.size; i++) out.push(pool.find((c) => power(c) === s.rank + i)!);
  else for (const c of pool) if (out.length < s.size && power(c) === s.rank) out.push(c);
  return sorted(out);
}

export const holds = (s: Shape, rank: number) =>
  s.run ? rank >= s.rank && rank < s.rank + s.size : rank === s.rank;

const LABELS = ['3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K', 'A', '2'];
export const label = (rank: number) => LABELS[rank];
const WORDS = ['jack', 'queen', 'king', 'ace'];
const one = (rank: number) => WORDS[rank - 8] ?? LABELS[rank];
const many = (rank: number) => (rank === 3 ? '6es' : `${one(rank)}s`);

/** The kind of play, such as "Pair" or "Run of 4". */
export function kindOf(s: Shape) {
  if (s.run) return `Run of ${s.size}`;
  return ['', 'Single', 'Pair', 'Three of a kind', 'Four of a kind'][s.size];
}

/** A short name for one play, such as "pair of 8s" or "king". */
export function nameOf(s: Shape) {
  if (s.run) return `${LABELS[s.rank]}–${LABELS[s.rank + s.size - 1]} run`;
  if (s.size === 1) return one(s.rank);
  if (s.size === 2) return `pair of ${many(s.rank)}`;
  return `${s.size === 3 ? 'three' : 'four'} ${many(s.rank)}`;
}

/** The same with an article, such as "an 8". */
export function aName(s: Shape) {
  const name = nameOf(s);
  if (isBomb(s)) return name;
  return `${/^(8|ace)/.test(name) ? 'an' : 'a'} ${name}`;
}

/** What it takes to beat `on`. */
export function needFor(on: Shape) {
  if (isBomb(on)) {
    if (on.size === 4) return on.rank === TWO ? '' : 'a higher four of a kind';
    return on.rank === TWO ? 'four of a kind' : 'a higher three of a kind';
  }
  const high = on.run ? on.rank + on.size === TWO : on.rank === TWO;
  if (high) return 'three of a kind';
  if (on.run) return `a higher run of ${on.size}`;
  return on.size === 1 ? 'a higher card' : 'a higher pair';
}

/** Why `cards` can't be played on `on`, or null when they can. */
export function problem(cards: readonly PlayingCard[], on: Shape | null): string | null {
  if (!cards.length) return 'Choose some cards first';
  const s = shapeOf(cards);
  if (!s) {
    if (cards.length >= SHORTEST_RUN && cards.some((c) => power(c) === TWO))
      return "2s can't go in a run";
    return 'Play a single, a pair, three or four of a kind, or a run';
  }
  if (tops(s, on)) return null;
  const need = needFor(on!);
  return need ? `Play ${need}` : 'Nothing beats four 2s';
}
