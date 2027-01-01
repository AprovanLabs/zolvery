// Where the wisp and the imps are drawn, at rest and through a move, so that
// no two of them ever overlap. Lengths are in cells and times in milliseconds.
import { type Field, hasBerry, type Pos, SIZE, type Trace } from './snare';

/** One move as it looked. */
export interface Step {
  from: Pos;
  to: Pos;
  trace: Trace;
}

/** The middle of a character, its size, and how solid it is. */
export interface Pose {
  x: number;
  y: number;
  k: number;
  o: number;
}

interface Key extends Pose {
  t: number;
}

/** Half the width and height of each character at full size. */
export const BOX = { wisp: [0.27, 0.4], imp: [0.305, 0.39] } as const;

const ALONE = 0.9;
const HELD = 0.74;
const PAIR = { imp: 0.68, wisp: 0.58, i: -0.19, w: 0.24 };
// Passing lanes, one above the other.
const LANE = { imp: 0.54, wisp: 0.5, i: 0.24, w: -0.26 };

const GLIDE = 150;
const PER_CELL = 22;
const RUN = 60;
const RUN_CELL = 55;
const SHIFT = 110;
const FADE = 90;
/** The longest a move is shown, so replays keep pace. */
const LONGEST = 900;

const cx = (c: number) => (c % SIZE) + 0.5;
const cy = (c: number) => Math.floor(c / SIZE) + 0.5;
const far = (a: number, b: number) => Math.abs(cx(a) - cx(b)) + Math.abs(cy(a) - cy(b));
const pose = (c: number, k: number, dx = 0, dy = 0, o = 1): Pose => ({
  x: cx(c) + dx,
  y: cy(c) + dy,
  k,
  o,
});

/** Splits a run where it goes through a burrow. */
function legs(f: Field, path: number[]): number[][] {
  const out: number[][] = [[path[0]]];
  for (let i = 1; i < path.length; i++) {
    if (f.exit[path[i - 1]] === path[i] && i > 1) out.push([path[i]]);
    else out[out.length - 1].push(path[i]);
  }
  return out;
}

/** The cells strictly between two in a line. */
export function between(a: number, b: number): number[] {
  const by =
    Math.floor(a / SIZE) === Math.floor(b / SIZE) ? Math.sign(b - a) : SIZE * Math.sign(b - a);
  const out: number[] = [];
  for (let c = a + by; by && c !== b; c += by) out.push(c);
  return out;
}

/**
 * Which side of a shared cell the wisp takes: 1 right, -1 left. It keeps to
 * the side away from where the imp came in.
 */
export function sideOf(f: Field, s?: Step): number {
  if (!s) return 1;
  for (const r of s.trace.runs) {
    const end = r.path[r.path.length - 1];
    if (end !== s.to.wisp) continue;
    const all = legs(f, r.path);
    const leg = all[all.length - 1];
    if (leg.length > 1 && cy(leg[0]) === cy(end)) return end > leg[0] ? 1 : -1;
  }
  return 1;
}

const pairImp = (c: number, side: number, z = 1) =>
  pose(c, PAIR.imp * z, PAIR.i * side * z, 0.04 * z);
const pairWisp = (c: number, side: number, z = 1) =>
  pose(c, PAIR.wisp * z, PAIR.w * side * z, 0.08 * z);
/** Pairs draw in a little on ground that frames them. */
const roomOn = (f: Field, c: number) => ('oa'.includes(f.board[c]) ? 0.88 : 1);

/** Whether the wisp stands beside a berry. */
export const byBerry = (f: Field, p: Pos) => hasBerry(f, p, p.wisp) && !p.imps.includes(p.wisp);

const sizeOn = (f: Field, c: number) => ('om~ua'.includes(f.board[c]) ? HELD : ALONE);
const loneImp = (f: Field, p: Pos, k: number) => pose(p.imps[k], sizeOn(f, p.imps[k]));
const loneWisp = (f: Field, p: Pos) =>
  byBerry(f, p) ? pairWisp(p.wisp, 1) : pose(p.wisp, sizeOn(f, p.wisp));

/** Where the wisp, then each imp, rests. */
export function restOf(f: Field, p: Pos, side = 1): Pose[] {
  const shared = p.imps.includes(p.wisp);
  const z = roomOn(f, p.wisp);
  return [
    shared ? pairWisp(p.wisp, side, z) : loneWisp(f, p),
    ...p.imps.map((c, k) => (c === p.wisp ? pairImp(c, side, z) : loneImp(f, p, k))),
  ];
}

/** Where a berry beside the wisp is drawn. */
export const berryPose = (c: number, side = 1) => pose(c, 0.64, PAIR.i * side, 0.06);

