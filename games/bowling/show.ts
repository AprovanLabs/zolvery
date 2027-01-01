// Turns a throw into something to watch: timing, camera, and sound.
import { type Clip, type ClipSound, clampTo } from 'zolvery';
import {
  GUTTER,
  gutterAt,
  HALF,
  HEAD,
  PIT,
  pathX,
  RATE,
  type Rolled,
  roll,
  speedOf,
  spotOf,
  up,
} from './lane';
import type { Play } from './match';

export interface Show extends Clip {
  roll: Rolled;
  /** Seconds of the roll at each 1/60 s of the clip. */
  clock: number[];
  gutter: number;
  /** When the first pin was hit, in roll seconds, or -1. */
  hit: number;
  /** Clip seconds when the outcome shows. */
  reveal: number;
}

const ease = (k: number) => {
  const c = clampTo(k, 0, 1);
  return c * c * (3 - 2 * c);
};

export function makeShow(p: Play): Show {
  const r = roll(p.rack, p.throw, p.seed, true);
  const hit = r.hits.find((h) => h.other >= 0)?.t ?? -1;
  let lastFall = r.arrive;
  for (const f of r.falls) if (f && f.t > lastFall) lastFall = f.t;
  const end = r.gutter ? r.sunk : Math.max(r.sunk, lastFall + 0.45, r.arrive + 0.3);
  const v = speedOf(p.throw.power);
  // The trip down the lane takes about a second, whatever the power.
  const trip = 1.45 - p.throw.power * 0.006;
  const cruise = r.arrive / trip;

  const clock = [0];
  let t = 0;
  while (t < end && clock.length < 400) {
    let pace = cruise;
    if (hit >= 0) {
      // Slow down as the pins burst apart, then pick up again.
      const d = t - hit;
      const slow = d < 0 ? ease(1 + d / 0.12) : 1 - ease((d - 0.16) / 0.3);
      const after = d < 0 ? cruise : 1;
      pace = after + (0.32 - after) * slow;
    }
    t += pace / 60;
    clock.push(t);
  }
  const at = (rt: number) => {
    let i = 0;
    while (i < clock.length - 1 && clock[i] < rt) i++;
    return i / 60;
  };
  const time = (clock.length - 1) / 60;
  const reveal = Math.min(
    time,
    at(r.gutter ? r.arrive : Math.max(lastFall + 0.12, r.arrive + 0.25)),
  );

  const g = r.gutter ? gutterAt(p.throw) : -1;
  const sounds: ClipSound[] = [
    { t: 0, sound: 'knockHeavy', force: 0.35 + p.throw.power / 250, pitch: -2 },
  ];
  if (g >= 0) sounds.push({ t: at(g / v), sound: 'tok', force: 0.6, pitch: -3 });
  let last = -1;
  let heard = 0;
  for (const h of r.hits) {
    if (h.force < 0.08 || heard > 9) continue;
    const c = at(h.t);
    if (c - last < 0.07) continue;
    last = c;
    heard++;
    const force = clampTo(0.35 + h.force, 0, 1);
    if (heard === 1) {
      sounds.push({ t: c, sound: 'knockHeavy', force });
      if (p.knocked >= 6) sounds.push({ t: c + 0.03, sound: 'crash', force: 0.9 });
      else if (p.knocked >= 3) sounds.push({ t: c + 0.03, sound: 'clatter', force: 0.9 });
      else sounds.push({ t: c, sound: 'clack', force });
    } else if (h.other < 0) sounds.push({ t: c, sound: 'knockLight', force: force * 0.7 });
    else
      sounds.push({
        t: c,
        sound: heard % 2 ? 'tok' : 'clack',
        force: force * 0.8,
        pitch: (heard % 4) - 1,
      });
  }
  sounds.push({ t: at(r.sunk), sound: 'thud', force: 0.5 });
  if (p.call === 'strike') {
    sounds.push({ t: reveal, sound: p.streak > 1 ? 'bonus' : 'score' });
    sounds.push({ t: reveal, sound: 'cheer', force: 0.6, delay: 150 });
  } else if (p.call === 'spare') sounds.push({ t: reveal, sound: 'good' });
  else if (p.call === 'gutter' || p.call === 'miss')
    sounds.push({ t: reveal, sound: 'oops', force: 0.7 });
  sounds.sort((a, b) => a.t - b.t);

  return {
    roll: r,
    clock,
    gutter: g,
    hit,
    reveal,
    time,
    sounds,
    rest: p.call === 'strike' ? 1.3 : p.call === 'spare' ? 1 : 0.7,
  };
}

