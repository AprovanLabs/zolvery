// Touch, mouse, and keys for pulling back and letting go on a `Playfield`.
import { type PointerEvent as Press, useEffect, useReducer, useRef } from 'react';
import { clampTo, type FieldView, type PadInput, type Point, readPad, useKeys } from 'zolvery';
import { limitPull, pullSize, type SlingHeard, type SlingInput, slingHands } from './sling';

export interface Grip {
  puck: number;
  /** Where along the band it is drawn from. */
  y: number;
  pull: Point;
  /** Where the puck was taken from, and when. */
  from: Point;
  at: number;
}

export interface SlingControls {
  heard: SlingHeard;
  seat: number | null;
  send: (input: SlingInput) => boolean | void;
  /** Whether play is running. */
  live: boolean;
  /** Whether play is about to start, so a press waits for it. */
  soon: boolean;
  /** The direction shots fly along x. */
  way: number;
  /** Room around the field, as given to `Playfield`. */
  margin: number;
  /** Least pull that launches. */
  least: number;
  /** What the table says this seat holds. */
  on: number;
  /** The puck a press at `at` takes, or -1. */
  pick(at: Point): number;
  /** The puck keys take next, or -1. `by` steps from `now` to another. */
  next(now: number, by: number): number;
  canTake(puck: number): boolean;
  spot(puck: number): Point;
  anchor(puck: number): number;
  /** Adjusts a pull made by hand. */
  steady?(y: number, pull: Point, touch: boolean): Point;
  /** Where keys aim a puck drawn from `y` at first. */
  aimFrom(y: number): number;
  /** The pull that sends a puck from `y` to `aim`. */
  aimAt(y: number, aim: number, power: number): Point;
  /** How far either side of the middle keys may aim, and that middle. */
  mid: number;
  span: number;
}

const SEND_MS = 40;
/** Pixels a pull travels before it counts. */
const SLACK = 8;
/** Milliseconds keys take to draw all the way back. */
const CHARGE = 420;
const STEER = 170;

/** Maps a place in the picture back to the field. */
function toField(v: FieldView, x: number, y: number): Point {
  const [ox, oy] = v.at(0, 0);
  const [ax, ay] = v.at(1, 0);
  const [bx, by] = v.at(0, 1);
  const dx = x - ox;
  const dy = y - oy;
  return [dx * (ax - ox) + dy * (ay - oy), dx * (bx - ox) + dy * (by - oy)];
}

