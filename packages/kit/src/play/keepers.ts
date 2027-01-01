// Goalkeepers that play by themselves, nets, and aiming at a goal.
// No Date, no DOM.
import type { Random } from '../api';
import { clampTo, type Pad, roundTo } from './pad';
import { type Arena, type Body, outlineWalls, sway, type Wall } from './physics';
import {
  type Court,
  drawLuck,
  gapBetween as gap,
  type SportSide,
  type SportSpot,
  type Sweep,
} from './sport';
import type { SportBall, SportState, TeamSport } from './team';

export interface Keeper extends SportSpot {
  /** Steps before the keeper reacts to a shot. */
  lag: number;
  /** Steps since the last save, up to 99, for drawing. */
  hit: number;
}

export interface KeeperOptions {
  /** Half the width of each goal. Defaults to 64. */
  mouth?: number;
  /** Depth of the net behind the goal line. Defaults to 40. */
  deep?: number;
  /** Whether the end walls run along the goal lines, leaving no room behind the goals. */
  flush?: boolean;
  /** Radius of the ball. Defaults to 9. */
  ball?: number;
  /** How near the keeper stops the ball. Defaults to 27. */
  reach?: number;
  /** How far off the line the keeper stands. Defaults to 34. */
  out?: number;
  /** Speed while setting up and while diving. Defaults to 150 and 200. */
  speed?: number;
  dive?: number;
  /** Least and most seconds before reacting to a shot. Defaults to [0.05, 0.25]. */
  lag?: [number, number];
  /** Chance a saved shot is played straight out to a teammate. The rest rebound. Defaults to 0.5. */
  clear?: number;
  /** Speed of that clearance. Defaults to 600. */
  clearSpeed?: number;
  /** Highest ball the keeper reaches, for balls with height. */
  high?: number;
  /** Flights that count as shots. Defaults to any flight but a pass or `rebound`. */
  shots?: readonly string[];
  /** Distance inside each post that shots aim at. Defaults to 17. */
  inset?: number;
  /** How far a shot strays: at the goal, per unit of distance, and per unit of steep angle. */
  stray?: { base?: number; far?: number; steep?: number };
}

export interface Keepers<S extends SportState = SportState> {
  readonly mouth: number;
  readonly deep: number;
  readonly reach: number;
  /** One keeper per side, in front of its goal. */
  start(): Keeper[];
  /** The x of the goal line `side` shoots at. */
  line(side: SportSide): number;
  /** The y on the goal line `side` aims at. `lean` from -1 to 1 picks a post; 0 picks the open one. */
  aim(k: readonly Keeper[], side: SportSide, from: SportSpot, lean?: number): number;
  /** The lean a pointer gives when it points into a corner of the goal, else 0. */
  lean(side: SportSide, pad: Pad): number;
  /** Where a shot from `from` at `y` really goes. `stray` scales the error. */
  stray(side: SportSide, from: SportSpot, y: number, random: Random, stray?: number): number;
  /** Delays the keeper facing a shot by `side`. `more` adds seconds. */
  warn(k: Keeper[], side: SportSide, random: Random, more?: number): void;
  /** Moves both keepers one step. */
  guard(k: Keeper[], b: SportBall): void;
  /** Adds keepers and goal lines to a sweep, using indexes from `base`. */
  meet(k: readonly Keeper[], b: SportBall, look: Sweep, body: Body, base: number): void;
  /** Reads an index given to `meet`. `side` is the keeper's side. */
  met(index: number, base: number): { kind: 'save' | 'goal'; side: SportSide } | null;
  /** The keeper or goal a ball in the air meets moving from `from` to where it is now. */
  crossed(
    k: readonly Keeper[],
    b: SportBall & { z?: number },
    from: SportSpot,
  ): { kind: 'save' | 'goal'; side: SportSide } | null;
  /**
   * `side`'s keeper stops the ball. Returns `clear` after sending a pass to the
   * most open teammate, or `rebound` with the ball loose and moving out.
   */
  save(
    s: S,
    k: Keeper[],
    side: SportSide,
    random: Random,
    pace?: number,
    b?: SportBall,
  ): 'clear' | 'rebound';
  /** The side whose goal a dead ball lies by, or -1. */
  stuck(b: SportBall): SportSide;
  /** Whether a flight counts as a shot. */
  shot(flight: string): boolean;
}

