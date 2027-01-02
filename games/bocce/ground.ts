// The court and how balls move on it. The eight balls roll and collide in the
// kit's arena. The pallino is smaller and lighter, so it is moved along their
// recorded paths with `fly` and `sweep`. Lobs fly with `arcs`. Only arithmetic
// and `Math.sqrt`, so a view replays exactly what the rules computed.
import {
  type AirBody,
  arcs,
  type Body,
  clampTo,
  court,
  gapToLine,
  type Impact,
  type Point,
  type Roll,
  roundTo,
  type Shot,
  type Spots,
  sweep,
  toShot,
} from 'zolvery';

/** Length of the court. Throws travel toward +x. */
export const W = 1000;
export const H = 480;
/** Radius of a ball. */
export const R = 25;
/** Radius of the pallino. */
export const SMALL = 14;
/** Where throws leave the hand. */
export const START = 60;
/** Body 0 is the pallino. */
export const JACK = 0;

export const FIELD = court({ width: W, height: H });

const REACH = 1600;
const GLIDE = 3.4;
const BOUNCE = 0.62;

/** The ground the balls roll on, with boards on every side. */
export const GROUND = FIELD.arena({
  radius: R,
  reach: REACH,
  glide: GLIDE,
  bounce: BOUNCE,
  cushion: 0.6,
});
/** The same ground for the pallino. */
const LIGHT = FIELD.arena({ radius: SMALL, reach: REACH, glide: GLIDE, cushion: 0.5 });
const AIR = arcs({ gravity: 1500, rate: 60 });

const RATE = 60;
const DT = 1 / RATE;
/** Distance between the middles of a ball and the pallino when they touch. */
export const TOUCH = R + SMALL;
/** The pallino's weight as a share of a ball's. */
const MASS = 0.22;
const KICK = 0.75;

/** Shortest and longest carry of a throw. */
export const NEAR = 280;
export const FAR = 1400;
/** How far a lob runs on after landing. */
const RUN = 70;
/** Least a lob carries on when it comes down on another ball. */
const SHOVE = 230;
/** Where the pallino may start along the court. */
export const JACK_NEAR = 520;
export const JACK_FAR = 850;

export const len = (x: number, y: number) => Math.sqrt(x * x + y * y);
export const gap = (a: Point, b: Point) => len(a[0] - b[0], a[1] - b[1]);

export const carryOf = (power: number) => NEAR + ((FAR - NEAR) * power) / 1000;
export const powerOf = (d: number) => clampTo((d - NEAR) / (FAR - NEAR), 0.001, 1);

export function heading(s: Shot): Point {
  const l = len(s.x, s.y) || 1;
  return [s.x / l, s.y / l];
}

// The arena's own slowing, so that the pallino slows as the balls do and a
// ball can be sent on at a chosen speed.
const DRAG = 1.6 / GLIDE;
const RUB = (1.0798374927297953 * REACH) / (GLIDE * GLIDE);
const TOP = (2.679837492729795 * REACH) / GLIDE;
let curve: number[] | null = null;

/** How far a ball moving at `v` still rolls. */
function leftAt(v: number): number {
  if (!curve) {
    curve = [0, 0];
    let s = 0;
    let sum = 0;
    while (sum < REACH) {
      s = (s + RUB * DT) / (1 - DRAG * DT);
      sum += s * DT;
      curve.push(s, sum);
    }
  }
  let lo = 0;
  let hi = curve.length / 2 - 1;
  if (v >= curve[hi * 2]) return REACH;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (curve[mid * 2] < v) lo = mid;
    else hi = mid;
  }
  const v0 = curve[lo * 2];
  const f = (v - v0) / (curve[hi * 2] - v0);
  return curve[lo * 2 + 1] + (curve[hi * 2 + 1] - curve[lo * 2 + 1]) * f;
}

const launch = (dx: number, dy: number, d: number) =>
  toShot(dx, dy, GROUND.powerFor(Math.max(1, d)) / 1000);

/** A lob's flight. */
export interface Flight {
  from: Point;
  at: Point;
  time: number;
  air: AirBody;
}

