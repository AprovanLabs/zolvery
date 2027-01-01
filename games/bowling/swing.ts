// Turns a drag up the lane, or a held key, into a throw.
import { clampTo } from 'zolvery';
import { FULL, HEAD, SPOTS, type Throw, through, toThrow, up } from './lane';
import type { Camera } from './show';

/** Share of the visible lane, from the ball to the pins, that the guide covers. */
export const SIGHT = 0.42;
/** Share of a full drag needed to bowl. */
export const LEAST = 0.2;
/** The softest throw a drag or a key makes. */
const SOFTEST = 15;
/** Milliseconds a held key takes to fill the meter. */
const FILL = 1300;

export type Edit = Partial<Record<keyof Throw, number>>;

/** A throw with some parts changed. `at` and `to` are in centimeters. */
export const edit = (t: Throw, e: Edit) =>
  toThrow(e.at ?? t.at / 10, e.to ?? t.to / 10, e.hook ?? t.hook, e.power ?? t.power);

/** Moves the ball across the lane and carries its line along. */
export function shift(t: Throw, at: number) {
  const moved = edit(t, { at }).at / 10;
  return edit(t, { at: moved, to: t.to / 10 + moved - t.at / 10 });
}

/** Length in pixels of a full-power drag. */
export const reach = (c: Camera) => clampTo(c.at(0, 0)[1] - c.at(0, HEAD)[1], 160, 300);

/** Depth of the standing pin nearest a line drawn up the screen, given as screen x at a screen y. */
function depthOn(c: Camera, rack: number, lineAt: (sy: number) => number) {
  let depth = HEAD;
  if (rack === FULL) return depth;
  let gap = 16;
  SPOTS.forEach(([px, py], i) => {
    if (!up(rack, i)) return;
    const d = Math.abs(c.xAt(lineAt(c.at(px, py)[1]), py) - px);
    if (d < gap) {
      gap = d;
      depth = py;
    }
  });
  return depth;
}

/**
 * The throw a drag of (dx, dy) pixels makes. The ball heads where the drag
 * points, carried on from the ball to the pins, and a longer drag bowls harder.
 */
export function swing(c: Camera, from: Throw, rack: number, dx: number, dy: number) {
  const at = from.at / 10;
  const [bx, by] = c.at(at, 0);
  const ahead = Math.max(0, -dy);
  const pull = ahead > 0 ? clampTo(Math.hypot(dx, ahead) / reach(c), 0, 1) : 0;
  const power = SOFTEST + (100 - SOFTEST) * clampTo((pull - LEAST) / (1 - LEAST), 0, 1);
  const slope = dx / Math.max(ahead, 24);
  const lineAt = (sy: number) => bx + slope * (by - sy);
  // Pointing at a back pin carries the ball through that pin.
  const y = depthOn(c, rack, lineAt);
  const to = through(at, c.xAt(lineAt(c.at(0, y)[1]), y), y, from.hook, power);
  return { pull, t: toThrow(at, to, from.hook, power) };
}

/** Power after a key has been held `ms` milliseconds. It climbs, then falls back. */
export function charge(ms: number) {
  const u = (Math.max(0, ms) / FILL) % 2;
  return Math.round(SOFTEST + (100 - SOFTEST) * (u > 1 ? 2 - u : u));
}
