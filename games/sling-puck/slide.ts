// Several round bodies sliding at once in real time, one step at a time.
// Builds on `arena().fly()`, which moves one body, and adds collisions between bodies.
import { type Arena, type Body, type Bump, roundTo, sweep } from 'zolvery';

export interface SlideOptions {
  /** Share of speed kept when two bodies collide. */
  bounce: number;
  /** Share of speed lost each second. */
  drag: number;
  /** Speed lost each second whatever the speed, so bodies come to rest. */
  rub: number;
  /** Hears how hard two bodies met. */
  hit?: (speed: number) => void;
  /** Hears how hard a body met a wall. */
  knock?: (speed: number, bump: Bump) => void;
}

const len = (x: number, y: number) => Math.sqrt(x * x + y * y);

/**
 * Moves every body on by `dt` seconds. Bodies listed in `skip` take no part.
 * `flip` reverses the order, so no body is always first.
 */
export function slideAll(
  table: Arena,
  bodies: Body[],
  dt: number,
  o: SlideOptions,
  skip: readonly number[] = [],
  flip = false,
) {
  const n = bodies.length;
  const D = table.radius * 2;
  let any = false;
  for (let k = 0; k < n; k++) {
    const i = flip ? n - 1 - k : k;
    const b = bodies[i];
    if ((!b.vx && !b.vy) || skip.includes(i)) continue;
    any = true;
    const v = len(b.vx, b.vy);
    const left = v - (o.drag * v + o.rub) * dt;
    if (left <= 0) {
      b.vx = b.vy = 0;
      continue;
    }
    b.vx *= left / v;
    b.vy *= left / v;
    const reach = left * dt + D;
    table.fly(b, dt, {
      meet(me, within) {
        let look: ReturnType<typeof sweep> | null = null;
        for (let j = 0; j < n; j++) {
          if (j === i) continue;
          const c = bodies[j];
          const dx = c.x - me.x;
          const dy = c.y - me.y;
          if (dx > reach || dx < -reach || dy > reach || dy < -reach) continue;
          // Only bodies being approached count.
          if (dx * me.vx + dy * me.vy <= 0 || skip.includes(j)) continue;
          look ??= sweep(me, within);
          look.circle(c.x, c.y, D, j);
        }
        return look?.found() ?? null;
      },
      bump(me, hit) {
        if (hit.kind !== 'block') {
          const into = -(me.vx * hit.normal[0] + me.vy * hit.normal[1]);
          if (into > 0) o.knock?.(into, hit);
          return;
        }
        const c = bodies[hit.index];
        let nx = c.x - me.x;
        let ny = c.y - me.y;
        const d = len(nx, ny) || 1;
        nx /= d;
        ny /= d;
        const rel = (me.vx - c.vx) * nx + (me.vy - c.vy) * ny;
        if (rel > 0) {
          const imp = (rel * (1 + o.bounce)) / 2;
          me.vx -= imp * nx;
          me.vy -= imp * ny;
          c.vx = roundTo(c.vx + imp * nx, 1);
          c.vy = roundTo(c.vy + imp * ny, 1);
          o.hit?.(rel);
        } else {
          // Grazing past a body that moves away faster: step clear of it.
          me.x -= nx * 0.05;
          me.y -= ny * 0.05;
          const own = me.vx * nx + me.vy * ny;
          me.vx -= own * nx;
          me.vy -= own * ny;
        }
        return true;
      },
    });
  }
  if (any) separate(bodies, D, skip);
}

/** Pushes apart bodies that overlap. */
function separate(bodies: Body[], D: number, skip: readonly number[] = []) {
  for (let i = 0; i < bodies.length; i++) {
    if (skip.includes(i)) continue;
    const a = bodies[i];
    for (let j = i + 1; j < bodies.length; j++) {
      const b = bodies[j];
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const d2 = dx * dx + dy * dy;
      if (d2 >= (D - 0.05) * (D - 0.05) || skip.includes(j)) continue;
      const d = Math.sqrt(d2);
      const nx = d > 1e-6 ? dx / d : 0;
      const ny = d > 1e-6 ? dy / d : 1;
      const push = (D - d) / 2;
      a.x = roundTo(a.x - nx * push);
      a.y = roundTo(a.y - ny * push);
      b.x = roundTo(b.x + nx * push);
      b.y = roundTo(b.y + ny * push);
    }
  }
}
