// One-thumb controls for sliding along one axis: drag sideways to slide, tap
// or flick up to act, flick down for a second action. A flick carries its
// slope and how fast it went. Keys and buttons from `Playfield` and a mouse
// feed the same controls.
import { type PointerEvent as Press, useEffect, useRef } from 'react';
import { clampTo, type PadInput, readPad } from 'zolvery';

export interface ThumbCounts {
  taps: number;
  alts: number;
  aims: number;
  slope?: number;
  /** How fast the flick went, from 0 to 1. */
  force?: number;
}

export interface ThumbOptions {
  live: boolean;
  /** Where the slide stands now, from -1 to 1. */
  at: number;
  /** Counts the rules have already heard, so a reloaded view carries on from them. */
  counts: ThumbCounts;
  /** Field units one unit of slide moves under a finger. */
  travel: number;
  /** Width of the surface in field units. */
  width: number;
  /** 1 when screen right and up match the table's axes, -1 when turned round. */
  sign: number;
  encode(move: { u: number } | { push: number }, c: ThumbCounts): PadInput;
  send(input: PadInput): void;
}

const SEND_MS = 33;
const TAP_MS = 320;
const TAP_DRIFT = 12;
/** The stretch of a stroke read as a flick. */
const FLICK_MS = 110;
const FLICK_FAR = 24;
const FLICK_SPEED = 0.3;
/** How long a flick is followed to measure its speed. */
const MEASURE_MS = 40;
/** Flick speeds, in pixels a millisecond, of the softest and hardest kick. */
const GENTLE = 0.45;
const FIERCE = 1.5;
const REARM_MS = 220;
/** Share of the surface's width a mouse crosses to cover the whole slide. */
const REACH = 0.7;

interface Stroke {
  x: number;
  y: number;
  t: number;
  dx: number;
  dy: number;
  dt: number;
}

interface Sample {
  x: number;
  y: number;
  t: number;
  u: number;
}