export interface Thrown extends Roll {
  flight?: Flight;
}

/** Height of a lob `t` seconds after release. */
export const heightAt = (f: Flight, t: number) =>
  t <= 0 || t >= f.time ? 0 : AIR.after(f.air, t).z;

/** Where a lob of this carry comes down, kept inside the boards. */
export function landing(from: Point, d: Point, carry: number): Point {
  let far = carry - RUN;
  if (d[0] > 1e-6) far = Math.min(far, (W - R - 1 - from[0]) / d[0]);
  if (d[1] > 1e-6) far = Math.min(far, (H - R - 1 - from[1]) / d[1]);
  if (d[1] < -1e-6) far = Math.min(far, (R + 1 - from[1]) / d[1]);
  far = Math.max(0, far);
  return [roundTo(from[0] + d[0] * far, 1), roundTo(from[1] + d[1] * far, 1)];
}

const reachOf = (i: number) => (i === JACK ? TOUCH : 2 * R);

/** Backs a landing ball off whatever lies under it. Returns where it meets it. */
function touchdown(spots: Spots, body: number, at: Point, d: Point): { at: Point; hit: boolean } {
  let [x, y] = at;
  let hit = false;
  for (let n = 0; n <= spots.length; n++) {
    let moved = false;
    for (let i = 0; i < spots.length; i++) {
      const p = spots[i];
      if (!p || i === body) continue;
      const D = reachOf(i);
      const ox = p[0] - x;
      const oy = p[1] - y;
      const o2 = ox * ox + oy * oy;
      if (o2 >= D * D) continue;
      const ahead = ox * d[0] + oy * d[1];
      const side = Math.max(0, o2 - ahead * ahead);
      const back = Math.sqrt((D + 0.5) * (D + 0.5) - side) - ahead;
      x -= d[0] * back;
      y -= d[1] * back;
      hit = moved = true;
    }
    if (!moved) break;
  }
  const others = spots.map((p, i) => (i === body || i === JACK ? null : p));
  const q: Point = [x, y];
  if (x < R || x > W - R || y < R || y > H - R || !GROUND.free(others, q))
    return { at: GROUND.place(others, at), hit };
  return { at: q, hit };
}

/** Plays out one throw of body `body`, which waits at `spots[body]`. */
export function play(
  spots: readonly (Point | null)[],
  body: number,
  s: Shot & { lob?: boolean },
  record = false,
): Thrown {
  const from = spots[body]!;
  const d = heading(s);
  const carry = carryOf(s.power);
  const start = spots.slice();
  let run = carry;
  let flight: Flight | undefined;
  if (s.lob) {
    const down = touchdown(start, body, landing(from, d, carry), d);
    start[body] = down.at;
    run = down.hit ? SHOVE : RUN;
    const air: AirBody = { x: from[0], y: from[1], z: 40, vx: 0, vy: 0, vz: 0 };
    const steps = Math.round((0.55 + gap(from, down.at) / 2200) * RATE);
    const time = AIR.lob(air, down.at[0], down.at[1], { time: steps / RATE });
    flight = { from, at: down.at, time, air };
  }
  const out: Thrown = rollAll(start, body, launch(d[0], d[1], run), record);
  if (!flight) return out;
  const lead = Math.round(flight.time * RATE);
  const t0 = lead / RATE;
  out.flight = flight;
  out.time += t0;
  for (const h of out.hits) h.t += t0;
  if (out.track) {
    const still = start.flatMap((p) => (p ? [p[0], p[1]] : [NaN, NaN]));
    const before: number[][] = [];
    for (let k = 0; k < lead; k++) {
      const row = still.slice();
      const q = AIR.after(flight.air, k / RATE);
      row[body * 2] = q.x;
      row[body * 2 + 1] = q.y;
      before.push(row);
    }
    out.track = { rate: RATE, frames: before.concat(out.track.frames) };
  }
  return out;
}

