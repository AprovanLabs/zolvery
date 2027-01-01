// More pieces for real-time team sports: a timing meter, a clock for each
// possession, innings, points that don't stop play, and turns on a shared side.
// Times in options are seconds; timers in state are steps. No Date, no DOM.
import type { Seat } from '../api';
import { clampTo, type Pad, type PadInput, roundTo, toPad } from './pad';
import type { SportClock, SportFlow, SportSide } from './sport';
import type { SportSeat } from './team';

// Timing meter

/** Where a timing meter stands. Keep one per seat, or one for the carrier. */
export interface ShotMeterState {
  /** Steps the meter has run, or 0 while idle. */
  rise: number;
  /** Whether it runs on after a tap, waiting for a second press. */
  latch: boolean;
  /** Half the width of the perfect zone, in steps. */
  win: number;
  /** Steps stood still, for steadiness. */
  still: number;
  /** How the last release went: -1 early, 0 perfect, 1 late, 2 none. */
  rel: number;
  /** Steps since the last release, up to 99. */
  since: number;
  /** The runner who released last, or -1. */
  by: number;
}

/** How a release went. */
export interface ShotRelease {
  /** -1 early, 0 perfect, 1 late. */
  timing: -1 | 0 | 1;
  perfect: boolean;
  /** Signed seconds from the best moment. Negative is early. */
  off: number;
  /** Seconds outside the perfect zone, 0 inside it. */
  miss: number;
  /** 1 when perfect, falling to 0 at `fade` seconds outside the zone. */
  quality: number;
}

export interface ShotMeterOptions {
  rate?: number;
  /** Seconds into the meter at which a release is best. Defaults to 0.47. */
  peak?: number;
  /** Seconds after which it releases by itself. Defaults to 0.8. */
  most?: number;
  /** A release sooner than this leaves the meter running for a second press. 0 turns tapping off. Defaults to 0.18. */
  tap?: number;
  /** Distances over which the zone narrows. Defaults to [105, 340]. */
  range?: [near: number, far: number];
  /** Half the perfect zone in seconds, near and far. Defaults to [0.107, 0.037]. */
  window?: [near: number, far: number];
  /** Share of the zone full pressure takes away. Defaults to 0.5. */
  pressure?: number;
  /** Seconds added to half the zone right after a catch. Defaults to 0.028. */
  fresh?: number;
  /** Least and most half width in seconds, before steadiness. */
  bounds?: [least: number, most: number];
  /** Seconds of standing still to become fully steady. Defaults to 0.5. */
  steady?: number;
  /** The most steadiness widens the zone, as a share. Defaults to 0.3. */
  calm?: number;
  /** Seconds outside the zone at which `quality` reaches 0. Defaults to 0.17. */
  fade?: number;
}

export interface ShotMeter {
  readonly rate: number;
  /** Steps to the best moment. */
  readonly peak: number;
  /** Steps after which it releases by itself. */
  readonly most: number;
  readonly tap: number;
  readonly steadyFor: number;
  start(): ShotMeterState;
  /** Half the perfect zone in steps for a shot under these conditions. */
  window(o?: {
    far?: number;
    /** 0 to 1. */
    pressure?: number;
    fresh?: boolean;
    /** 0 to 1. */
    steady?: number;
    /** Multiplies the zone. */
    scale?: number;
  }): number;
  /** Half the zone in steps for `seconds`. */
  zone(seconds: number): number;
  /** How steady, from 0 to 1. Most comes early. */
  steady(m: ShotMeterState): number;
  /** Counts a step of standing still, or starts over when moving. */
  settle(m: ShotMeterState, still: boolean): void;
  /** Stops the meter and forgets steadiness. The last release stays readable. */
  reset(m: ShotMeterState): void;
  /**
   * Advances one step. A press starts the meter with zone `win`. Returns the
   * release on the step it ends, else null. Call it every step, idle or not.
   */
  step(m: ShotMeterState, pad: Pad, win?: number | (() => number), by?: number): ShotRelease | null;
  /** Starts the meter now, as for a press made early. */
  begin(m: ShotMeterState, win: number, held?: boolean): void;
  /** Judges a moment `off` steps from the best one, for timing against something moving. */
  judge(off: number, win: number, m?: ShotMeterState, by?: number): ShotRelease;
  /** Whether a computer should hold the button now. `miss` runs -1 to 1, `err` is the most seconds it strays. */
  holds(m: ShotMeterState, miss: number, err: number): boolean;
  /** The step at which a computer releases. */
  aim(miss: number, err: number): number;
}

