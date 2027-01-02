// Real-time matches for several seats: their limits, and the messages between
// a view and the host that connects it to other devices. No Date.
import type { Json, Result, Seat, Strength } from '../api';
import { check, checkResult, copy, isInt, isObject } from '../runtime/check';

export const VERSUS = {
  /** Most seats in one match. */
  seats: 6,
  /** Characters of JSON in state, which travels to every device many times a second. */
  stateChars: 4000,
  /** Characters of JSON in one held input. */
  inputChars: 96,
  /** Characters of one message between devices. */
  chars: 5800,
  /** Steps of a sample run compared when publishing, and steps in each rules call. */
  sample: 1200,
  chunk: 120,
} as const;

/** Where a match for several seats stands. `result` is set once it is over. */
export interface RunPoint {
  step: number;
  cursor: number;
  state: Json;
  result: Result | null;
}

/** Validates a point a device reports. */
export function checkPoint(v: unknown, seats: number, most = 18_000): RunPoint {
  check(
    isObject(v) && isInt(v.step, 0, most) && isInt(v.cursor, 0, Number.MAX_SAFE_INTEGER),
    'Invalid point in the match',
  );
  return {
    step: v.step,
    cursor: v.cursor,
    state: copy(v.state, 'State', VERSUS.stateChars),
    result: checkResult(v.result, seats),
  };
}

/** A match moved on to `at`. Each such move counts as one change. */
export const movedTo = <M extends RunPoint & { seq: number; turn: Seat[] }>(
  m: M,
  at: RunPoint,
): M => ({
  ...m,
  ...at,
  turn: [],
  seq: m.seq + 1,
});

/** Validates one message between devices. The views read what is inside. */
export function checkLive(v: unknown): Record<string, Json> {
  check(isObject(v), 'Invalid message');
  return copy<Record<string, Json>>(v, 'The message', VERSUS.chars);
}

/** What this device does in a match played across devices. */
export interface RunRole {
  /** Changes whenever another device takes over. */
  term: number;
  /** `host` runs the match, `guest` follows it, and `none` waits for a connection. */
  role: 'host' | 'guest' | 'none';
  seed: string;
  bots: (Strength | null)[];
  /** Where a host carries on from. */
  at?: RunPoint;
  /** Messages a second this device may send. */
  pace: number;
  /** Present between matched players. The match waits for absent ones until the server decides. */
  matched?: true;
}

/** From the host down to a view. */
export type RunDown = { role: RunRole } | { from: Seat; term: number; m: Record<string, Json> };

/** Connects a view to the other devices of its match. */
export interface RunLink {
  /** Passes a message on: to every guest from the host, and to the host from a guest. */
  send(term: number, m: Record<string, Json>): void;
  /** Hears the current role at once, then changes and messages. */
  listen(fn: (d: RunDown) => void): () => void;
}

const LIVE = 'live:';
/** The `reveal` id that carries a message down to a view. */
export const liveNotice = (d: RunDown) => LIVE + JSON.stringify(d);
export const readLive = (id: unknown): RunDown | null =>
  typeof id === 'string' && id.startsWith(LIVE) ? JSON.parse(id.slice(LIVE.length)) : null;

/** Where a snapshot keeps the point the match has reached, for devices that remember it. */
export function pointIn(m: Record<string, Json>, seats: number): RunPoint | null {
  try {
    return checkPoint(m, seats);
  } catch {
    return null;
  }
}
