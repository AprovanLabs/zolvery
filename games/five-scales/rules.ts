import { type Random, type Result, refuse, type Seat } from 'zolvery';

/** What each scale is worth. */
export const PRIZES = [1, 2, 3, 4, 5];
/** How many weights wait at each scale. */
export const LENGTHS = [3, 3, 4, 5, 5];
export const SCALES = PRIZES.length;
export const WEIGHTS = 20;

export interface Scale {
  /** Weights still waiting, the next one first. */
  queue: number[];
  /** Total weight on each seat's side. */
  pans: number[];
}

export interface State {
  scales: Scale[];
  turn: Seat;
  last: { seat: Seat; at: number; weight: number } | null;
}

export const sum = (list: readonly number[]) => list.reduce((a, b) => a + b, 0);

export function start(random: Random): State {
  const all = random.shuffle(Array.from({ length: WEIGHTS }, (_, i) => (i % 9) + 1));
  let k = 0;
  return {
    scales: LENGTHS.map((n) => {
      k += n;
      return { queue: all.slice(k - n, k), pans: [0, 0] };
    }),
    turn: 0,
    last: null,
  };
}

/** The seat whose side is heavier, or null when level. */
export const leader = (pans: readonly number[]): Seat | null =>
  pans[0] === pans[1] ? null : pans[0] > pans[1] ? 0 : 1;

/** Whether the weights left can't change who wins this scale. */
export const settled = (s: Scale) =>
  !s.queue.length || Math.abs(s.pans[0] - s.pans[1]) > sum(s.queue);

/** Points each seat holds on scales that are settled. */
export function scores(s: State) {
  const out = [0, 0];
  s.scales.forEach((sc, i) => {
    const w = leader(sc.pans);
    if (w !== null && settled(sc)) out[w] += PRIZES[i];
  });
  return out;
}

export const choices = (s: State) => s.scales.flatMap((sc, i) => (sc.queue.length ? [i] : []));
/** The game ends once no weight left can change a scale. */
export const over = (s: State) => s.scales.every(settled);

export function take(s: State, seat: Seat, at: unknown) {
  if (typeof at !== 'number' || !Number.isInteger(at) || at < 0 || at >= SCALES)
    refuse('Pick a scale');
  const { queue, pans } = s.scales[at];
  if (!queue.length) refuse('That scale has no weights left');
  const weight = queue[0];
  const next = { queue: queue.slice(1), pans: pans.map((p, i) => (i === seat ? p + weight : p)) };
  s.scales = s.scales.map((sc, i) => (i === at ? next : sc));
  s.last = { seat, at, weight };
  s.turn = 1 - seat;
}

export function outcome(s: State): Result | null {
  if (!over(s)) return null;
  const [a, b] = scores(s);
  return { winners: a === b ? [] : [a > b ? 0 : 1] };
}
