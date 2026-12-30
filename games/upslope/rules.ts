import { type Random, refuse, type Seat } from 'zolvery';

export const STACKS = 5;
export const HEIGHT = 4;
export const TILES = STACKS * HEIGHT;

export interface State {
  /** Each stack from the bottom up. The last tile is on top. */
  stacks: number[][];
  /** Tiles each seat has taken, in order. */
  taken: number[][];
  scores: number[];
  turn: Seat;
  /** The stack just taken from. */
  last: number | null;
}

export function start(random: Random): State {
  const tiles = random.shuffle(Array.from({ length: TILES }, (_, i) => (i % 10) + 1));
  return {
    stacks: Array.from({ length: STACKS }, (_, i) => tiles.slice(i * HEIGHT, (i + 1) * HEIGHT)),
    taken: [[], []],
    scores: [0, 0],
    turn: 0,
    last: null,
  };
}

export const top = (stack: readonly number[]) => stack[stack.length - 1] ?? 0;
/** The tile a seat must climb above. Zero before its first. */
export const step = (s: State, seat: Seat) => top(s.taken[seat]);
export const gain = (tile: number, from: number) => (tile > from ? tile : 0);
export const left = (s: State) => TILES - s.taken[0].length - s.taken[1].length;
export const choices = (s: State) => s.stacks.flatMap((st, i) => (st.length ? [i] : []));

export function take(s: State, seat: Seat, at: unknown) {
  if (typeof at !== 'number' || !Number.isInteger(at) || at < 0 || at >= STACKS)
    refuse('Pick a stack');
  const stack = s.stacks[at];
  if (!stack.length) refuse('That stack is empty');
  const tile = top(stack);
  s.scores[seat] += gain(tile, step(s, seat));
  s.stacks[at] = stack.slice(0, -1);
  s.taken[seat] = [...s.taken[seat], tile];
  s.last = at;
  s.turn = 1 - seat;
}
