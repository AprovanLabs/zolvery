// Pieces for real-time free-for-all games: one runner a seat, rounds that end
// with one side left, throws that come back, and things to pick up. Built on
// `teamSport`. Times in options are seconds; timers in state are steps.

import type { Random, Result, Seat } from '../api';
import { clampTo, leaders, type Pad, type PadInput, readPad, roundTo, toPad } from './pad';
import type { Body, Point } from './physics';
import {
  type Court,
  type CourtOptions,
  court,
  drawLuck,
  gapBetween as gap,
  gapToLine,
  type SportClock,
  type SportFlow,
  type SportFlowOptions,
  type SportPhase,
  type SportSide,
  type SportSpot,
  sportClock,
} from './sport';
import { type Runner, type SportState, type TeamSport, teamSport } from './team';

/** What one seat of a free-for-all controls. */
export interface FreeSeat {
  side: SportSide;
  /** The runner this seat steers. */
  on: number;
  /** The rival this seat aims at, or -1. */
  to: number;
  taps: number;
  alts: number;
}

/** The state `freeForAll` works on. Extend it with the game's own fields. */
export interface FreeState extends SportFlow {
  /** One runner per seat, in seat order. */
  p: Runner[];
  seats: FreeSeat[];
  /** The round under way, from 1. */
  round: number;
  /** Steps played in this round. */
  rt: number;
  /** Chance for computer players. See `drawLuck`. */
  luck: [number, number, number];
}

export interface FreeOptions extends SportFlowOptions {
  court: Court | CourtOptions;
  /** Radius of a runner. Defaults to 20. */
  radius?: number;
  /** Running speed in units a second. Defaults to 250. */
  speed?: number;
  /** Share of a change in speed taken up each sixtieth of a second. Defaults to 0.25. */
  grip?: number;
  dash?: false | { speed?: number; time?: number; rest?: number };
  /** Points for knocking a rival out. Defaults to 1. */
  knockout?: number;
  /** Points for the side left standing at the end of a round. Defaults to 1. */
  survive?: number;
}

export interface FreeForAll<S extends FreeState = FreeState> {
  readonly court: Court;
  readonly clock: SportClock;
  readonly rate: number;
  readonly maxSteps: number;
  readonly radius: number;
  readonly speed: number;
  steps(seconds: number): number;
  /** A fresh match. `seats` is a count, each on a side of its own, or each seat's side. */
  start(
    o: { goal?: number; seconds?: number; seats: number | readonly SportSide[] },
    random: Random,
  ): FreeState;
  /**
   * Advances the flow and every runner's timers one step. On `restart`, place
   * everyone with `lineUp`. While a round runs, the end of time waits for it.
   */
  tick(s: S): SportPhase;
  /** Brings every runner back at `spots`, facing the middle, and begins the next round. */
  lineUp(s: S, spots: readonly SportSpot[]): void;
  /** Reads every seat's controls. Call once a step. */
  read(s: S, inputs: readonly unknown[]): Pad[];
  push(s: S, seat: Seat, pad: Pad): Point;
  move(p: Runner, dx: number, dy: number, speed?: number, grip?: number): void;
  dash(p: Runner, dx: number, dy: number): boolean;
  dashing(p: Runner): boolean;
  stun(p: Runner, seconds: number): void;
  separate(s: S): void;
  tidy(s: S): void;
  /** Where to throw so that a moving target meets a throw of `speed`. */
  lead(from: SportSpot, to: Body, speed: number, share?: number): SportSpot;
  /** Whether runners `i` and `j` play against each other. */
  rivals(s: S, i: number, j: number): boolean;
  /** Rivals of runner `i` still in play. */
  foes(s: S, i: number): number[];
  /** The rival of runner `i` nearest `at`, or -1. */
  nearest(s: S, i: number, at?: SportSpot, ok?: (j: number) => boolean): number;
  /**
   * The rival runner `i` would aim at, or -1. Rivals along `push` or near
   * `point` are preferred, and `was` is kept when others are about as good.
   */
  aim(
    s: S,
    i: number,
    o?: { push?: Point; point?: Point; was?: number; far?: number; ok?: (j: number) => boolean },
  ): number;
  /** Takes runner `i` out of play and gives `from` the points. Play goes on. */
  knock(s: S, i: number, from?: number): void;
  /** Sides with a runner still in play. */
  standing(s: S): SportSide[];
  /**
   * Ends the round once one side or none is left, or now with `force`. The
   * match ends here when someone has won it. True when the round ended.
   */
  settle(s: S, force?: boolean): boolean;
  end(s: S): Result | null;
  /** Paths for `useRealtime({ glide })`. */
  glide(more?: readonly string[]): { paths: string[]; jump: number };
}