/** Roll seconds at clip second `t`. */
export function rollTime(s: Show, t: number) {
  const f = clampTo(t * 60, 0, s.clock.length - 1);
  const i = Math.floor(f);
  const a = s.clock[i];
  const b = s.clock[Math.min(s.clock.length - 1, i + 1)];
  return a + (b - a) * (f - i);
}

export interface Seen {
  x: number;
  y: number;
  /** 0 on the lane, 1 down in the gutter. */
  low: number;
  /** 0 to 1 as it drops into the pit. */
  sunk: number;
}

export interface SeenPin extends Seen {
  i: number;
  /** Seconds since it was knocked, or -1. */
  age: number;
  dx: number;
  dy: number;
  hard: number;
  /** Sideways lean of a pin that rocks, in degrees. */
  rock: number;
}

function sample(r: Rolled, body: number, t: number): [number, number] | null {
  const f = clampTo((t - r.start) * RATE, 0, r.frames.length - 1);
  const i = Math.floor(f);
  const a = r.frames[i];
  const b = r.frames[Math.min(r.frames.length - 1, i + 1)];
  const k = body * 2;
  if (Number.isNaN(a[k])) return null;
  if (Number.isNaN(b[k])) return [a[k], a[k + 1]];
  return [a[k] + (b[k] - a[k]) * (f - i), a[k + 1] + (b[k + 1] - a[k + 1]) * (f - i)];
}

function lastSeen(r: Rolled, body: number, t: number): [number, number] {
  let i = clampTo(Math.floor((t - r.start) * RATE), 0, r.frames.length - 1);
  while (i > 0 && Number.isNaN(r.frames[i][body * 2])) i--;
  return [r.frames[i][body * 2], r.frames[i][body * 2 + 1]];
}

export function ballAt(p: Play, s: Show, t: number): Seen {
  const r = s.roll;
  const v = speedOf(p.throw.power);
  const sunk = clampTo((t - r.sunk) / 0.18, 0, 1);
  if (r.gutter || t < r.start) {
    const y = Math.min(PIT, Math.max(0, t) * v);
    let x = pathX(p.throw, y);
    let low = 0;
    if (s.gutter >= 0 && y >= s.gutter) {
      const side = pathX(p.throw, s.gutter) < 0 ? -1 : 1;
      low = ease((y - s.gutter) / 60);
      x = side * (HALF + (GUTTER / 2) * low);
    }
    return { x, y, low, sunk };
  }
  const q = sample(r, 0, t) ?? lastSeen(r, 0, t);
  return { x: q[0], y: q[1], low: Math.abs(q[0]) > HALF ? 1 : 0, sunk };
}

export function standing(rack: number, seed: number): SeenPin[] {
  const out: SeenPin[] = [];
  for (let i = 0; i < 10; i++) {
    if (!up(rack, i)) continue;
    const [x, y] = spotOf(seed, i);
    out.push({ i, x, y, low: 0, sunk: 0, age: -1, dx: 0, dy: 0, hard: 0, rock: 0 });
  }
  return out;
}