/** A hold-and-release timing meter with a perfect zone. Create it once. */
export function shotMeter(o: ShotMeterOptions = {}): ShotMeter {
  const rate = o.rate ?? 60;
  const peak = Math.max(1, Math.round((o.peak ?? 28 / 60) * rate));
  const most = Math.max(peak + 1, Math.round((o.most ?? 0.8) * rate));
  const tap = Math.round((o.tap ?? 11 / 60) * rate);
  const [near, deep] = o.range ?? [105, 340];
  const [wide, narrow] = (o.window ?? [6.4 / 60, 2.2 / 60]).map((w) => w * rate);
  const squeeze = o.pressure ?? 0.5;
  const fresh = (o.fresh ?? 1.7 / 60) * rate;
  const [least, top] = (o.bounds ?? [1.8 / 60, 8.5 / 60]).map((w) => w * rate);
  const steadyFor = Math.max(1, Math.round((o.steady ?? 0.5) * rate));
  const calm = o.calm ?? 0.3;
  const fade = o.fade ?? 10 / 60;

  const judge: ShotMeter['judge'] = (off, win, m, by = -1) => {
    const out = Math.max(0, Math.abs(off) - win);
    const perfect = out <= 0;
    const timing = perfect ? 0 : off < 0 ? -1 : 1;
    if (m) {
      m.rel = timing;
      m.since = 0;
      m.by = by;
    }
    const miss = out / rate;
    return { timing, perfect, off: off / rate, miss, quality: clampTo(1 - miss / fade, 0, 1) };
  };
  const begin: ShotMeter['begin'] = (m, win, held = true) => {
    m.win = win;
    m.rise = 1;
    m.latch = !held && tap > 0;
    m.rel = 2;
  };
  const aim = (miss: number, err: number) =>
    clampTo(peak + Math.round(miss * err * rate), tap + 2, most);
  return {
    rate,
    peak,
    most,
    tap,
    steadyFor,
    start: () => ({
      rise: 0,
      latch: false,
      win: roundTo(wide),
      still: 0,
      rel: 2,
      since: 99,
      by: -1,
    }),
    window(c = {}) {
      const k = c.far === undefined ? 0 : clampTo((c.far - near) / (deep - near || 1), 0, 1);
      const w = (wide + (narrow - wide) * k) * (1 - (c.pressure ?? 0) * squeeze) * (c.scale ?? 1);
      const whole = clampTo(w + (c.fresh ? fresh : 0), least, top) * 2 + 1;
      return roundTo((whole * (1 + calm * (c.steady ?? 0)) - 1) / 2);
    },
    zone: (seconds) => roundTo(seconds * rate),
    steady(m) {
      const left = 1 - Math.min(1, m.still / steadyFor);
      return 1 - left * left;
    },
    settle(m, still) {
      m.still = still ? Math.min(steadyFor, m.still + 1) : 0;
    },
    reset(m) {
      m.rise = 0;
      m.latch = false;
      m.still = 0;
    },
    begin,
    judge,
    step(m, pad, win, by = -1) {
      if (m.since < 99) m.since++;
      if (m.rise === 0) {
        if (pad.pressed) begin(m, typeof win === 'function' ? win() : (win ?? m.win), pad.held);
        return null;
      }
      m.rise++;
      let done = pad.pressed || m.rise >= most;
      if (!done && !pad.held && !m.latch) {
        if (m.rise > tap) done = true;
        else m.latch = true;
      }
      if (!done) return null;
      const r = judge(m.rise - peak, m.win, m, by);
      m.rise = 0;
      m.latch = false;
      m.still = 0;
      return r;
    },
    aim,
    holds: (m, miss, err) => m.rise + 1 < aim(miss, err),
  };
}

/**
 * Controls for a computer seat that hold the main button. `press` starts the
 * hold. Pass an input from `h.go()` as `base` to keep moving.
 */
export function holdPad(
  seat: Pick<SportSeat, 'taps' | 'alts'>,
  held: boolean,
  press = false,
  base?: PadInput,
): PadInput {
  return toPad({
    x: base?.[0] ?? 0,
    y: base?.[1] ?? 0,
    pointing: !!base && (base[2] & 1) !== 0,
    held,
    taps: press ? seat.taps + 1 : seat.taps,
    altTaps: seat.alts,
  });
}

// Possession clock

export interface HoldClockState {
  /** Steps left. */
  left: number;
  /** The side it runs for, or -1. */
  side: SportSide;
  /** Steps this side has had the ball. */
  used: number;
}

export interface HoldClock {
  /** Steps in a full possession. */
  readonly full: number;
  readonly rate: number;
  start(side?: SportSide): HoldClockState;
  /**
   * `side` has the ball. A change of side starts over. The same side keeps its
   * time, raised to at least `again` seconds when `won` back after a shot.
   */
  give(c: HoldClockState, side: SportSide, won?: boolean): void;
  /** Starts over for `side`. */
  reset(c: HoldClockState, side?: SportSide): void;
  /** Advances one step. True on the step time runs out. */
  tick(c: HoldClockState, running?: boolean): boolean;
  /** Seconds left. */
  seconds(c: HoldClockState): number;
}