/** Whether a straight roll stops in the open, wide of the pallino. */
function wide(spots: Spots, body: number, shot: Shot, jack: Point): boolean {
  const a = spots[body]!;
  const far = GROUND.distanceFor(shot.power);
  const c = GROUND.cast(spots, body, shot.x, shot.y);
  if (c.distance <= far + 2) return false;
  const d = heading(shot);
  return (
    gapToLine(
      { x: jack[0], y: jack[1] },
      { x: a[0], y: a[1] },
      { x: a[0] + d[0] * far, y: a[1] + d[1] * far },
    ) >
    TOUCH + 2
  );
}

function rollAll(spots: Spots, body: number, shot: Shot, record: boolean): Roll {
  const jack = spots[JACK];
  const balls = spots.slice();
  balls[JACK] = null;
  if (!jack) return GROUND.roll(balls, body, shot, { record });
  if (!record && wide(balls, body, shot, jack)) {
    const quick = GROUND.roll(balls, body, shot);
    quick.spots[JACK] = jack;
    return quick;
  }
  let r = GROUND.roll(balls, body, shot, { record: true });
  let frames = r.track!.frames;
  let hits: Impact[] = r.hits.slice();
  let first = r.first;
  let firstAt = r.hits.find((h) => h.other > 0)?.t ?? Infinity;
  let cost = r.cost + frames.length * 4;
  const n = balls.length;

  const j: Body = { x: jack[0], y: jack[1], vx: 0, vy: 0 };
  const path: number[] = [j.x, j.y];
  let eased = false;
  const live: number[] = [];
  for (let i = 1; i < n; i++) if (balls[i]) live.push(i);

  const limit = RATE * 8;
  for (let k = 0; k < limit; k++) {
    const rolling = k < frames.length - 1;
    const a = frames[Math.min(k, frames.length - 1)];
    const b = rolling ? frames[k + 1] : a;
    let v = len(j.vx, j.vy);
    if (!rolling && v === 0) break;
    if (v > 0) {
      const left = v - (DRAG * v + RUB * 1.15) * DT;
      if (left <= 0) {
        j.vx = j.vy = 0;
        v = 0;
      } else {
        j.vx *= left / v;
        j.vy *= left / v;
        v = left;
      }
    }

    // The first ball the pallino meets in this step, seen from that ball.
    let met = -1;
    let soon = DT;
    for (const i of live) {
      const ax = a[i * 2];
      const ay = a[i * 2 + 1];
      const bx = (b[i * 2] - ax) * RATE;
      const by = (b[i * 2 + 1] - ay) * RATE;
      const rx = j.vx - bx;
      const ry = j.vy - by;
      if (rx === 0 && ry === 0) continue;
      const ox = ax - j.x;
      const oy = ay - j.y;
      const span = TOUCH + (Math.abs(rx) + Math.abs(ry)) * DT;
      if (ox > span || ox < -span || oy > span || oy < -span) continue;
      if (ox * rx + oy * ry <= 0) continue;
      const look = sweep({ x: j.x, y: j.y, vx: rx, vy: ry }, soon);
      look.circle(ax, ay, TOUCH, i);
      const f = look.found();
      if (f) {
        met = i;
        soon = f.t;
      }
    }

    let done = 0;
    if (met >= 0) {
      let bx = (b[met * 2] - a[met * 2]) * RATE;
      let by = (b[met * 2 + 1] - a[met * 2 + 1]) * RATE;
      if (v > 0 && soon > 0) LIGHT.fly(j, soon);
      done = soon;
      let nx = j.x - (a[met * 2] + bx * soon);
      let ny = j.y - (a[met * 2 + 1] + by * soon);
      const l = len(nx, ny) || 1;
      nx /= l;
      ny /= l;
      const rel = (bx - j.vx) * nx + (by - j.vy) * ny;
      if (rel > 0) {
        const imp = ((1 + KICK) * rel) / (1 + MASS);
        j.vx += imp * nx;
        j.vy += imp * ny;
        if (hits.length < 200)
          hits.push({ body: met, other: JACK, t: k * DT + soon, force: rel / TOP });
        if (met === body && k * DT + soon < firstAt) {
          first = JACK;
          firstAt = k * DT + soon;
        }
        // The first knock slows the thrown ball, while it is the only one moving.
        if (!eased && rolling && met === body && alone(a, b, live, body)) {
          eased = true;
          bx -= imp * MASS * nx;
          by -= imp * MASS * ny;
          const again = balls.map((_, i): Point | null =>
            balls[i] ? [a[i * 2], a[i * 2 + 1]] : null,
          );
          const speed = len(bx, by);
          const next = GROUND.roll(again, body, launch(bx, by, leftAt(speed)), { record: true });
          cost += next.cost;
          const t0 = k * DT;
          hits = hits.filter((h) => h.other === JACK || h.t <= t0);
          for (const h of next.hits) hits.push({ ...h, t: h.t + t0 });
          frames = frames.slice(0, k).concat(next.track!.frames);
          r = next;
          // Finish this step on the new path.
          const c = frames[k + 1] ?? frames[k];
          if (DT > done) LIGHT.fly(j, DT - done);
          clear(j, c, live);
          path.push(j.x, j.y);
          continue;
        }
      }
    }
    if ((j.vx || j.vy) && DT > done) LIGHT.fly(j, DT - done);
    if (met >= 0 || rolling) clear(j, b, live);
    path.push(j.x, j.y);
  }

  const steps = path.length / 2 - 1;
  cost += steps * 6;
  const end: Point = [roundTo(j.x, 1) + 0, roundTo(j.y, 1) + 0];
  const out: Roll = {
    spots: r.spots.map((p, i) => (i === JACK ? end : p)),
    first,
    hits: hits.sort((p, q) => p.t - q.t),
    drops: [],
    time: Math.max(steps, frames.length - 1) / RATE,
    cost,
  };
  if (record) {
    const all: number[][] = [];
    const last = Math.max(steps, frames.length - 1);
    for (let k = 0; k <= last; k++) {
      const row = frames[Math.min(k, frames.length - 1)].slice();
      const m = Math.min(k, steps);
      row[0] = path[m * 2];
      row[1] = path[m * 2 + 1];
      all.push(row);
    }
    out.track = { rate: RATE, frames: all };
  }
  return out;
}

