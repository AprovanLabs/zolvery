// Controls and movement for real-time games. No Date, no DOM.
import type { Seat } from '../api';
import { bendPath, crossAt } from './bends';
import type { Point } from './physics';

/**
 * What one player's controls say, as `Playfield` sends it and `tick()`
 * receives it. Read it with `readPad` and make one for a bot with `toPad`.
 */
export type PadInput =
  | [x: number, y: number, flags: number, taps: number]
  | [x: number, y: number, flags: number, taps: number, altTaps: number]
  | [x: number, y: number, flags: number, taps: number, altTaps: number, swaps: number];

/** A player's controls, read from an input. */
export interface Pad {
  /**
   * With `pointing`, the place on the field the player points at. Otherwise
   * the direction they push, each from -1 to 1.
   */
  x: number;
  y: number;
  pointing: boolean;
  /** Whether the action button is down. */
  held: boolean;
  /** True on the one step after the action button was pressed. */
  pressed: boolean;
  /** True on the one step after the second action button was pressed. Present when `readPad` is given `alts`. */
  alt?: boolean;
  /** True on the one step after the switch button was pressed or a target was tapped. Present when `readPad` is given `swaps`. */
  swap?: boolean;
  /** The `id` of the target tapped for this `swap`, or -1 when the button was pressed. */
  pick?: number;
}

const PAD_POINT = 1;
const PAD_HELD = 2;
const PAD_FAR = 100_000;
const PAD_TAPS = 1_000_000;
/** Switches and the target picked travel as one number. */
const PAD_PICKS = 64;

const padNum = (v: unknown, far: number) =>
  typeof v === 'number' && Number.isFinite(v) ? (v < -far ? -far : v > far ? far : v) : 0;

/** Holds `v` between `lo` and `hi`. */
export const clampTo = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));

/** Moves `v` toward `to` by at most `by`. */
export const approach = (v: number, to: number, by: number) =>
  v < to ? Math.min(to, v + by) : Math.max(to, v - by);

/** Rounds a number so state stays short. Keeps two decimals unless told otherwise. */
export const roundTo = (v: number, places = 2) => {
  let k = 1;
  for (let i = 0; i < places; i++) k *= 10;
  return Math.round(v * k) / k + 0;
};

/** The seats with the highest score, for `end()`. Several share a tie. */
export function leaders(scores: readonly number[]): Seat[] {
  const top = Math.max(...scores);
  return scores.flatMap((s, i) => (s === top ? [i] : []));
}

/**
 * Makes a controls input. Raise `taps` by one for each press, `altTaps` for
 * the second action, and `swapTaps` for switching, with `pick` naming a tapped target.
 */
export function toPad(p: {
  x?: number;
  y?: number;
  pointing?: boolean;
  held?: boolean;
  taps?: number;
  altTaps?: number;
  swapTaps?: number;
  pick?: number;
}): PadInput {
  const k = p.pointing ? 10 : 100;
  const far = p.pointing ? PAD_FAR : 1;
  const out: [number, number, number, number] = [
    Math.round(padNum(p.x, far) * k) / k + 0,
    Math.round(padNum(p.y, far) * k) / k + 0,
    (p.pointing ? PAD_POINT : 0) | (p.held ? PAD_HELD : 0),
    Math.floor(clampTo(p.taps ?? 0, 0, PAD_TAPS)),
  ];
  const alts = Math.floor(clampTo(p.altTaps ?? 0, 0, PAD_TAPS));
  if (p.swapTaps !== undefined) {
    const n = Math.floor(clampTo(p.swapTaps, 0, PAD_TAPS));
    const pick = n && p.pick !== undefined ? Math.floor(clampTo(p.pick, -1, PAD_PICKS - 2)) : -1;
    return [...out, alts, n * PAD_PICKS + pick + 1];
  }
  return p.altTaps === undefined ? out : [...out, alts];
}

function counted(v: unknown, seen: number[] | undefined, seat: number) {
  if (!seen || !Number.isInteger(v)) return false;
  const n = clampTo(v as number, 0, PAD_TAPS);
  const pressed = n !== (seen[seat] ?? 0) && n !== 0;
  seen[seat] = n;
  return pressed;
}