/** Walls around both nets of a court whose goal lines lie inside it. */
export function netWalls(f: Court, mouth: number, deep = 40, bounce = 0.4): Wall[] {
  return [0, 1].flatMap((side) => {
    const x = (d: number) => f.at(side, d);
    return outlineWalls(
      [
        [x(f.line), f.mid - mouth],
        [x(f.line - deep), f.mid - mouth],
        [x(f.line - deep), f.mid + mouth],
        [x(f.line), f.mid + mouth],
      ],
      false,
      bounce,
    );
  });
}

/**
 * An arena for a ball on `f` with nets at both ends. Give the court a `line` of
 * at least `deep`. With `flush` the end walls run along the goal lines.
 */
export function netArena(
  f: Court,
  mouth: number,
  r = 9,
  deep = 40,
  cushion = 0.7,
  flush = false,
): Arena {
  const walls = netWalls(f, mouth, deep);
  if (flush)
    for (const side of [0, 1]) {
      const x = f.at(side, f.line);
      walls.push(
        ...outlineWalls(
          [
            [x, 0],
            [x, f.mid - mouth],
          ],
          false,
          cushion,
        ),
        ...outlineWalls(
          [
            [x, f.mid + mouth],
            [x, f.height],
          ],
          false,
          cushion,
        ),
      );
    }
  return f.arena({ radius: r, cushion, walls });
}