/**
 * Everyone for themselves on one field, each seat steering one runner, in
 * rounds that last until one side is left. Create it once at the top of a file.
 */
export function freeForAll<S extends FreeState = FreeState>(o: FreeOptions): FreeForAll<S> {
  const f: Court = 'fence' in o.court ? o.court : court(o.court);
  const clock = sportClock(o);
  const R = o.radius ?? 20;
  const u = R / 20;
  const base: TeamSport<SportState> = teamSport({
    court: f,
    size: 1,
    rate: clock.rate,
    radius: R,
    speed: o.speed ?? 250,
    grip: o.grip ?? 0.25,
    dash: o.dash,
    steal: false,
    switching: false,
  });
  const as = (s: S) => s as unknown as SportState;
  const knockout = o.knockout ?? 1;
  const survive = o.survive ?? 1;
  const by = o.by ?? 1;
  const extra = o.overtime ?? 0;

  const runner = (at: SportSpot): Runner => {
    const dx = f.cx - at.x;
    const dy = f.mid - at.y;
    const d = Math.sqrt(dx * dx + dy * dy);
    return {
      x: roundTo(at.x),
      y: roundTo(at.y),
      vx: 0,
      vy: 0,
      fx: d > 1 ? roundTo(dx / d) : 1,
      fy: d > 1 ? roundTo(dy / d) : 0,
      cool: 0,
      dash: 0,
      rest: 0,
      hit: 99,
    };
  };
  const rivals = (s: S, i: number, j: number) => s.seats[i].side !== s.seats[j].side;
  const foes = (s: S, i: number) => {
    const out: number[] = [];
    for (let j = 0; j < s.p.length; j++) if (!s.p[j].out && rivals(s, i, j)) out.push(j);
    return out;
  };
  const standing = (s: S) => {
    const out: SportSide[] = [];
    s.p.forEach((p, i) => {
      const side = s.seats[i].side;
      if (!p.out && !out.includes(side)) out.push(side);
    });
    return out;
  };

  return {
    court: f,
    clock,
    rate: clock.rate,
    maxSteps: clock.maxSteps,
    radius: R,
    speed: base.speed,
    steps: clock.steps,
    start({ goal, seconds, seats }, random) {
      const sides = typeof seats === 'number' ? Array.from({ length: seats }, (_, i) => i) : seats;
      return {
        ...clock.start({ goal, seconds, sides: Math.max(...sides) + 1 }),
        p: sides.map(() => runner({ x: f.cx, y: f.mid })),
        seats: sides.map((side, on) => ({ side, on, to: -1, taps: 0, alts: 0 })),
        round: 0,
        rt: 0,
        luck: drawLuck(random),
      };
    },
    tick(s) {
      // Rounds finish before the clock decides the match.
      const phase = clock.tick(s, true);
      if (phase === 'play') {
        s.rt++;
        base.count(as(s));
      }
      return phase;
    },
    lineUp(s, spots) {
      s.p = s.seats.map((_, i) => runner(spots[i % spots.length]));
      for (const t of s.seats) t.to = -1;
      s.round++;
      s.rt = 0;
      clock.ready(s);
    },
    read: (s, inputs) =>
      s.seats.map((t, i) => {
        const a = [t.taps];
        const b = [t.alts];
        const pad = readPad(inputs[i], a, 0, b);
        t.taps = a[0];
        t.alts = b[0];
        return pad;
      }),
    push(s, seat, pad) {
      // `teamSport` keeps a stale pointer on the seat, which these seats lack.
      const t = { on: s.seats[seat].on, stale: null };
      return base.push({ p: s.p, seats: [t] } as unknown as SportState, 0, pad);
    },
    move: base.move,
    dash: base.dash,
    dashing: base.dashing,
    stun: base.stun,
    separate: (s) => base.separate(as(s)),
    tidy: (s) => base.tidy(as(s)),
    lead: base.lead,
    rivals,
    foes,
    nearest(s, i, at = s.p[i], ok) {
      let best = -1;
      let near = Infinity;
      for (const j of foes(s, i)) {
        if (ok && !ok(j)) continue;
        const d = gap(at, s.p[j]);
        if (d < near) {
          near = d;
          best = j;
        }
      }
      return best;
    },
    aim(s, i, c = {}) {
      const p = s.p[i];
      const among = foes(s, i).filter(
        (j) => (c.far === undefined || gap(p, s.p[j]) <= c.far) && (!c.ok || c.ok(j)),
      );
      // Strafing shouldn't swing the aim, so distance counts for more than usual.
      return base.pick(as(s), i, among, {
        push: c.push,
        point: c.point,
        was: c.was,
        worth: (j) => -gap(p, s.p[j]) * 0.6 + (j === c.was ? 40 * u : 0),
      });
    },
    knock(s, i, from = -1) {
      const p = s.p[i];
      if (p.out) return;
      p.out = true;
      p.vx = p.vy = 0;
      p.dash = 0;
      delete p.stun;
      s.seats[i].to = -1;
      if (from >= 0 && rivals(s, i, from)) s.scores[s.seats[from].side] += knockout;
    },
    standing,
    settle(s, force = false) {
      const left = standing(s);
      if (s.phase !== 'play' || s.over || (left.length > 1 && !force)) return false;
      const won = left.length === 1 ? left[0] : -1;
      if (won >= 0) s.scores[won] += survive;
      clock.pause(s, won >= 0 ? 'round' : 'even', won);
      const top = leaders(s.scores);
      const sorted = s.scores.slice().sort((a, b) => b - a);
      const ahead = sorted[0] - (sorted[1] ?? 0);
      const reached = s.goal > 0 && sorted[0] >= s.goal && ahead >= by;
      if (s.extra || s.clock === 0) {
        if (top.length === 1 || (s.extra && s.clock === 0) || !extra) s.over = true;
        else {
          s.extra = true;
          s.clock = clock.steps(extra);
        }
      } else if (reached) s.over = true;
      return true;
    },
    end: (s) =>
      clock.end(
        s,
        s.seats.map((t) => t.side),
      ),
    glide: (more = []) => ({ paths: ['p.*.x', 'p.*.y', ...more], jump: 140 * u }),
  };
}