/**
 * Reads a seat's input, treating anything malformed as no input. Keep `taps`
 * in state, one number per seat starting at 0, to hear presses. Keep `alts`
 * the same way to hear presses of a second action in `alt`, and `swaps` to
 * hear switches in `swap` and `pick`.
 */
export function readPad(
  input: unknown,
  taps?: number[],
  seat = 0,
  alts?: number[],
  swaps?: number[],
): Pad {
  if (!Array.isArray(input)) {
    const none: Pad = { x: 0, y: 0, pointing: false, held: false, pressed: false };
    if (alts) none.alt = false;
    if (swaps) {
      none.swap = false;
      none.pick = -1;
    }
    return none;
  }
  const flags = Number.isInteger(input[2]) ? (input[2] as number) : 0;
  const pointing = (flags & PAD_POINT) !== 0;
  const far = pointing ? PAD_FAR : 1;
  const pad: Pad = {
    x: padNum(input[0], far),
    y: padNum(input[1], far),
    pointing,
    held: (flags & PAD_HELD) !== 0,
    pressed: counted(input[3], taps, seat),
  };
  if (alts) pad.alt = counted(input[4], alts, seat);
  if (swaps) {
    const v = Number.isInteger(input[5]) && input[5] > 0 ? (input[5] as number) : 0;
    pad.swap = counted(Math.floor(v / PAD_PICKS), swaps, seat);
    pad.pick = pad.swap ? (v % PAD_PICKS) - 1 : -1;
  }
  return pad;
}

/** How far the controls push one axis of something at `at`, from -1 to 1. */
export function padPush(pad: Pad, axis: 'x' | 'y', at: number, most: number): number {
  const v = pad[axis];
  if (!pad.pointing) return v;
  return most > 0 ? clampTo((v - at) / most, -1, 1) : 0;
}

/**
 * Where something at (x, y) goes in one step of at most `most` units, following
 * the controls. `box` keeps it inside [left, top, right, bottom].
 */
export function steerBy(
  pad: Pad,
  x: number,
  y: number,
  most: number,
  box?: readonly [number, number, number, number],
): Point {
  let dx = pad.pointing ? pad.x - x : pad.x * most;
  let dy = pad.pointing ? pad.y - y : pad.y * most;
  const d = Math.sqrt(dx * dx + dy * dy);
  if (d > most) {
    dx *= most / d;
    dy *= most / d;
  }
  const nx = x + dx;
  const ny = y + dy;
  return box
    ? [roundTo(clampTo(nx, box[0], box[2])), roundTo(clampTo(ny, box[1], box[3]))]
    : [roundTo(nx), roundTo(ny)];
}

/** A place along a `RaceTrack`. */
export interface TrackSpot {
  x: number;
  y: number;
  /** Unit direction of travel. */
  dx: number;
  dy: number;
  /** How sharply the track bends here: 1 over the radius, positive turning right. */
  bend: number;
}

/** A corner of a track as [x, y, radius of its bend]. A radius of 0 marks a spot on a straight. */
export type TrackCorner = [x: number, y: number, radius: number];

/** A closed loop to race around, made by `raceTrack()`. */
export interface RaceTrack {
  readonly length: number;
  /** The spot `d` along the loop, `aside` units to the right of its middle. */
  at(d: number, aside?: number): TrackSpot;
  /** The sharpest bend, unsigned, in the next `ahead` units from `d`. */
  bendAhead(d: number, ahead: number): number;
  /** Points around the loop, for drawing. */
  points(aside?: number): Point[];
  /** Each place the track crosses itself, as the two distances along it, for drawing a bridge. */
  crossings(): [number, number][];
}

/**
 * A smooth closed loop through `corners`. Given `TrackCorner`s, such as
 * `generateTrack` makes, it runs straight between them and rounds each with a
 * bend of its radius. Create it once at the top of a file, or once per layout.
 */
