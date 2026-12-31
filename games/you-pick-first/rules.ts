import { type Random, type Result, refuse, type Seat } from 'zolvery';

/** How many tokens of each kind fill a row. */
export const SIZE = [2, 3, 4, 5];
/** What each full row of that kind scores. */
export const PRIZE = [3, 5, 8, 12];
/** How many tokens of each kind are in the bag. */
export const SUPPLY = [8, 9, 10, 10];
export const KINDS = [0, 1, 2, 3];
export const ROUNDS = 8;
export const DRAW = 4;

export interface Split {
  /** Who split. */
  by: Seat;
  piles: number[][];
  /** The pile the other player took. */
  took: number;
}

export interface State {
  /** Tokens each seat holds, by kind. */
  held: number[][];
  /** Splits finished so far. */
  round: number;
  /** The tokens to split now. */
  draw: number[];
  /** The two piles on offer, once split. */
  piles: number[][] | null;
  /** The tokens for the next split. */
  next: number[];
  /** Tokens still unseen in the bag, by kind. */
  bag: number[];
  last: Split | null;
}

export const splitter = (round: number): Seat => round % 2;
export const acting = (s: State): Seat => (s.piles ? 1 - splitter(s.round) : splitter(s.round));
export const over = (s: State) => s.round >= ROUNDS;

export const rows = (n: number, k: number) => Math.floor(n / SIZE[k]);
export const worth = (n: number, k: number) => rows(n, k) * PRIZE[k];
export function score(held: readonly number[]) {
  let v = 0;
  for (let k = 0; k < 4; k++) v += Math.floor(held[k] / SIZE[k]) * PRIZE[k];
  return v;
}
export const scores = (s: State) => s.held.map(score);

export function plus(held: readonly number[], tokens: readonly number[]) {
  const out = held.slice();
  for (const k of tokens) out[k]++;
  return out;
}

const sorted = (t: number[]) => t.slice().sort((a, b) => a - b);

function pull(bag: number[], random: Random) {
  const out: number[] = [];
  let left = bag.reduce((x, y) => x + y, 0);
  while (out.length < DRAW) {
    let n = random.int(0, left - 1);
    let k = 0;
    while (n >= bag[k]) n -= bag[k++];
    bag[k]--;
    left--;
    out.push(k);
  }
  return sorted(out);
}

export function start(random: Random): State {
  const bag = SUPPLY.slice();
  const draw = pull(bag, random);
  const next = pull(bag, random);
  return {
    held: [
      [0, 0, 0, 0],
      [0, 0, 0, 0],
    ],
    round: 0,
    draw,
    piles: null,
    next,
    bag,
    last: null,
  };
}

/** Puts the tokens at these places of the draw in the first pile and the rest in the second. */
export function split(s: State, at: unknown) {
  if (s.piles) refuse('The piles are already split');
  if (
    !Array.isArray(at) ||
    !at.every((i) => Number.isInteger(i) && i >= 0 && i < DRAW) ||
    new Set(at).size !== at.length
  )
    refuse('Choose tokens for each pile');
  if (at.length < 1 || at.length > DRAW - 1) refuse('Each pile needs at least one token');
  s.piles = [s.draw.filter((_, i) => at.includes(i)), s.draw.filter((_, i) => !at.includes(i))];
}

export function take(s: State, seat: Seat, pile: unknown, random: Random) {
  if (!s.piles) refuse('Wait for the piles to be split');
  if (pile !== 0 && pile !== 1) refuse('Pick one of the two piles');
  const piles = s.piles;
  s.held = s.held.map((h, i) => plus(h, piles[i === seat ? pile : 1 - pile]));
  s.last = { by: 1 - seat, piles, took: pile };
  s.piles = null;
  s.round++;
  s.draw = s.next;
  s.bag = s.bag.slice();
  s.next = s.round < ROUNDS - 1 ? pull(s.bag, random) : [];
}

export function outcome(s: State): Result | null {
  if (!over(s)) return null;
  const [a, b] = scores(s);
  return { winners: a === b ? [] : [a > b ? 0 : 1] };
}

/** Every different way to split four tokens, as places for the first pile. */
export function splits(draw: readonly number[]): number[][] {
  const seen = new Set<string>();
  const out: number[][] = [];
  for (let m = 1; m < 8; m++) {
    const at: number[] = [];
    let a = '';
    let b = '';
    for (let i = 0; i < DRAW; i++) {
      if (m & (1 << i)) {
        at.push(i);
        a += draw[i];
      } else b += draw[i];
    }
    const key = a < b ? `${a}|${b}` : `${b}|${a}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(at);
  }
  return out;
}
