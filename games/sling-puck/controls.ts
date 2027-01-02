// Touch, mouse, and keys for pulling back and letting go on a `Playfield`.
import { useEffect, useReducer, useRef } from 'react';
import {
  clampTo,
  type FieldGrab,
  type FieldTouch,
  type FieldView,
  type Pad,
  type PadInput,
  type Point,
  useKeys,
} from 'zolvery';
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

/** Turns a direction in the picture into one on the field. */
function toField(v: FieldView, x: number, y: number): Point {
  const [ox, oy] = v.at(0, 0);
  const [ax, ay] = v.at(1, 0);
  const [bx, by] = v.at(0, 1);
  return [x * (ax - ox) + y * (ay - oy), x * (bx - ox) + y * (by - oy)];
}

export function useSling(o: SlingControls) {
  const latest = useRef(o);
  latest.current = o;
  const [, refresh] = useReducer((n: number) => n + 1, 0);
  const c = useRef({
    hands: null as ReturnType<typeof slingHands> | null,
    grip: null as Grip | null,
    fired: null as Grip | null,
    /** The pointer that holds the grip, or null when keys hold it. */
    finger: null as number | null,
    start: [0, 0] as Point,
    reach: 100,
    touch: false,
    keyed: false,
    pick: -1,
    aim: 0,
    push: [0, 0] as Point,
    sent: 0,
    owed: false,
    early: null as { id: number; at: Point } | null,
    /** An input the match refused while held, to send once play goes on. */
    unsent: null as SlingInput | null,
  }).current;
  const post = (i: SlingInput) => {
    c.unsent = latest.current.send(i) === false ? i : null;
  };
  if (!c.hands && o.seat !== null) c.hands = slingHands(o.heard, o.seat, post);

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
    c.finger = null;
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
  const onPad = (_: PadInput, p: Pad) => {
    const l = latest.current;
    const was = c.push;
    c.push = p.pointing ? [0, 0] : [p.x, p.y];
    if (!l.live || !c.hands) return;
    if (!c.grip && c.push[0] && c.push[0] !== was[0]) cycle(c.push[0] * l.way);
    else if (!c.keyed && c.push[1]) {
      c.keyed = true;
      c.pick = l.next(-1, 0);
      refresh();
    }
    if (p.pressed && p.held && !c.grip) {
      c.keyed = true;
      if (c.pick < 0 || !l.canTake(c.pick)) c.pick = l.next(-1, 0);
      if (c.pick < 0) return;
      c.aim = l.aimFrom(l.anchor(c.pick));
      take(c.pick);
      draw(keyedPull(c.grip!));
    } else if (!p.held && c.grip && c.finger === null) {
      c.grip.pull = keyedPull(c.grip);
      release();
    }
  };

  /** Call after each step with what the table now says. */
  const tick = (heard: SlingHeard, on: number, live: boolean) => {
    const l = latest.current;
    if (c.unsent) post(c.unsent);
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
    if (c.finger === null) {
      c.aim = clampTo(c.aim + (c.push[1] * STEER) / 60, l.mid - l.span, l.mid + l.span);
      draw(keyedPull(g));
    } else if (c.owed) draw(g.pull);
  };

  const pullOf = (p: FieldTouch): Point => {
    const l = latest.current;
    const dx = p.x - c.start[0];
    const dy = p.y - c.start[1];
    const far = Math.hypot(dx, dy);
    if (far <= SLACK) return [0, 0];
    const [fx, fy] = toField(p.view, dx, dy);
    const k = (far - SLACK) / far / c.reach;
    const pull = limitPull(l.way, [fx * k, fy * k]);
    return l.steady && c.grip ? l.steady(c.grip.y, pull, c.touch) : pull;
  };

  const grab: FieldGrab = {
    label: 'Pull back a puck and let go',
    className: o.live && c.grip ? 'sling-grab sling-grabbing' : 'sling-grab',
    down(p) {
      const l = latest.current;
      if (!p.touch && p.button !== 0) return;
      if (!(l.live || l.soon) || !c.hands || c.grip || c.early) return;
      const puck = l.live ? l.pick(p.at) : -1;
      if (l.live && puck < 0) return;
      p.hold();
      const long = Math.max(p.box.width, p.box.height);
      // Room behind the press, so a full pull fits on the screen.
      const [ax, ay] = p.view.at(0, 0);
      const [bx, by] = p.view.at(-l.way, 0);
      const room =
        Math.abs(bx - ax) > Math.abs(by - ay)
          ? bx < ax
            ? p.x
            : innerWidth - p.x
          : by < ay
            ? p.y
            : innerHeight - p.y;
      c.reach = clampTo(Math.min(clampTo(long * 0.17, 80, 140), room - 16), 56, 140);
      c.start = [p.x, p.y];
      c.touch = p.touch;
      c.keyed = false;
      c.pick = -1;
      if (!l.live) {
        c.early = { id: p.id, at: p.at };
        return;
      }
      c.finger = p.id;
      take(puck);
    },
    move(p) {
      if (p.id === c.finger) draw(pullOf(p));
    },
    up(p, cancelled) {
      if (c.early?.id === p.id) c.early = null;
      if (p.id !== c.finger || !c.grip) return;
      if (cancelled) return release(true);
      c.grip.pull = pullOf(p);
      release();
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
    grab,
  };
}