class Track {
  keys: Key[];
  constructor(p: Pose) {
    this.keys = [{ ...p, t: 0 }];
  }
  get now(): Key {
    return this.keys[this.keys.length - 1];
  }
  hold(t: number) {
    if (t > this.now.t) this.keys.push({ ...this.now, t });
    return this;
  }
  to(t: number, p: Pose) {
    this.keys.push({ ...p, t: Math.max(t, this.now.t) });
    return this;
  }
}

const ease = (u: number) => u * u * (3 - 2 * u);
const mix = (a: Pose, b: Pose, u: number): Pose => ({
  x: a.x + (b.x - a.x) * u,
  y: a.y + (b.y - a.y) * u,
  k: a.k + (b.k - a.k) * u,
  o: a.o + (b.o - a.o) * u,
});

function glideTo(tr: Track, t: number, ms: number, p: Pose) {
  const a = tr.now;
  tr.hold(t);
  for (let i = 1; i <= 6; i++) tr.to(t + (ms * i) / 6, mix(a, p, ease(i / 6)));
}

/** Turns a pair in one cell from one arrangement to another, swinging apart. */
function swing(w: Track, i: Track, c: number, t: number, ms: number, w1: Pose, i1: Pose) {
  w.hold(t);
  i.hold(t);
  const rel = (p: Pose) => ({
    a: Math.atan2(p.y - cy(c), p.x - cx(c)),
    r: Math.hypot(p.x - cx(c), p.y - cy(c)),
  });
  const [wa, ia, wb, ib] = [rel(w.now), rel(i.now), rel(w1), rel(i1)];
  const turn = (x: number, y: number) => Math.atan2(Math.sin(y - x), Math.cos(y - x));
  const dw = turn(wa.a, wb.a);
  let di = turn(ia.a, ib.a);
  if (Math.abs(dw) > 0.3 && Math.abs(di) > 0.3 && Math.sign(dw) !== Math.sign(di))
    di += Math.sign(dw) * 2 * Math.PI;
  const [w0, i0] = [w.now, i.now];
  const n = 10;
  for (let j = 1; j <= n; j++) {
    const u = ease(j / n);
    const dip = 1 - 0.3 * Math.sin(Math.PI * u);
    const at = (p: Pose, q: Pose, a: typeof wa, b: typeof wa, d: number): Pose => {
      const ang = a.a + d * u;
      const r = a.r + (b.r - a.r) * u + 0.04 * Math.sin(Math.PI * u);
      return pose(c, (p.k + (q.k - p.k) * u) * dip, Math.cos(ang) * r, Math.sin(ang) * r);
    };
    w.to(t + (ms * j) / n, j === n ? w1 : at(w0, w1, wa, wb, dw));
    i.to(t + (ms * j) / n, j === n ? i1 : at(i0, i1, ia, ib, di));
  }
}

export interface Show {
  /** Keys for the wisp, then each imp. */
  tracks: Key[][];
  ms: number;
  /** When the wisp has arrived. */
  landed: number;
  /** When each imp sets off and stops. */
  start: number[];
  arrive: number[];
}

