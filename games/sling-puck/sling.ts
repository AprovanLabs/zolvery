// Pulling back against a band and letting go, as an input for a real-time game.
// The latest shot stays in the input, so a merged or dropped message loses none.
import { clampTo, type Point, readPad, toPad } from 'zolvery';

/** A `PadInput` carrying the pull in hand, followed by the latest shot. */
export type SlingInput = number[];

export interface Sling {
  /** Counts grips. Raise it to take hold of `puck`. */
  grips: number;
  /** What is held, or -1. */
  puck: number;
  /** The pull in hand, each axis from -1 to 1. */
  pull: Point;
  /** Counts shots. */
  shots: number;
  /** What the latest shot launched. */
  shot: number;
  /** The pull of the latest shot. */
  fired: Point;
}

/** What a seat has heard so far. Keep one per seat in state. */
export interface SlingHeard {
  taps: number[];
  swaps: number[];
}

const SCALE = 1000;
const whole = (v: number) => Math.round(clampTo(v, -1, 1) * SCALE) + 0;
const num = (v: unknown) =>
  typeof v === 'number' && Number.isFinite(v) ? clampTo(v / SCALE, -1, 1) : 0;

export const emptySling = (): Sling => ({
  grips: 0,
  puck: -1,
  pull: [0, 0],
  shots: 0,
  shot: -1,
  fired: [0, 0],
});

export const slingHeard = (seats: number): SlingHeard => ({
  taps: Array<number>(seats).fill(0),
  swaps: Array<number>(seats).fill(0),
});

export function toSling(s: Sling): SlingInput {
  const pad = toPad({
    x: whole(s.pull[0]),
    y: whole(s.pull[1]),
    pointing: true,
    held: s.puck >= 0,
    taps: s.shots,
    swapTaps: s.grips,
    pick: s.puck,
  });
  return [...pad, s.shot, whole(s.fired[0]), whole(s.fired[1])];
}

export interface SlingRead {
  /** What was taken hold of on this step, or -1. */
  took: number;
  held: boolean;
  pull: Point;
  /** The shot let go on this step. */
  fire: { puck: number; pull: Point } | null;
}

/** Reads a seat's input, treating anything malformed as nothing. */
export function readSling(input: unknown, heard: SlingHeard, seat: number): SlingRead {
  const pad = readPad(input, heard.taps, seat, [], heard.swaps);
  const raw = Array.isArray(input) ? input : [];
  const shot = raw[6];
  return {
    took: pad.swap && pad.held ? (pad.pick ?? -1) : -1,
    held: pad.held,
    pull: pad.pointing ? [num(pad.x), num(pad.y)] : [0, 0],
    fire:
      pad.pressed && Number.isInteger(shot) && shot >= 0
        ? { puck: shot, pull: [num(raw[7]), num(raw[8])] }
        : null,
  };
}

/**
 * Limits a pull to the half behind a band. `way` is the direction shots fly
 * along x. Returns the pull no longer than 1 and no steeper than `steep`
 * (sideways per unit back).
 */
export function limitPull(way: number, pull: Point, steep = 1.2): Point {
  const back = Math.max(0, -pull[0] * way);
  let side = clampTo(pull[1], -back * steep, back * steep);
  let b = back;
  const l = Math.sqrt(b * b + side * side);
  if (l > 1) {
    b /= l;
    side /= l;
  }
  return [-b * way + 0, side + 0];
}

export const pullSize = (p: Point) => Math.sqrt(p[0] * p[0] + p[1] * p[1]);

/** What a player's hands did, turned into inputs for one seat. */
export function slingHands(heard: SlingHeard, seat: number, send: (input: SlingInput) => void) {
  const s = emptySling();
  s.grips = heard.swaps[seat] ?? 0;
  s.shots = heard.taps[seat] ?? 0;
  return {
    get held() {
      return s.puck;
    },
    get pull() {
      return s.pull;
    },
    get grips() {
      return s.grips;
    },
    take(puck: number, pull: Point = [0, 0]) {
      s.grips++;
      s.puck = puck;
      s.pull = pull;
      send(toSling(s));
    },
    draw(pull: Point) {
      if (s.puck < 0) return;
      s.pull = pull;
      send(toSling(s));
    },
    fire(pull: Point = s.pull) {
      if (s.puck < 0) return;
      s.shots++;
      s.shot = s.puck;
      s.fired = pull;
      s.puck = -1;
      s.pull = [0, 0];
      send(toSling(s));
    },
    drop() {
      if (s.puck < 0) return;
      s.puck = -1;
      s.pull = [0, 0];
      send(toSling(s));
    },
  };
}
