// The board as one ring of 14 places, in sowing order. Seat 0 owns pits 0-5
// and store 6; seat 1 owns pits 7-12 and store 13.

export const PITS = 6;
export const STONES = 4;

export const storeOf = (seat: number) => seat * 7 + 6;
export const pitOf = (seat: number, i: number) => seat * 7 + i;
export const ownerOf = (at: number) => (at < 7 ? 0 : 1);
export const across = (at: number) => 12 - at;

export function opening(): number[] {
  const ring = Array<number>(14).fill(STONES);
  ring[6] = 0;
  ring[13] = 0;
  return ring;
}

export function row(ring: number[], seat: number): number {
  const from = seat * 7;
  let n = 0;
  for (let i = from; i < from + PITS; i++) n += ring[i];
  return n;
}

export const isOver = (ring: number[]) => row(ring, 0) === 0 && row(ring, 1) === 0;

/** The places `seat` may sow from. */
export function choices(ring: number[], seat: number): number[] {
  const out: number[] = [];
  for (let i = seat * 7; i < seat * 7 + PITS; i++) if (ring[i] > 0) out.push(i);
  return out;
}

/** Why `seat` can't sow from `at`, or null. */
export function problem(ring: number[], seat: number, at: unknown): string | null {
  if (typeof at !== 'number' || !Number.isInteger(at) || at < 0 || at > 13)
    return 'Pick one of your pits';
  if (at === 6 || at === 13) return 'Pick a pit, not a store';
  if (ownerOf(at) !== seat) return 'That pit is on the other side';
  if (ring[at] === 0) return 'That pit is empty';
  return null;
}

export interface Sown {
  /** Where the last stone fell. */
  end: number;
  again: boolean;
  /** Stones taken by a capture, counting the one that made it. */
  captured: number;
  over: boolean;
}

/** Sows from `at` in place and settles the end of the match. */
export function sow(ring: number[], seat: number, at: number): Sown {
  const mine = storeOf(seat);
  const theirs = storeOf(1 - seat);
  let hand = ring[at];
  ring[at] = 0;
  let end = at;
  while (hand > 0) {
    end = (end + 1) % 14;
    if (end === theirs) end = (end + 1) % 14;
    ring[end]++;
    hand--;
  }
  let captured = 0;
  if (end !== mine && ownerOf(end) === seat && ring[end] === 1 && ring[across(end)] > 0) {
    captured = ring[across(end)] + 1;
    ring[mine] += captured;
    ring[end] = 0;
    ring[across(end)] = 0;
  }
  const left = [row(ring, 0), row(ring, 1)];
  const over = left[0] === 0 || left[1] === 0;
  if (over) {
    for (let s = 0; s < 2; s++) {
      ring[storeOf(s)] += left[s];
      for (let i = 0; i < PITS; i++) ring[pitOf(s, i)] = 0;
    }
  }
  return { end, again: end === mine && !over, captured, over };
}