/** The motion of one move. `was` is the side the wisp rested on before it. */
export function showOf(f: Field, s: Step, was = 1): Show {
  const before = restOf(f, s.from, was);
  const side = sideOf(f, s);
  const after = restOf(f, s.to, side);
  const tracks = before.map((p) => new Track(p));
  const w = tracks[0];
  const A = s.from.wisp;
  const B = s.to.wisp;
  const flat = cy(A) === cy(B);
  const host = s.from.imps.indexOf(A);
  const passed = between(A, B)
    .map((c) => s.from.imps.indexOf(c))
    .filter((k) => k >= 0);
  const ms = GLIDE + far(A, B) * PER_CELL;
  const z = roomOn(f, B);
  let t = 0;

  // Leaving a shared cell straight away from the imp needs no detour.
  const away = host >= 0 && flat && !passed.length && Math.sign(B - A) === was;
  if (away) {
    glideTo(w, 0, ms, after[0]);
    glideTo(tracks[host + 1], ms * 0.5, SHIFT + 40, loneImp(f, s.from, host));
    t = Math.max(ms, ms * 0.5 + SHIFT + 40);
  } else if (host < 0 && !passed.length) {
    glideTo(w, 0, ms, after[0]);
    t = ms;
  } else {
    const laneW = (c: number) => (flat ? pose(c, LANE.wisp, 0, LANE.w) : pairWisp(c, was));
    const laneI = (c: number) => (flat ? pose(c, LANE.imp, 0, LANE.i) : pairImp(c, was));
    const near = host >= 0 ? [host, ...passed] : passed;
    if (host >= 0 && flat) {
      swing(w, tracks[host + 1], A, 0, SHIFT + 60, laneW(A), laneI(A));
      t = SHIFT + 60;
    } else if (host < 0) {
      glideTo(w, 0, SHIFT, laneW(A));
      t = SHIFT;
    }
    for (const k of passed) glideTo(tracks[k + 1], 0, Math.max(t, SHIFT), laneI(s.from.imps[k]));
    t = Math.max(t, passed.length ? SHIFT : 0);
    glideTo(w, t, ms, laneW(B));
    t += ms;
    glideTo(w, t, SHIFT, after[0]);
    for (const k of near) glideTo(tracks[k + 1], t - ms * 0.3, SHIFT + 30, loneImp(f, s.from, k));
    t += SHIFT;
  }
  const landed = t;
  const arrive = s.to.imps.map(() => 0);
  const start = s.to.imps.map(() => 0);

  for (const r of s.trace.runs) {
    const tr = tracks[r.imp + 1];
    const all = legs(f, r.path);
    const end = r.path[r.path.length - 1];
    const joins = end === B;
    start[r.imp] = t;
    tr.hold(t);
    all.forEach((leg, n) => {
      const lastLeg = n === all.length - 1;
      const a = leg[0];
      const b = leg[leg.length - 1];
      const level = leg.length > 1 && cy(a) === cy(b);
      // On a level run into the wisp the imp stays centered until the end.
      // On an upright one it keeps to its own side.
      const inLane = (c: number) =>
        level ? pose(c, PAIR.imp * z, 0, 0.04 * z) : pairImp(c, side, z);
      const cruise = (c: number) => (lastLeg && joins ? inLane(c) : pose(c, ALONE));
      const goal = lastLeg ? after[r.imp + 1] : pose(b, ALONE);
      if (n > 0) {
        const p = leg.length === 1 ? goal : cruise(a);
        tr.to(t, { ...p, o: 0 });
        tr.to(t + FADE, p);
        t += FADE;
      } else if (lastLeg && joins && !level) {
        glideTo(tr, t, SHIFT, cruise(a));
        t += SHIFT;
      }
      if (leg.length > 1) {
        const dur = RUN + (leg.length - 1) * RUN_CELL;
        const from = tr.now;
        const steps = 8;
        for (let j = 1; j <= steps; j++) {
          const u = ease(j / steps);
          const c = { x: cx(a) + (cx(b) - cx(a)) * u, y: cy(a) + (cy(b) - cy(a)) * u };
          const mid = cruise(a);
          // Blend out of the first pose and into the last over half a cell.
          const d = (leg.length - 1) * u;
          const out = Math.min(1, d / 0.5);
          const into = Math.min(1, (leg.length - 1 - d) / (lastLeg && joins ? 1 : 0.5));
          let off = { x: mid.x - cx(a), y: mid.y - cy(a), k: mid.k };
          const f0 = { x: from.x - cx(a), y: from.y - cy(a), k: from.k };
          const g0 = { x: goal.x - cx(b), y: goal.y - cy(b), k: goal.k };
          const blend = (p: typeof off, q: typeof off, v: number) => ({
            x: p.x + (q.x - p.x) * v,
            y: p.y + (q.y - p.y) * v,
            k: p.k + (q.k - p.k) * v,
          });
          off = blend(f0, off, out);
          off = blend(off, g0, 1 - into);
          tr.to(
            t + (dur * j) / steps,
            j === steps ? goal : { x: c.x + off.x, y: c.y + off.y, k: off.k, o: 1 },
          );
        }
        t += dur;
      }
      if (!lastLeg) {
        tr.to(t + FADE, { ...tr.now, o: 0 });
        t += FADE;
      }
    });
    arrive[r.imp] = t;
  }
  const total = Math.max(...tracks.map((x) => x.now.t));
  const pace = Math.min(1, LONGEST / total);
  for (const tr of tracks) {
    tr.hold(total);
    for (const k of tr.keys) k.t *= pace;
  }
  return {
    tracks: tracks.map((x) => x.keys),
    ms: total * pace,
    landed: landed * pace,
    start: start.map((x) => x * pace),
    arrive: arrive.map((x) => x * pace),
  };
}

/** A track's pose at time `t`. */
export function poseAt(keys: Key[], t: number): Pose {
  for (let i = 1; i < keys.length; i++) {
    const b = keys[i];
    if (t < b.t) {
      const a = keys[i - 1];
      return mix(a, b, (t - a.t) / (b.t - a.t));
    }
  }
  return keys[keys.length - 1];
}