export function raceTrack(
  corners: readonly Point[] | readonly TrackCorner[],
  samples = 240,
): RaceTrack {
  const n = corners.length;
  const bent = n > 0 && corners[0].length > 2;
  const raw: Point[] = bent ? bendPath(corners as readonly TrackCorner[], 24) : [];
  const per = Math.max(4, Math.ceil(samples / n));
  for (let i = 0; i < (bent ? 0 : n); i++) {
    const a = corners[(i + n - 1) % n];
    const b = corners[i];
    const c = corners[(i + 1) % n];
    const e = corners[(i + 2) % n];
    for (let j = 0; j < per; j++) {
      const t = j / per;
      const t2 = t * t;
      const t3 = t2 * t;
      const f = (k: 0 | 1) =>
        0.5 *
        (2 * b[k] +
          (c[k] - a[k]) * t +
          (2 * a[k] - 5 * b[k] + 4 * c[k] - e[k]) * t2 +
          (3 * b[k] - a[k] - 3 * c[k] + e[k]) * t3);
      raw.push([f(0), f(1)]);
    }
  }
  const m = raw.length;
  const sums = [0];
  for (let i = 0; i < m; i++) {
    const p = raw[i];
    const q = raw[(i + 1) % m];
    const ex = q[0] - p[0];
    const ey = q[1] - p[1];
    sums.push(sums[i] + Math.sqrt(ex * ex + ey * ey));
  }
  const length = sums[m];
  const gap = length / samples;
  const xs: number[] = [];
  const ys: number[] = [];
  let k = 0;
  for (let i = 0; i < samples; i++) {
    const d = i * gap;
    while (sums[k + 1] < d) k++;
    const f = (d - sums[k]) / (sums[k + 1] - sums[k] || 1);
    const p = raw[k];
    const q = raw[(k + 1) % m];
    xs.push(p[0] + (q[0] - p[0]) * f);
    ys.push(p[1] + (q[1] - p[1]) * f);
  }
  const wrapI = (i: number) => ((i % samples) + samples) % samples;
  const dxs: number[] = [];
  const dys: number[] = [];
  for (let i = 0; i < samples; i++) {
    const a = wrapI(i - 1);
    const b = wrapI(i + 1);
    const dx = xs[b] - xs[a];
    const dy = ys[b] - ys[a];
    const l = Math.sqrt(dx * dx + dy * dy) || 1;
    dxs.push(dx / l);
    dys.push(dy / l);
  }
  const span = 3;
  const bends = dxs.map((_, i) => {
    const a = wrapI(i - span);
    const b = wrapI(i + span);
    return (dxs[a] * dys[b] - dys[a] * dxs[b]) / (2 * span * gap);
  });
  const index = (d: number) => {
    const w = ((d % length) + length) % length;
    return w / gap;
  };
  const at = (d: number, aside = 0): TrackSpot => {
    const u = index(d);
    const i = wrapI(Math.floor(u));
    const j = wrapI(i + 1);
    const f = u - Math.floor(u);
    let dx = dxs[i] + (dxs[j] - dxs[i]) * f;
    let dy = dys[i] + (dys[j] - dys[i]) * f;
    const l = Math.sqrt(dx * dx + dy * dy) || 1;
    dx /= l;
    dy /= l;
    return {
      x: xs[i] + (xs[j] - xs[i]) * f - dy * aside,
      y: ys[i] + (ys[j] - ys[i]) * f + dx * aside,
      dx,
      dy,
      bend: bends[i] + (bends[j] - bends[i]) * f,
    };
  };
  return {
    length,
    at,
    bendAhead(d, ahead) {
      const from = Math.floor(index(d));
      const count = Math.min(samples, Math.ceil(ahead / gap));
      let most = 0;
      for (let i = 0; i <= count; i++) most = Math.max(most, Math.abs(bends[wrapI(from + i)]));
      return most;
    },
    points(aside = 0) {
      return xs.map((_, i): Point => [xs[i] - dys[i] * aside, ys[i] + dxs[i] * aside]);
    },
    crossings() {
      const out: [number, number][] = [];
      for (let i = 0; i < m; i++) {
        const a = raw[i];
        const b = raw[(i + 1) % m];
        for (let j = i + 2; j < m; j++) {
          if (i === 0 && j === m - 1) continue;
          const c = raw[j];
          const d = raw[(j + 1) % m];
          const hit = crossAt(a[0], a[1], b[0], b[1], c[0], c[1], d[0], d[1]);
          if (hit)
            out.push([
              sums[i] + hit[0] * (sums[i + 1] - sums[i]),
              sums[j] + hit[1] * (sums[j + 1] - sums[j]),
            ]);
        }
      }
      return out;
    },
  };
}
