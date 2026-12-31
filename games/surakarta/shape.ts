// Where the points and loops of the board are drawn.
import type { Places } from 'zolvery';
import { CIRCUITS, g, type Move, trailOf } from './board';

type Spot = [x: number, y: number];

/** Loops are drawn a little flatter than true circles, which leaves more room for the points. */
const FLATTEN = 0.72;
const EDGE = 2 * FLATTEN + 0.28;
const SIZE = 5 + EDGE * 2;
const STEPS = 18;

const squeeze = (v: number) => EDGE + (v < 0 ? v * FLATTEN : v > 5 ? 5 + (v - 5) * FLATTEN : v);
const spot = (x: number, y: number): Spot => [squeeze(x), squeeze(y)];

const AT: Spot[] = g.cells.map((i) => spot(g.col(i), g.row(i)));
const BENDS: Spot[] = [];

/** The bends of each loop, in the direction its circuit runs. */
const LOOPS: number[][] = [];
for (let c = 0; c < 2; c++) {
  const r = c + 1;
  for (let k = 0; k < 4; k++) {
    const line = CIRCUITS[c];
    const a = line[(k * 6 + 23) % 24];
    const b = line[k * 6];
    // The middle of the loop is the corner of the board it wraps.
    const cx = g.col(a) < 3 ? 0 : 5;
    const cy = g.row(a) < 3 ? 0 : 5;
    const from = Math.atan2(g.row(a) - cy, g.col(a) - cx);
    const to = Math.atan2(g.row(b) - cy, g.col(b) - cx);
    // Three quarters of a turn, the long way around.
    const short = Math.atan2(Math.sin(to - from), Math.cos(to - from));
    const turn = short - Math.sign(short) * 2 * Math.PI;
    const ids: number[] = [];
    for (let s = 1; s < STEPS; s++) {
      const t = from + (turn * s) / STEPS;
      ids.push(36 + BENDS.length);
      BENDS.push(spot(cx + r * Math.cos(t), cy + r * Math.sin(t)));
    }
    LOOPS.push(ids);
  }
}

export const SHAPE: Places = { width: SIZE, height: SIZE, at: AT, bends: BENDS };

const where = (i: number) => (i < 36 ? AT[i] : BENDS[i - 36]);
const svg = (ids: number[]) =>
  ids
    .map(
      (i, k) =>
        `${k ? 'L' : 'M'}${where(i)
          .map((v) => v.toFixed(3))
          .join(' ')}`,
    )
    .join('');

/** The four outer lines, which lead to no loop. */
export const RIM = `${svg([0, 5, 35, 30])}Z`;

/** Each whole circuit as an SVG path. */
export const LINES = CIRCUITS.map((line, c) => {
  const ids: number[] = [];
  for (let k = 0; k < 4; k++) {
    ids.push(...line.slice(k * 6, k * 6 + 6));
    ids.push(...LOOPS[c * 4 + ((k + 1) % 4)]);
  }
  return `${svg(ids)}Z`;
});

/** The points and bends a move passes through. */
export function courseOf(m: Move): number[] {
  if (!m.run) return [m.from, m.to];
  const back = m.run[1] < 0;
  return trailOf(m.run).flatMap((i) => {
    if (i >= 0) return [i];
    const loop = LOOPS[-1 - i];
    return back ? loop.slice().reverse() : loop;
  });
}