/** Controls for a computer seat of a free-for-all, pressing buttons on the way. */
export function freePad(
  seat: Pick<FreeSeat, 'taps' | 'alts'>,
  x: number,
  y: number,
  act?: 'main' | 'alt' | null,
): PadInput {
  return toPad({
    x,
    y,
    taps: act === 'main' ? seat.taps + 1 : seat.taps,
    altTaps: act === 'alt' ? seat.alts + 1 : seat.alts,
  });
}

// Throws that come back

/** Where a returning throw is: 0 in hand, 1 going out, 2 hanging, 3 coming back. */
export type ReturnLeg = 0 | 1 | 2 | 3;

/** Something thrown that comes back to its owner. */
export interface ReturnThrow extends Body {
  leg: ReturnLeg;
  /** Steps on this leg. */
  n: number;
  /** Steps the way out lasts. */
  far: number;
  /** Speed at launch, or top speed on the way back. */
  v: number;
}

export interface ReturnOptions {
  rate?: number;
  /** Speed at launch. Defaults to 800. */
  speed?: number;
  /** How far a throw goes. Defaults to 380. */
  range?: number;
  /** Share of launch speed left at the far end. Defaults to 0.35. */
  slow?: number;
  /** Seconds it hangs at the far end. Defaults to 0.25. */
  hang?: number;
  /** Top speed on the way back. Defaults to `speed`. */
  back?: number;
  /** Seconds to reach top speed on the way back. Defaults to 0.3. */
  gather?: number;
  /** Share of the way velocity turns toward the owner each sixtieth of a second. Lower loops wider. Defaults to 0.2. */
  turn?: number;
  /** How near the owner it must come to be caught. Defaults to 30. */
  catch?: number;
}