export function pinsAt(p: Play, s: Show, t: number): SeenPin[] {
  const r = s.roll;
  const out = standing(p.rack, p.seed);
  if (r.gutter || t < r.start) return out;
  for (const pin of out) {
    const f = r.falls[pin.i];
    if (f && t >= f.t) {
      const q = sample(r, pin.i + 1, t) ?? lastSeen(r, pin.i + 1, t);
      pin.x = q[0];
      pin.y = q[1];
      pin.age = t - f.t;
      pin.dx = f.dx;
      pin.dy = f.dy;
      pin.hard = f.hard;
      pin.low = clampTo((Math.abs(q[0]) - HALF) / 8, 0, 1);
      if (f.gone >= 0) pin.sunk = clampTo((t - f.gone) / 0.14, 0, 1);
    } else if (r.rocks[pin.i] >= 0 && t >= r.rocks[pin.i]) {
      const a = t - r.rocks[pin.i];
      pin.rock = Math.sin(a * 28) * 12 * Math.max(0, 1 - a / 0.9);
    }
  }
  return out.filter((q) => q.sunk < 1);
}

// The camera. The lane is drawn shorter than it is and the pin deck deeper,
// so every pin can be seen from behind the ball.

const DECK = HEAD - 60;
const SHORT = 0.5;
const DEEP = 1.6;
const depth = (y: number) => (y < DECK ? y * SHORT : DECK * SHORT + (y - DECK) * DEEP);
const undepth = (d: number) => (d < DECK * SHORT ? d / SHORT : DECK + (d - DECK * SHORT) / DEEP);

export interface Camera {
  w: number;
  h: number;
  /** Screen x, screen y, and pixels per centimeter. */
  at(x: number, y: number, z?: number): [number, number, number];
  /** Lane x under screen x at lane depth y. */
  xAt(sx: number, y: number): number;
  /** Nearest lane depth worth drawing. */
  near: number;
}

/** Where a point on the floor lands on screen, and how large it is drawn. */
interface Mark {
  y: number;
  s: number;
}

const mix = (a: number, b: number, k: number) => a + (b - a) * k;

/** `zoom` runs from 0 behind the foul line to 1 close to the pins. */
export function camera(w: number, h: number, zoom = 0, lean = 0): Camera {
  const k = ease(zoom);
  const span = depth(HEAD);
  // The lane fills the width, short of outgrowing the height.
  const s0 = Math.min(w / 158, h / 130);
  const ratio = 0.56;
  const near0: Mark = { y: h * 0.92, s: s0 };
  const far0: Mark = { y: Math.max(h * 0.32, 86 * s0 * ratio + 22), s: s0 * ratio };
  const s1 = Math.min(w / 142, h / 150);
  const r1 = 0.42;
  const far1: Mark = { y: Math.min(h * 0.72, Math.max(h * 0.6, 96 * s1 + 40)), s: s1 };
  const near1: Mark = { y: far1.y + (s1 / r1 - s1) * 190, s: s1 / r1 };

  const y0 = mix(near0.y, near1.y, k);
  const y1 = mix(far0.y, far1.y, k);
  const a = mix(near0.s, near1.s, k);
  const b = mix(far0.s, far1.s, k);
  const back = (span * b) / (a - b);
  const focal = a * back;
  const lift = (y0 - y1) / (a - b);
  const hz = y0 - lift * a;
  const cx = w / 2;
  const camX = lean * k;
  const least = back * 0.25 + 20;
  const scale = (y: number) => focal / Math.max(least, depth(y) + back);
  // The depth at which the floor leaves the bottom of the picture.
  const bottom = (h + 40 - hz) / lift;
  const nearD = Math.max(least - back, focal / Math.max(0.01, bottom) - back);
  return {
    w,
    h,
    near: undepth(nearD),
    at(x, y, z = 0) {
      const s = scale(y);
      return [cx + (x - camX) * s, hz + (lift - z) * s, s];
    },
    xAt: (sx, y) => (sx - cx) / scale(y) + camX,
  };
}

/** How far the camera has followed the ball. */
export function follow(s: Show, t: number) {
  const r = s.roll;
  return clampTo((t - r.arrive * 0.2) / (r.arrive * 0.85), 0, 1);
}