/** A clock for one side's possession that runs on through passes. */
export function holdClock(o: {
  seconds: number;
  rate?: number;
  /** Least seconds left when a side wins its own ball back. */
  again?: number;
}): HoldClock {
  const rate = o.rate ?? 60;
  const full = Math.round(o.seconds * rate);
  const again = Math.round((o.again ?? 0) * rate);
  const reset = (c: HoldClockState, side = c.side) => {
    c.left = full;
    c.side = side;
    c.used = 0;
  };
  return {
    full,
    rate,
    start: (side = -1) => ({ left: full, side, used: 0 }),
    give(c, side, won = false) {
      if (c.side !== side) reset(c, side);
      else if (won) c.left = Math.max(c.left, again);
    },
    reset,
    tick(c, running = true) {
      if (!running || c.side < 0 || c.left <= 0) return false;
      c.used++;
      return --c.left === 0;
    },
    seconds: (c) => c.left / rate,
  };
}

// Points without stopping

/**
 * Adds points and lets play go on. Ends the match by the same rules as
 * `clock.score`. True when this ends it.
 */
export function scoreOn(
  clock: SportClock,
  s: SportFlow,
  side: SportSide,
  points = 1,
  call = 'goal',
  seconds = 1.2,
): boolean {
  const { phase, wait } = s;
  clock.score(s, side, points, call);
  if (s.over) return true;
  s.phase = phase;
  s.wait = wait;
  clock.say(s, call, side, seconds);
  return false;
}

// Innings

export interface InningsState {
  /** The inning being played, from 1. */
  n: number;
  /** 0 in the first half, 1 in the second. */
  half: number;
  /** The side attacking now. */
  side: SportSide;
  /** Outs, tackles, or plays used in this half. */
  outs: number;
  /** The side that attacks first in each inning. */
  first: SportSide;
  /** Innings in the match. */
  of: number;
}

/** What a change to the innings did. */
export type InningsChange = 'on' | 'change' | 'over';

export interface Innings {
  /** Outs that end a half. */
  readonly outs: number;
  start(o?: { count?: number; first?: SportSide }): InningsState;
  /** Uses up `n` outs, ending the half when none are left. */
  out(t: InningsState, s: SportFlow, n?: number): InningsChange;
  /** Ends this half now. */
  end(t: InningsState, s: SportFlow): InningsChange;
  /** Call after scoring. Ends the match when the side attacking second takes the lead late. */
  check(t: InningsState, s: SportFlow): InningsChange;
  /** Outs left in this half. */
  left(t: InningsState): number;
  /** Whether this is the last scheduled inning or later. */
  late(t: InningsState): boolean;
}

/**
 * Innings, drives, or any alternating possessions. Each side attacks once an
 * inning until it uses `outs`. Sets `s.over` and `s.extra` on the flow.
 */
export function innings(o: {
  /** Innings in a match. Defaults to 3. */
  count?: number;
  /** Outs, tackles, or plays in a half. Defaults to 3. */
  outs?: number;
  /** Extra innings allowed when level. 0 draws. Defaults to 1. */
  extra?: number;
  /** Whether a lead by the side attacking second ends the match at once, as in baseball. Defaults to true. */
  walkOff?: boolean;
}): Innings {
  const count = o.count ?? 3;
  const outs = o.outs ?? 3;
  const extra = o.extra ?? 1;
  const walkOff = o.walkOff ?? true;
  const late = (t: InningsState) => t.n >= t.of;
  const finish = (s: SportFlow): InningsChange => {
    s.over = true;
    return 'over';
  };
  const ahead = (t: InningsState, s: SportFlow) => s.scores[1 - t.first] > s.scores[t.first];
  const end = (t: InningsState, s: SportFlow): InningsChange => {
    if (s.over) return 'over';
    if (t.half === 0) {
      if (walkOff && late(t) && ahead(t, s)) return finish(s);
      t.half = 1;
      t.side = 1 - t.first;
    } else {
      if (late(t)) {
        if (s.scores[0] !== s.scores[1] || t.n >= t.of + extra) return finish(s);
        s.extra = true;
      }
      t.n++;
      t.half = 0;
      t.side = t.first;
    }
    t.outs = 0;
    return 'change';
  };
  return {
    outs,
    start: (c = {}) => ({
      n: 1,
      half: 0,
      side: c.first ?? 0,
      outs: 0,
      first: c.first ?? 0,
      of: c.count ?? count,
    }),
    out(t, s, n = 1) {
      t.outs += n;
      return t.outs >= outs ? end(t, s) : 'on';
    },
    end,
    check: (t, s) => (walkOff && t.half === 1 && late(t) && ahead(t, s) ? finish(s) : 'on'),
    left: (t) => Math.max(0, outs - t.outs),
    late,
  };
}

// Turns on a shared side

/** The seat of `side` whose turn is `n`th, going round the seats that share it. -1 with none. */
export function turnSeat(seats: readonly { side: SportSide }[], side: SportSide, n: number): Seat {
  const mine: Seat[] = [];
  for (let k = 0; k < seats.length; k++) if (seats[k].side === side) mine.push(k);
  return mine.length ? mine[n % mine.length] : -1;
}
