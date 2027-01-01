// Throwing a body through the air onto an open arena, where it lands, slides,
// and shoves whatever lies there. Only arithmetic and `Math.sqrt`, so a view
// replays exactly what the rules computed.
import {
  type AirBody,
  type Arena,
  arcs,
  type Impact,
  type Point,
  type Roll,
  type Spots,
  type Sunk,
  toShot,
} from 'zolvery';

/** How one kind of throw flies and what it does on landing. */
export interface Arc {
  /** Seconds in the air. */
  time: number;
  /** Height it leaves the hand. */
  lift: number;
  /** How far it slides after landing on open ground. */
  slide: number;
  /** Least it carries on when it comes down on another body. */
  shove: number;
  /** From 0 to 1, how much it follows through after its first hit. */
  follow?: number;
  /** A body landing this close to a hole's center drops straight in. */
  catch: number;
}

/** A flight from hand to ground. */
export interface Flight {
  from: Point;
  /** Where it comes down. */
  at: Point;
  /** Unit direction over the ground. */
  dir: Point;
  time: number;
  body: AirBody;
}

/** What a toss did. Times count from the release. */
export interface Tossed extends Roll {
  flight: Flight;
  /** `ground` missed the arena, `hole` dropped straight in, `land` touched down on it. */
  touch: 'ground' | 'hole' | 'land';
}

export interface Tosser {
  readonly arena: Arena;
  flight(from: Point, at: Point, arc: Arc): Flight;
  /** Where a flight is `t` seconds after release. */
  along(f: Flight, t: number): { x: number; y: number; z: number };
  /** Throws body `body` from `from` to land at `at`. `spots[body]` is ignored. */
  toss(
    spots: readonly (Point | null)[],
    body: number,
    from: Point,
    at: Point,
    arc: Arc,
    record?: boolean,
  ): Tossed;
}

const RATE = 60;

/** Builds a thrower for an arena with open edges. */
export function tosser(arena: Arena, gravity = 1600): Tosser {
  const air = arcs({ gravity, rate: RATE });
  const D = arena.radius * 2;
  const holes = arena.options.holes ?? [];
  const inside = (x: number, y: number) => x > 0 && y > 0 && x < arena.width && y < arena.height;

  const flight = (from: Point, at: Point, arc: Arc): Flight => {
    const body: AirBody = { x: from[0], y: from[1], z: arc.lift, vx: 0, vy: 0, vz: 0 };
    const time = air.lob(body, at[0], at[1], { time: arc.time });
    const dx = at[0] - from[0];
    const dy = at[1] - from[1];
    const d = Math.sqrt(dx * dx + dy * dy) || 1;
    return { from, at, dir: [dx / d, dy / d], time, body };
  };

  const along = (f: Flight, t: number) => {
    if (t >= f.time) return { x: f.at[0], y: f.at[1], z: 0 };
    return air.after(f.body, Math.max(0, t));
  };

  const blocker = (spots: readonly (Point | null)[], x: number, y: number, gap: number) => {
    let found = -1;
    let near = gap * gap;
    for (let i = 0; i < spots.length; i++) {
      const p = spots[i];
      if (!p) continue;
      const d = (p[0] - x) * (p[0] - x) + (p[1] - y) * (p[1] - y);
      if (d < near) {
        near = d;
        found = i;
      }
    }
    return found;
  };

  /** Where a body coming down on others meets them: backed off against its flight. */
  const contact = (spots: readonly (Point | null)[], at: Point, dir: Point): Point => {
    let x = at[0];
    let y = at[1];
    for (let n = 0; n < spots.length; n++) {
      const i = blocker(spots, x, y, D);
      if (i < 0) break;
      const p = spots[i]!;
      const ox = p[0] - x;
      const oy = p[1] - y;
      const ahead = ox * dir[0] + oy * dir[1];
      const side = Math.max(0, ox * ox + oy * oy - ahead * ahead);
      const back = Math.sqrt(Math.max(0, (D + 0.5) * (D + 0.5) - side)) - ahead;
      x -= dir[0] * back;
      y -= dir[1] * back;
    }
    if (inside(x, y) && blocker(spots, x, y, D) < 0) return [x, y];
    return arena.place(spots, at);
  };

  const toss: Tosser['toss'] = (spots, body, from, at, arc, record = false) => {
    const f = flight(from, at, arc);
    const rest: Spots = spots.map((p, i) => (i === body ? null : p));
    const out: Tossed = {
      flight: f,
      touch: 'land',
      spots: rest,
      first: -1,
      hits: [],
      drops: [],
      time: f.time,
      cost: 20,
    };
    const frames: number[][] = [];
    const lead = Math.round(f.time * RATE);
    if (record) {
      const still: number[] = [];
      for (const p of rest) still.push(p ? p[0] : NaN, p ? p[1] : NaN);
      for (let k = 0; k < lead; k++) {
        const fr = still.slice();
        const q = along(f, k / RATE);
        fr[body * 2] = q.x;
        fr[body * 2 + 1] = q.y;
        frames.push(fr);
      }
      out.track = { rate: RATE, frames };
    }
    const t0 = lead / RATE;
    out.time = t0;
    const end = (hole: number) => {
      out.drops.push({ body, hole, zone: -1, t: t0, at });
      if (record) frames.push(rest.flatMap((p) => (p ? [p[0], p[1]] : [NaN, NaN])));
      return out;
    };
    if (!inside(at[0], at[1])) {
      out.touch = 'ground';
      return end(-1);
    }
    for (let h = 0; h < holes.length; h++) {
      const c = holes[h].at;
      const dx = at[0] - c[0];
      const dy = at[1] - c[1];
      if (dx * dx + dy * dy < arc.catch * arc.catch && blocker(rest, at[0], at[1], D * 0.6) < 0) {
        out.touch = 'hole';
        return end(h);
      }
    }
    const hit = blocker(rest, at[0], at[1], D) >= 0;
    const start = rest.slice();
    start[body] = hit ? contact(rest, at, f.dir) : at;
    const carry = hit ? Math.max(arc.slide, arc.shove) : arc.slide;
    const shot = toShot(f.dir[0], f.dir[1], arena.powerFor(carry) / 1000, arc.follow ?? 0);
    const r = arena.roll(start, body, shot, { record });
    out.spots = r.spots;
    out.first = r.first;
    out.hits = r.hits.map((h): Impact => ({ ...h, t: h.t + t0 }));
    out.drops = r.drops.map((d): Sunk => ({ ...d, t: d.t + t0 }));
    out.time = t0 + r.time;
    out.cost += r.cost;
    if (record && r.track) for (const fr of r.track.frames) frames.push(fr);
    return out;
  };

  return { arena, flight, along, toss };
}
