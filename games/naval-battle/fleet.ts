// The waters, the fleet, and what one side knows about the other's.
import { grid, type Random } from 'zolvery';

export const SIZE = 10;
export const sea = grid(SIZE);

export const FLEET = [
  { name: 'Carrier', length: 5 },
  { name: 'Cruiser', length: 4 },
  { name: 'Frigate', length: 3 },
  { name: 'Submarine', length: 3 },
  { name: 'Cutter', length: 2 },
] as const;

export const HULLS = FLEET.reduce((n, s) => n + s.length, 0);

/** Where a ship lies. `at` is its leftmost or topmost cell. */
export interface Berth {
  at: number;
  down: boolean;
}
export type Fleet = Berth[];

export const fits = ({ at, down }: Berth, length: number) =>
  (down ? sea.row(at) : sea.col(at)) + length <= SIZE;

export const hull = ({ at, down }: Berth, length: number): number[] =>
  Array.from({ length }, (_, i) => at + i * (down ? SIZE : 1));

/** The index of the ship on each cell, or -1. */
export function chart(fleet: readonly (Berth | null)[]): number[] {
  const out = sea.fill(-1);
  fleet.forEach((b, i) => {
    if (b) for (const c of hull(b, FLEET[i].length)) out[c] = i;
  });
  return out;
}

/** Whether ship `i` can lie at `berth` beside the others. */
export function clear(fleet: readonly Berth[], i: number, berth: Berth): boolean {
  const { length } = FLEET[i];
  if (!fits(berth, length)) return false;
  const taken = chart(fleet.map((b, j) => (j === i ? null : b)));
  return hull(berth, length).every((c) => taken[c] < 0);
}

/** A clean copy of a fleet a player sent, or why it can't sail. */
export function checkFleet(value: unknown): Fleet | string {
  if (!Array.isArray(value) || value.length !== FLEET.length) return 'Place all five ships';
  const out: Fleet = [];
  const taken = new Set<number>();
  for (let i = 0; i < FLEET.length; i++) {
    const b = value[i];
    const { name, length } = FLEET[i];
    if (!b || typeof b !== 'object' || !sea.isCell(b.at) || typeof b.down !== 'boolean')
      return `Place the ${name} on the grid`;
    const berth = { at: b.at, down: b.down };
    if (!fits(berth, length)) return `The ${name} runs off the grid`;
    for (const c of hull(berth, length)) {
      if (taken.has(c)) return 'Ships cannot overlap';
      taken.add(c);
    }
    out.push(berth);
  }
  return out;
}

/** Every way a ship of this length can lie. */
export function berths(length: number): Berth[] {
  const out: Berth[] = [];
  for (const at of sea.cells)
    for (const down of [false, true]) if (fits({ at, down }, length)) out.push({ at, down });
  return out;
}

export function randomFleet(random: Pick<Random, 'pick'>): Fleet {
  const taken = new Set<number>();
  return FLEET.map(({ length }) => {
    const open = berths(length).filter((b) => hull(b, length).every((c) => !taken.has(c)));
    const b = random.pick(open);
    for (const c of hull(b, length)) taken.add(c);
    return b;
  });
}

/** Moves `berth` the least distance that keeps a ship of this length on the grid. */
export function clamp({ at, down }: Berth, length: number): Berth {
  const r = down ? Math.min(sea.row(at), SIZE - length) : sea.row(at);
  const c = down ? sea.col(at) : Math.min(sea.col(at), SIZE - length);
  return { at: sea.at(r, c), down };
}

/** The nearest clear berth to `want` for ship `i`, trying `want` first. */
export function nearest(fleet: readonly Berth[], i: number, want: Berth): Berth | null {
  const { length } = FLEET[i];
  const first = clamp(want, length);
  if (clear(fleet, i, first)) return first;
  const far = (b: Berth) =>
    Math.abs(sea.row(b.at) - sea.row(first.at)) + Math.abs(sea.col(b.at) - sea.col(first.at));
  let best: Berth | null = null;
  for (const b of berths(length)) {
    if (b.down !== want.down || (best && far(b) >= far(best))) continue;
    if (clear(fleet, i, b)) best = b;
  }
  return best;
}

export const isSunk = (b: Berth, i: number, shots: readonly number[]) =>
  hull(b, FLEET[i].length).every((c) => shots.includes(c));

// What is known of each cell.
export const UNKNOWN = 0;
export const MISS = 1;
export const HIT = 2;
export const SUNK = 3;

/** One side's waters as a viewer sees them. */
export interface Waters {
  ready: boolean;
  /** Each ship in fleet order, or null while it stays hidden. */
  ships: (Berth | null)[];
  /** Shots fired into these waters, in order. */
  shots: number[];
  /** The shots that struck a ship. */
  hits: number[];
}

export const sunkIn = (w: Waters) => w.ships.map((b, i) => !!b && isSunk(b, i, w.hits));

export function marks(w: Waters): number[] {
  const out = sea.fill(UNKNOWN);
  for (const c of w.shots) out[c] = MISS;
  for (const c of w.hits) out[c] = HIT;
  sunkIn(w).forEach((s, i) => {
    if (s) for (const c of hull(w.ships[i]!, FLEET[i].length)) out[c] = SUNK;
  });
  return out;
}

export function waters(fleet: Fleet, shots: number[], ready: boolean, open: boolean): Waters {
  const map = chart(fleet);
  const hits = shots.filter((c) => map[c] >= 0);
  return {
    ready,
    ships: fleet.map((b, i) => (open || isSunk(b, i, hits) ? b : null)),
    shots,
    hits,
  };
}