/** Keepers for both goals of a `teamSport`. Create it once. */
export function goalkeepers<S extends SportState>(
  sport: TeamSport<S>,
  o: KeeperOptions = {},
): Keepers<S> {
  const f = sport.court;
  const { way, at, depth, mid } = f;
  const u = sport.radius / 20;
  const dt = 1 / sport.rate;
  const mouth = o.mouth ?? 64 * u;
  const deep = o.deep ?? 40 * u;
  const br = o.ball ?? 9 * u;
  const reach = o.reach ?? 27 * u;
  const out = o.out ?? 34 * u;
  const speed = o.speed ?? 150 * u;
  const dive = o.dive ?? 200 * u;
  const [lag0, lag1] = o.lag ?? [0.05, 0.25];
  const clear = o.clear ?? 0.5;
  const clearSpeed = o.clearSpeed ?? 600 * u;
  const high = o.high ?? Infinity;
  const edge = mouth - (o.inset ?? 17 * u);
  const base = o.stray?.base ?? 10 * u;
  const perFar = o.stray?.far ?? 0.07;
  const perSteep = o.stray?.steep ?? 14 * u;
  const line = (side: SportSide) => at(1 - side, f.line);
  const shot = (flight: string) =>
    o.shots ? o.shots.includes(flight) : !!flight && flight !== 'pass' && flight !== 'rebound';
  const ours = (b: SportBall, g: SportSide) => b.side === g && b.by < 0 && b.age < sport.steps(0.5);
  const goalX = (g: SportSide) => at(g, Math.max(f.line - br, br + 1));

  return {
    mouth,
    deep,
    reach,
    line,
    shot,
    start: () => [0, 1].map((g) => ({ x: at(g, f.line + out * 0.76), y: mid, lag: 0, hit: 99 })),
    aim(ks, side, b, lean = 0) {
      if (Math.abs(lean) > 0.3) return mid + Math.sign(lean) * edge;
      const k = ks[1 - side];
      const span = line(side) - b.x;
      const t = Math.abs(span) < 1 ? 1 : (k.x - b.x) / span;
      const up = b.y + (mid - edge - b.y) * t;
      const down = b.y + (mid + edge - b.y) * t;
      return Math.abs(up - k.y) > Math.abs(down - k.y) ? mid - edge : mid + edge;
    },
    lean(side, pad) {
      return pad.pointing &&
        depth(1 - side, pad.x) < f.line + 120 * u &&
        Math.abs(pad.y - mid) < mouth + 60 * u
        ? (pad.y - mid) / (40 * u)
        : 0;
    },
    stray(side, b, y, random, scale = 1) {
      const far = gap(b, { x: line(side), y: mid });
      const d = f.width - f.line - depth(side, b.x);
      const steep = clampTo(Math.abs(b.y - mid) / Math.max(60 * u, d) - 0.8, 0, 2);
      return y + sway(random) * (base + far * perFar + steep * perSteep) * scale * 1.7;
    },
    warn(ks, side, random, more = 0) {
      ks[1 - side].lag = sport.steps(lag0 + random.next() * (lag1 - lag0) + more);
    },
    guard(ks, b) {
      for (let g = 0; g < 2; g++) {
        const k = ks[g];
        if (k.hit < 99) k.hit++;
        const gx = at(g, f.line);
        const d0 = Math.max(20 * u, depth(g, b.x) - f.line);
        const off = b.y - mid;
        const d = Math.sqrt(d0 * d0 + off * off);
        const span = mouth - 20 * u;
        let x = gx + way(g) * Math.max(out * 0.47, (d0 / d) * out);
        let y = mid + clampTo((off / d) * mouth * 0.78, -span, span);
        let v = speed;
        if (b.has < 0 && b.vx * way(g) < -300 * u) {
          if (k.lag > 0) {
            k.lag--;
            continue;
          }
          const cross = b.y + (b.vy * (k.x - b.x)) / b.vx;
          if (Math.abs(cross - mid) < mouth + 30 * u) {
            x = k.x;
            y = clampTo(cross, mid - mouth + 10 * u, mid + mouth - 10 * u);
            v = dive;
          }
        }
        const dx = x - k.x;
        const dy = y - k.y;
        const e = Math.sqrt(dx * dx + dy * dy);
        const most = v * dt;
        const m = e > most ? most / e : 1;
        k.x = roundTo(k.x + dx * m);
        k.y = roundTo(k.y + dy * m);
      }
    },
    meet(ks, b, look, body, i) {
      for (let g = 0; g < 2; g++) {
        if (!ours(b, g) && body.vx * way(g) <= 0) look.circle(ks[g].x, ks[g].y, reach, i + g);
        look.cross(goalX(g), -way(g), mid - mouth, mid + mouth, i + 2 + g);
      }
    },
    met(index, i) {
      const n = index - i;
      if (n < 0 || n > 3) return null;
      return { kind: n < 2 ? 'save' : 'goal', side: n % 2 };
    },
    crossed(ks, b, from) {
      for (let g = 0; g < 2; g++) {
        if (b.vx * way(g) > 0) continue;
        const k = ks[g];
        if (!ours(b, g) && (b.z ?? 0) <= high) {
          const dx = b.x - from.x;
          const dy = b.y - from.y;
          const len = dx * dx + dy * dy || 1;
          const t = clampTo(((k.x - from.x) * dx + (k.y - from.y) * dy) / len, 0, 1);
          if (gap(k, { x: from.x + dx * t, y: from.y + dy * t }) < reach)
            return { kind: 'save', side: g };
        }
        const x = goalX(g);
        if ((from.x - x) * way(g) >= 0 && (b.x - x) * way(g) < 0) {
          const y = from.y + ((b.y - from.y) * (x - from.x)) / (b.x - from.x);
          if (Math.abs(y - mid) < mouth) return { kind: 'goal', side: g };
        }
      }
      return null;
    },
    save(s, ks, g, random, pace = 0, b = s.ball) {
      const k = ks[g];
      const was = shot(b.flight);
      let dir = b.y < k.y ? -1 : 1;
      if (Math.abs(b.y - k.y) < 4 * u) dir = random.next() < 0.5 ? -1 : 1;
      k.hit = 0;
      sport.drop(s, b);
      b.by = -1;
      b.side = g;
      b.age = 0;
      for (const t of s.seats) t.lock = 0;
      s.luck = drawLuck(random);
      b.x = roundTo(k.x + way(g) * (reach + 2));
      if (!was || random.next() < clear) {
        let best = -1;
        let top = -1;
        for (const i of sport.members(g)) {
          const q = s.p[i];
          if (q.out || q.stun) continue;
          const room = sport.lane(s, g, b, q) + sport.space(s, g, q);
          if (room > top) {
            top = room;
            best = i;
          }
        }
        if (best >= 0) {
          const q = s.p[best];
          const d = gap(b, q) || 1;
          b.vx = roundTo(((q.x - b.x) / d) * clearSpeed);
          b.vy = roundTo(((q.y - b.y) / d) * clearSpeed);
          b.flight = 'pass';
          b.recv = best;
          return 'clear';
        }
      }
      const v = Math.max(260 * u, pace * 0.38);
      const spread = 0.5 + random.next() * 0.8;
      const n = Math.sqrt(1 + spread * spread);
      b.vx = roundTo((way(g) * v) / n);
      b.vy = roundTo((dir * spread * v) / n);
      return 'rebound';
    },
    stuck(b) {
      if (b.flight || b.has >= 0 || Math.abs(b.vx) + Math.abs(b.vy) >= 60 * u) return -1;
      const g = f.half(b.x);
      return depth(g, b.x) < f.line + 40 * u && Math.abs(b.y - mid) < mouth + 40 * u ? g : -1;
    },
  };
}