const alone = (a: number[], b: number[], live: number[], body: number) =>
  live.every((i) => i === body || (a[i * 2] === b[i * 2] && a[i * 2 + 1] === b[i * 2 + 1]));

/** Eases the pallino out of any ball it overlaps, sliding along a board when pinned. */
function clear(j: Body, f: number[], live: number[]) {
  for (let pass = 0; pass < 3; pass++) {
    let any = false;
    for (const i of live) {
      const x = f[i * 2];
      const y = f[i * 2 + 1];
      let nx = j.x - x;
      let ny = j.y - y;
      const d2 = nx * nx + ny * ny;
      if (d2 >= (TOUCH - 0.05) * (TOUCH - 0.05)) continue;
      any = true;
      const d = Math.sqrt(d2) || 1;
      nx /= d;
      ny /= d;
      j.x = x + nx * TOUCH;
      j.y = y + ny * TOUCH;
      if (j.x > W - SMALL || j.x < SMALL) {
        j.x = clampTo(j.x, SMALL, W - SMALL);
        const ox = j.x - x;
        const oy = Math.sqrt(Math.max(0, TOUCH * TOUCH - ox * ox));
        const way = ny > 0.05 ? 1 : ny < -0.05 ? -1 : y < H / 2 ? 1 : -1;
        j.y = y + way * oy;
        if (j.y < SMALL || j.y > H - SMALL) j.y = y - way * oy;
      } else if (j.y > H - SMALL || j.y < SMALL) {
        j.y = clampTo(j.y, SMALL, H - SMALL);
        const oy = j.y - y;
        const ox = Math.sqrt(Math.max(0, TOUCH * TOUCH - oy * oy));
        const way = nx > 0.05 ? 1 : nx < -0.05 ? -1 : x < W / 2 ? 1 : -1;
        j.x = x + way * ox;
        if (j.x < SMALL || j.x > W - SMALL) j.x = x - way * ox;
      }
    }
    if (!any) return;
  }
}