export function useSling(o: SlingControls) {
  const latest = useRef(o);
  latest.current = o;
  const [, refresh] = useReducer((n: number) => n + 1, 0);
  const c = useRef({
    hands: null as ReturnType<typeof slingHands> | null,
    grip: null as Grip | null,
    fired: null as Grip | null,
    finger: -1,
    start: [0, 0] as Point,
    reach: 100,
    touch: false,
    keyed: false,
    pick: -1,
    aim: 0,
    push: [0, 0] as Point,
    taps: 0,
    sent: 0,
    owed: false,
    view: null as FieldView | null,
    early: null as { id: number; at: Point } | null,
  }).current;
  if (!c.hands && o.seat !== null)
    c.hands = slingHands(o.heard, o.seat, (i) => latest.current.send(i));

  const take = (puck: number) => {
    const l = latest.current;
    c.grip = { puck, y: l.anchor(puck), pull: [0, 0], from: l.spot(puck), at: performance.now() };
    c.hands!.take(puck);
    c.sent = performance.now();
    refresh();
  };
  const draw = (pull: Point) => {
    if (!c.grip) return;
    c.grip.pull = pull;
    const now = performance.now();
    c.owed = now - c.sent < SEND_MS;
    if (c.owed) return;
    c.sent = now;
    c.hands!.draw(pull);
  };
  const release = (cancel = false) => {
    const g = c.grip;
    if (!g) return;
    c.grip = null;
    c.finger = -1;
    c.owed = false;
    if (cancel || pullSize(g.pull) < latest.current.least) c.hands!.drop();
    else {
      c.hands!.fire(g.pull);
      c.fired = { ...g, at: performance.now() };
      c.pick = -1;
    }
    refresh();
  };

  const keyedPull = (g: Grip) => {
    const u = clampTo((performance.now() - g.at) / CHARGE, 0, 1);
    return latest.current.aimAt(g.y, c.aim, 0.25 + 0.75 * (1 - (1 - u) * (1 - u)));
  };

  const cycle = (by: number) => {
    const l = latest.current;
    if (c.grip) return;
    c.keyed = true;
    c.pick = l.next(c.pick, by);
    refresh();
  };

  useKeys((key, e) => {
    const l = latest.current;
    if (!l.live || l.seat === null || e.repeat) return;
    if (key === 'Escape' && c.grip) {
      release(true);
      return true;
    }
    if (key === 'q' || key === 'Q' || key === 'e' || key === 'E') {
      cycle(1);
      return true;
    }
  });

  useEffect(() => {
    const off = () => {
      c.early = null;
      release(true);
    };
    addEventListener('blur', off);
    return () => removeEventListener('blur', off);
  }, []);

  /** Keys arrive through `Playfield`. */
  const onPad = (raw: PadInput) => {
    const l = latest.current;
    const p = readPad(raw);
    const pressed = raw[3] !== c.taps;
    c.taps = raw[3];
    const was = c.push;
    c.push = p.pointing ? [0, 0] : [p.x, p.y];
    if (!l.live || !c.hands) return;
    if (!c.grip && c.push[0] && c.push[0] !== was[0]) cycle(c.push[0] * l.way);
    else if (!c.keyed && c.push[1]) {
      c.keyed = true;
      c.pick = l.next(-1, 0);
      refresh();
    }
    if (pressed && p.held && !c.grip) {
      c.keyed = true;
      if (c.pick < 0 || !l.canTake(c.pick)) c.pick = l.next(-1, 0);
      if (c.pick < 0) return;
      c.aim = l.aimFrom(l.anchor(c.pick));
      take(c.pick);
      draw(keyedPull(c.grip!));
    } else if (!p.held && c.grip && c.finger < 0) {
      c.grip.pull = keyedPull(c.grip);
      release();
    }
  };

  /** Call after each step with what the table now says. */
  const tick = (heard: SlingHeard, on: number, live: boolean) => {
    const l = latest.current;
    if (c.early && live) {
      const { id, at } = c.early;
      c.early = null;
      const puck = l.pick(at);
      if (puck >= 0 && !c.grip) {
        c.finger = id;
        take(puck);
      }
      return;
    }
    const g = c.grip;
    if (!g) return;
    if (!live) return release(true);
    // The table refused the grip, as when the puck had already crossed.
    if (heard.swaps[l.seat!] === c.hands!.grips && on !== g.puck) return release(true);
    if (c.finger < 0) {
      c.aim = clampTo(c.aim + (c.push[1] * STEER) / 60, l.mid - l.span, l.mid + l.span);
      draw(keyedPull(g));
    } else if (c.owed) draw(g.pull);
  };

  const place = (e: Press<HTMLElement>): Point => {
    const v = c.view!;
    const r = e.currentTarget.getBoundingClientRect();
    const m = latest.current.margin;
    const [w, h] = v.size ?? [1, 1];
    const k = Math.min(r.width / (w + 2 * m), r.height / (h + 2 * m)) || 1;
    const x = (e.clientX - r.left - (r.width - w * k) / 2) / k;
    const y = (e.clientY - r.top - (r.height - h * k) / 2) / k;
    return toField(v, x, y);
  };

  const pullOf = (e: Press<HTMLElement>): Point => {
    const l = latest.current;
    const v = c.view!;
    const dx = e.clientX - c.start[0];
    const dy = e.clientY - c.start[1];
    const far = Math.hypot(dx, dy);
    if (far <= SLACK) return [0, 0];
    const [ox, oy] = toField(v, 0, 0);
    const [fx, fy] = toField(v, dx, dy);
    const k = (far - SLACK) / far / c.reach;
    const pull = limitPull(l.way, [(fx - ox) * k, (fy - oy) * k]);
    return l.steady && c.grip ? l.steady(c.grip.y, pull, c.touch) : pull;
  };

  const handlers = {
    onPointerDown(e: Press<HTMLElement>) {
      const l = latest.current;
      const touch = e.pointerType !== 'mouse';
      if (!touch && e.button !== 0) return;
      e.preventDefault();
      if (!(l.live || l.soon) || !c.hands || c.grip || c.early || !c.view) return;
      const at = place(e);
      const puck = l.live ? l.pick(at) : -1;
      if (l.live && puck < 0) return;
      e.currentTarget.setPointerCapture?.(e.pointerId);
      const r = e.currentTarget.getBoundingClientRect();
      const long = Math.max(r.width, r.height);
      // Room behind the press, so a full pull fits on the screen.
      const [ax, ay] = c.view.at(0, 0);
      const [bx, by] = c.view.at(-l.way, 0);
      const room =
        Math.abs(bx - ax) > Math.abs(by - ay)
          ? bx < ax
            ? e.clientX
            : innerWidth - e.clientX
          : by < ay
            ? e.clientY
            : innerHeight - e.clientY;
      c.reach = clampTo(Math.min(clampTo(long * 0.17, 80, 140), room - 16), 56, 140);
      c.start = [e.clientX, e.clientY];
      c.touch = touch;
      c.keyed = false;
      c.pick = -1;
      if (!l.live) {
        c.early = { id: e.pointerId, at };
        return;
      }
      c.finger = e.pointerId;
      take(puck);
    },
    onPointerMove(e: Press<HTMLElement>) {
      if (e.pointerId === c.finger) draw(pullOf(e));
    },
    onPointerUp(e: Press<HTMLElement>) {
      if (c.early?.id === e.pointerId) c.early = null;
      if (e.pointerId !== c.finger || !c.grip) return;
      c.grip.pull = pullOf(e);
      release();
    },
    onPointerCancel(e: Press<HTMLElement>) {
      if (c.early?.id === e.pointerId) c.early = null;
      if (e.pointerId === c.finger) release(true);
    },
    onLostPointerCapture(e: Press<HTMLElement>) {
      if (c.early?.id === e.pointerId) c.early = null;
      if (e.pointerId === c.finger) release(true);
    },
  };

  if (c.keyed && o.live && !c.grip && (c.pick < 0 || !o.canTake(c.pick))) c.pick = o.next(-1, 0);

  return {
    grip: o.live ? c.grip : null,
    /** A shot let go here that the table hasn't launched yet. */
    fired:
      o.live && c.fired && o.on === c.fired.puck && performance.now() - c.fired.at < 200
        ? c.fired
        : null,
    keyed: c.keyed,
    /** The puck keys will take, or -1. */
    pick: c.keyed && o.live && !c.grip ? c.pick : -1,
    onPad,
    tick,
    handlers,
    /** Hands over how the field is drawn. */
    see(v: FieldView) {
      c.view = v;
    },
  };
}