export function useThumb(o: ThumbOptions) {
  const latest = useRef(o);
  latest.current = o;
  const c = useRef({
    u: o.at,
    push: 0,
    keys: false,
    up: 0,
    counts: { taps: o.counts.taps, alts: o.counts.alts, aims: o.counts.aims } as ThumbCounts,
    seen: [0, 0],
    finger: -1,
    x0: 0,
    y0: 0,
    t0: 0,
    last: 0,
    far: 0,
    fired: -1e9,
    trail: [] as Sample[],
    stroke: null as Stroke | null,
    due: 0 as unknown as ReturnType<typeof setTimeout>,
    sent: '',
    sentAt: 0,
    timer: 0 as unknown as ReturnType<typeof setTimeout>,
  }).current;

  const send = (now = true) => {
    const l = latest.current;
    clearTimeout(c.timer);
    if (!l.live) return;
    const wait = c.sentAt + SEND_MS - performance.now();
    if (!now && wait > 0) {
      c.timer = setTimeout(() => send(true), wait);
      return;
    }
    const input = l.encode(c.keys ? { push: c.push } : { u: c.u }, c.counts);
    const key = input.join();
    if (key === c.sent) return;
    c.sent = key;
    c.sentAt = performance.now();
    l.send(input);
  };
  const kick = (slope?: number, force?: number) => {
    if (slope === undefined) c.counts.taps++;
    else {
      c.counts.aims++;
      c.counts.slope = slope;
      c.counts.force = force;
    }
    send();
  };
  const release = () => {
    clearTimeout(c.due);
    const f = c.stroke;
    if (!f) return;
    c.stroke = null;
    const speed = Math.hypot(f.dx, f.dy) / f.dt;
    kick((f.dx / -f.dy) * latest.current.sign, clampTo((speed - GENTLE) / (FIERCE - GENTLE), 0, 1));
  };
  const second = () => {
    c.counts.alts++;
    send();
  };
  const point = (u: number) => {
    c.keys = false;
    c.push = 0;
    c.u = clampTo(u, -1, 1);
    send(false);
  };

  useEffect(() => {
    if (o.live) {
      c.u = latest.current.at;
      c.sent = '';
      if (c.keys) send();
    } else {
      c.finger = -1;
      c.stroke = null;
      c.keys = false;
      c.push = 0;
    }
    return () => {
      clearTimeout(c.timer);
      clearTimeout(c.due);
    };
  }, [o.live]);

  /** Takes what `Playfield` hears from keys and its buttons. */
  const onPad = (raw: PadInput) => {
    const l = latest.current;
    const p = readPad(raw);
    const taps = raw[3];
    const alts = raw[4] ?? 0;
    const tapped = taps !== c.seen[0];
    const alted = alts !== c.seen[1];
    c.seen = [taps, alts];
    if (!p.pointing) {
      const up = Math.sign(p.x * l.sign);
      if (up !== c.up) {
        c.up = up;
        if (up > 0) c.counts.taps++;
        if (up < 0) c.counts.alts++;
      }
      if (p.y || c.keys) {
        c.keys = true;
        c.push = p.y;
      }
    }
    if (tapped) c.counts.taps++;
    if (alted) c.counts.alts++;
    send();
  };

  const hover = (e: Press<HTMLElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    const f = ((e.clientX - r.left) / r.width - 0.5) * 2;
    point((f / REACH) * latest.current.sign);
  };

  const flick = (now: Sample) => {
    const f = c.stroke;
    if (f) {
      if (f.y - now.y > -f.dy) {
        f.dx = now.x - f.x;
        f.dy = now.y - f.y;
        f.dt = Math.max(16, now.t - f.t);
      }
      c.last = now.x;
      return true;
    }
    const trail = c.trail;
    while (trail.length > 1 && now.t - trail[1].t > FLICK_MS) trail.shift();
    if (now.t - c.fired < REARM_MS) return false;
    // The stroke may start anywhere in the recent trail.
    for (let i = 0; i < trail.length; i++) {
      const a = trail[i];
      const dx = now.x - a.x;
      const dy = now.y - a.y;
      // A finger that rested sends nothing, so its stroke began just before it moved again.
      const began = Math.max(a.t, (trail[i + 1] ?? now).t - 16);
      const dt = Math.max(16, now.t - began);
      if (Math.abs(dy) < FLICK_FAR || Math.abs(dy) / dt < FLICK_SPEED) continue;
      if (Math.abs(dx) > Math.abs(dy) * 1.25) continue;
      c.fired = now.t;
      c.far = Infinity;
      c.trail = [now];
      // A slanted flick shouldn't drag the slide along.
      c.u = a.u;
      c.last = now.x;
      if (dy < 0) {
        c.stroke = { x: a.x, y: a.y, t: began, dx, dy, dt };
        c.due = setTimeout(release, MEASURE_MS);
      } else second();
      return true;
    }
    return false;
  };

  const surface = {
    onPointerDown(e: Press<HTMLElement>) {
      const l = latest.current;
      if (!l.live) return;
      e.preventDefault();
      if (e.pointerType === 'mouse') {
        if (e.button === 2) second();
        else if (e.button === 0) kick();
        return;
      }
      if (c.finger !== -1) {
        kick();
        return;
      }
      // Keeps the stroke going when the thumb leaves the table.
      if (e.isTrusted) e.currentTarget.setPointerCapture?.(e.pointerId);
      const t = e.timeStamp;
      c.finger = e.pointerId;
      c.x0 = c.last = e.clientX;
      c.y0 = e.clientY;
      c.t0 = t;
      c.far = 0;
      c.fired = -1e9;
      c.u = l.at;
      c.trail = [{ x: e.clientX, y: e.clientY, t, u: c.u }];
    },
    onPointerMove(e: Press<HTMLElement>) {
      const l = latest.current;
      if (!l.live) return;
      if (e.pointerType === 'mouse') return hover(e);
      if (e.pointerId !== c.finger) return;
      const now = { x: e.clientX, y: e.clientY, t: e.timeStamp, u: c.u };
      c.far = Math.max(c.far, Math.hypot(now.x - c.x0, now.y - c.y0));
      if (flick(now)) return;
      const dx = now.x - c.last;
      c.last = now.x;
      const span = (l.travel / l.width) * e.currentTarget.clientWidth;
      if (c.far > 4 && now.t - c.fired > 120) point(c.u + (dx / span) * l.sign);
      now.u = c.u;
      c.trail.push(now);
    },
    onPointerUp(e: Press<HTMLElement>) {
      if (e.pointerId !== c.finger) return;
      c.finger = -1;
      const t = e.timeStamp;
      if (flick({ x: e.clientX, y: e.clientY, t, u: c.u })) {
        release();
        return;
      }
      if (t - c.t0 < TAP_MS && c.far < TAP_DRIFT) {
        if (c.keys) c.u = latest.current.at;
        kick();
      } else send();
    },
    onPointerCancel(e: Press<HTMLElement>) {
      if (e.pointerId === c.finger) {
        c.finger = -1;
        release();
      }
    },
    onLostPointerCapture(e: Press<HTMLElement>) {
      if (e.pointerId === c.finger) c.finger = -1;
    },
    onContextMenu(e: { preventDefault(): void }) {
      e.preventDefault();
    },
  };
  return { onPad, surface };
}
