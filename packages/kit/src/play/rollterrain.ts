// Turns the terrain of an `ArenaMap` into walls, posts, and zones that
// bodies in an `arena` roll against.
import type { ArenaKind, ArenaMap, ArenaPiece } from './arenamap';
import type { Post, Wall, Zone } from './physics';
import { slopeOutline } from './slopes';

export interface RollTerrainOptions {
  /** Share of speed kept off obstacles, for all or by kind. Defaults to the arena's `cushion`. */
  bounce?: number | Partial<Record<ArenaKind, number>>;
  /** Radius of the bodies. Defaults to the map's. */
  radius?: number;
}

export interface RollTerrain {
  walls: Wall[];
  posts: Post[];
  /** Ground that slows or speeds bodies, from each kind's `pace`. */
  zones: Zone[];
}

/**
 * The obstacles and ground of an `ArenaMap` for `arena()`. Every obstacle
 * stops bodies. Spread the result into the arena's options, adding your own
 * posts and zones after these.
 */
export function rollTerrain(map: ArenaMap, o: RollTerrainOptions = {}): RollTerrain {
  const R = o.radius ?? map.radius;
  const walls: Wall[] = [];
  const posts: Post[] = [];
  const zones: Zone[] = [];
  const bounceOf = (p: ArenaPiece) =>
    typeof o.bounce === 'number' ? o.bounce : o.bounce?.[p.kind];
  for (const p of map.solids) {
    const b = bounceOf(p);
    const extra = b === undefined ? {} : { bounce: b };
    const dx = p.bx - p.ax;
    const dy = p.by - p.ay;
    const l = Math.sqrt(dx * dx + dy * dy);
    posts.push({ at: [p.ax, p.ay], r: p.r, ...extra });
    if (l === 0) continue;
    posts.push({ at: [p.bx, p.by], r: p.r, ...extra });
    const nx = (-dy / l) * p.r;
    const ny = (dx / l) * p.r;
    // Lines inside keep a body from being placed within a thick obstacle.
    const inner = Math.max(1, Math.ceil((2 * p.r) / (R * 1.9)));
    for (let i = 0; i <= inner; i++) {
      const k = 1 - (2 * i) / inner;
      walls.push({
        from: [p.ax + nx * k, p.ay + ny * k],
        to: [p.bx + nx * k, p.by + ny * k],
        ...extra,
      });
    }
  }
  for (const g of map.grounds) {
    const pace = map.pace((g.ax + g.bx) / 2, (g.ay + g.by) / 2);
    if (pace === 1) continue;
    zones.push({
      outline: slopeOutline({ shape: 'ramp', from: [g.ax, g.ay], to: [g.bx, g.by], r: g.r }),
      drag: 1 / Math.max(0.1, pace),
    });
  }
  return { walls, posts, zones };
}
