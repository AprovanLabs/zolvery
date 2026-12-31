// A flipper: a tapered bat that swings about a pivot. The ball meets a still
// flipper through `arena().fly()`'s swept contact test. A swinging flipper
// moves in small slices and always pushes the ball back to the side it came
// from, so the two never pass through each other.
import type { Body, Point } from 'zolvery';

export interface FlipperShape {
  pivot: Point;
  /** 1 for a flipper pointing right, -1 for one pointing left. */
  side: 1 | -1;
  length: number;
  /** Radius at the pivot and at the tip. */
  base: number;
  tip: number;
  /** Degrees below level at rest and above level when raised. */
  rest: number;
  raised: number;
}

/** Slices of a full swing. */
export const SWING = 24;

export interface Flipper extends FlipperShape {
  /** Unit direction along the bat at each slice of the swing. */
  dirs: Point[];
}

export function flipper(shape: FlipperShape): Flipper {
  const dirs: Point[] = [];
  for (let i = 0; i <= SWING; i++) {
    const a = ((shape.rest - ((shape.rest + shape.raised) * i) / SWING) * Math.PI) / 180;
    dirs.push([Math.cos(a) * shape.side, Math.sin(a)]);
  }
  return { ...shape, dirs };
}

/** Radians turned in one slice. */
const sliceAngle = (f: FlipperShape) => (((f.rest + f.raised) / SWING) * Math.PI) / 180;

/** Where a ball touches a flipper. */
export interface Touch {
  /** Distance from the ball's edge to the bat. Negative inside. */
  gap: number;
  nx: number;
  ny: number;
  /** Share of the way from pivot to tip. */
  along: number;
  /** 1 above the bat, -1 below. */
  face: number;
}

/** Unit normal of the bat's upper face. */
export function upper(f: Flipper, at: number): Point {
  const [dx, dy] = f.dirs[at];
  return [dy * f.side, -dx * f.side];
}

/**
 * Measures the ball against the bat. With `keep`, a ball beside the bat's
 * length is held to that face even when its center has crossed the axis.
 */
export function touch(f: Flipper, at: number, x: number, y: number, r: number, keep = 0): Touch {
  const [dx, dy] = f.dirs[at];
  const ox = x - f.pivot[0];
  const oy = y - f.pivot[1];
  const s = ox * dx + oy * dy;
  const c = Math.max(0, Math.min(s, f.length));
  const along = c / f.length;
  const thick = f.base + (f.tip - f.base) * along;
  const ux = dy * f.side;
  const uy = -dx * f.side;
  const h = ox * ux + oy * uy;
  const face = h >= 0 ? 1 : -1;
  if (keep && keep !== face && s > 0 && s < f.length)
    return { gap: h * keep - thick - r, nx: ux * keep, ny: uy * keep, along, face: keep };
  const ex = ox - dx * c;
  const ey = oy - dy * c;
  const d = Math.sqrt(ex * ex + ey * ey);
  if (d < 1e-6) {
    const k = keep || 1;
    return { gap: -thick - r, nx: ux * k, ny: uy * k, along, face: k };
  }
  return { gap: d - thick - r, nx: ex / d, ny: ey / d, along, face };
}

/** Whether the ball is near enough to matter. */
export function near(f: Flipper, b: Body, r: number, reach: number) {
  const ox = b.x - f.pivot[0];
  const oy = b.y - f.pivot[1];
  const m = f.length + f.base + r + reach;
  return ox * ox + oy * oy < m * m;
}

/** Seconds until the ball meets the still bat, or -1. */
export function sweep(f: Flipper, at: number, b: Body, r: number, within: number): number {
  const speed = Math.sqrt(b.vx * b.vx + b.vy * b.vy);
  if (speed < 1e-6) return -1;
  let t = 0;
  for (let i = 0; i < 16; i++) {
    const k = touch(f, at, b.x + b.vx * t, b.y + b.vy * t, r);
    const closing = -(b.vx * k.nx + b.vy * k.ny);
    if (k.gap <= 0.05) return closing > 1e-6 ? t : -1;
    // Beside the flat face the gap shrinks at the closing speed. Elsewhere it
    // shrinks no faster than the ball moves.
    const flat = k.along > 0 && k.along < 1;
    if (flat && closing <= 1e-6) return -1;
    t += Math.max(k.gap, 0.1) / (flat ? closing : speed);
    if (t > within) return -1;
  }
  return -1;
}

/** Velocity of the bat's surface at the touch, turning `rate` slices a second. */
export function surface(f: Flipper, at: number, k: Touch, rate: number): Point {
  const [dx, dy] = f.dirs[at];
  const w = rate * sliceAngle(f);
  const arm = k.along * f.length;
  return [dy * f.side * w * arm, -dx * f.side * w * arm];
}