export interface ReturnFlight {
  readonly range: number;
  readonly speed: number;
  /** A throw resting in hand at `at`. */
  make(at: SportSpot): ReturnThrow;
  /** Sends `b` from `from` along (dx, dy). `range` and `speed` multiply the usual ones. */
  launch(
    b: ReturnThrow,
    from: SportSpot,
    dx: number,
    dy: number,
    o?: { range?: number; speed?: number },
  ): void;
  /** Turns `b` back now. With `rush` it comes straight back at that many times its top speed. False when it wasn't heading out. */
  recall(b: ReturnThrow, home: SportSpot, rush?: number): boolean;
  /** Puts `b` back in hand. */
  hold(b: ReturnThrow, at: SportSpot): void;
  /**
   * Moves `b` one step. `toward` bends the way out to that spot by `pull`.
   * Returns `turned` on the step the way out ends and `caught` on arrival.
   */
  step(
    b: ReturnThrow,
    home: SportSpot,
    toward?: SportSpot | null,
    pull?: number,
  ): '' | 'turned' | 'caught';
  /** Seconds a throw takes to cover `d` on the way out, at `scale` times the usual speed. */
  time(d: number, scale?: number): number;
}

/** Flights that go out, slow, hang, and curve back to whoever threw them. */
export function returnFlight(o: ReturnOptions = {}): ReturnFlight {
  const rate = o.rate ?? 60;
  const dt = 1 / rate;
  const speed = o.speed ?? 800;
  const range = o.range ?? 380;
  const slow = o.slow ?? 0.35;
  const hang = Math.round((o.hang ?? 0.25) * rate);
  const back = o.back ?? speed;
  const gather = Math.max(1, Math.round((o.gather ?? 0.3) * rate));
  const perStep = (g: number) =>
    rate === 60 || g >= 1 ? g : 1 - 1 / (1 + (g / (1 - g)) * (60 / rate));
  const turn = perStep(o.turn ?? 0.2);
  const reach = o.catch ?? 30;
  const mean = (1 + slow) / 2;

  const hold = (b: ReturnThrow, at: SportSpot) => {
    b.x = roundTo(at.x, 1);
    b.y = roundTo(at.y, 1);
    b.vx = b.vy = 0;
    b.leg = 0;
    b.n = b.far = b.v = 0;
  };
  const homeward = (b: ReturnThrow, home: SportSpot, v: number, k: number) => {
    const d = gap(b, home) || 1;
    b.vx += (((home.x - b.x) / d) * v - b.vx) * k;
    b.vy += (((home.y - b.y) / d) * v - b.vy) * k;
  };
  const go = (b: ReturnThrow) => {
    b.x = roundTo(b.x + b.vx * dt, 1);
    b.y = roundTo(b.y + b.vy * dt, 1);
    b.vx = roundTo(b.vx, 0);
    b.vy = roundTo(b.vy, 0);
  };

  return {
    range,
    speed,
    make: (at) => ({
      x: roundTo(at.x, 1),
      y: roundTo(at.y, 1),
      vx: 0,
      vy: 0,
      leg: 0,
      n: 0,
      far: 0,
      v: 0,
    }),
    hold,
    launch(b, from, dx, dy, c = {}) {
      const m = Math.sqrt(dx * dx + dy * dy) || 1;
      b.v = Math.round(speed * (c.speed ?? 1));
      b.far = Math.max(2, Math.round(((range * (c.range ?? 1)) / (b.v * mean)) * rate));
      b.x = roundTo(from.x, 1);
      b.y = roundTo(from.y, 1);
      b.vx = roundTo((dx / m) * b.v, 0);
      b.vy = roundTo((dy / m) * b.v, 0);
      b.leg = 1;
      b.n = 0;
    },
    recall(b, home, rush = 0) {
      if (b.leg !== 1 && b.leg !== 2) return false;
      b.leg = 3;
      if (rush > 0) {
        b.n = gather;
        b.v = Math.round(back * rush);
        homeward(b, home, b.v, 1);
        b.vx = roundTo(b.vx, 0);
        b.vy = roundTo(b.vy, 0);
      } else {
        b.n = 0;
        b.v = back;
      }
      return true;
    },
    step(b, home, toward, pull = 0.08) {
      if (b.leg === 0) return '';
      b.n++;
      if (b.leg === 1) {
        const v = b.v * (1 - ((1 - slow) * b.n) / b.far);
        const m = Math.sqrt(b.vx * b.vx + b.vy * b.vy) || 1;
        let ux = b.vx / m;
        let uy = b.vy / m;
        if (toward) {
          const d = gap(b, toward) || 1;
          const tx = (toward.x - b.x) / d;
          const ty = (toward.y - b.y) / d;
          if (tx * ux + ty * uy > 0) {
            const k = perStep(pull);
            ux += (tx - ux) * k;
            uy += (ty - uy) * k;
            const l = Math.sqrt(ux * ux + uy * uy) || 1;
            ux /= l;
            uy /= l;
          }
        }
        b.vx = ux * v;
        b.vy = uy * v;
        go(b);
        if (b.n < b.far) return '';
        b.leg = hang > 0 ? 2 : 3;
        b.n = 0;
        b.v = back;
        return 'turned';
      }
      if (b.leg === 2) {
        b.vx *= 0.8;
        b.vy *= 0.8;
        go(b);
        if (b.n >= hang) {
          b.leg = 3;
          b.n = 0;
        }
        return '';
      }
      const v = b.v * clampTo(0.3 + (0.7 * b.n) / gather, 0.3, 1);
      const d = gap(b, home);
      // Close in, it homes straight so it never circles its owner.
      const k = d < 120 ? Math.max(turn, 1 - d / 160) : turn;
      homeward(b, home, v, k);
      const from = { x: b.x, y: b.y };
      go(b);
      if (gapToLine(home, from, b) <= reach) {
        hold(b, home);
        return 'caught';
      }
      return '';
    },
    time(d, scale = 1) {
      const v = speed * scale;
      return d / (v * (1 - ((1 - slow) / 2) * clampTo(d / range, 0, 1)));
    },
  };
}

// Things to pick up

/** Something lying on the field to be picked up. `k` is its kind, or -1 while the place is empty. */
export interface Pickup extends SportSpot {
  k: number;
}

export interface Pickups {
  /** Empty places, one for each thing that may lie out at once. */
  at: Pickup[];
  /** Steps until the next appears. */
  next: number;
}

export interface PickupField {
  start(): Pickups;
  /** Clears the field and starts the wait over. */
  reset(f: Pickups): void;
  /**
   * Advances one step. When one is due it appears at a free spot of `spots`.
   * Returns the index of the one that appeared, or -1.
   */
  tick(f: Pickups, spots: readonly SportSpot[], random: Random): number;
  /** The index of the thing within reach of `at`, or -1. */
  near(f: Pickups, at: SportSpot, more?: number): number;
  /** Takes thing `i` off the field and returns its kind. */
  take(f: Pickups, i: number): number;
}

/** Power-ups or prizes that appear one at a time on a field. `kinds` is how many kinds there are. */
export function pickupField(o: {
  kinds: number;
  rate?: number;
  /** Most lying out at once. Defaults to 2. */
  most?: number;
  /** Seconds before the first. Defaults to 2. */
  first?: number;
  /** Seconds between them. Defaults to 5. */
  every?: number;
  /** How near one must come to be taken. Defaults to 36. */
  reach?: number;
}): PickupField {
  const rate = o.rate ?? 60;
  const first = Math.round((o.first ?? 2) * rate);
  const every = Math.round((o.every ?? 5) * rate);
  const reach = o.reach ?? 36;
  const most = o.most ?? 2;
  const reset = (f: Pickups) => {
    for (const a of f.at) a.k = -1;
    f.next = first;
  };
  return {
    start: () => ({ at: Array.from({ length: most }, () => ({ x: 0, y: 0, k: -1 })), next: first }),
    reset,
    tick(f, spots, random) {
      const i = f.at.findIndex((a) => a.k < 0);
      if (i < 0) return -1;
      if (f.next > 0 && --f.next > 0) return -1;
      f.next = every;
      const free = spots.filter((q) => !f.at.some((a) => a.k >= 0 && gap(a, q) < reach * 2));
      if (!free.length) return -1;
      const q = random.pick(free);
      const kinds: number[] = [];
      for (let k = 0; k < o.kinds; k++) if (!f.at.some((a) => a.k === k)) kinds.push(k);
      const a = f.at[i];
      a.x = q.x;
      a.y = q.y;
      a.k = kinds.length ? random.pick(kinds) : random.int(0, o.kinds - 1);
      return i;
    },
    near: (f, at, more = 0) => f.at.findIndex((a) => a.k >= 0 && gap(a, at) <= reach + more),
    take(f, i) {
      const k = f.at[i].k;
      f.at[i].k = -1;
      return k;
    },
  };
}
