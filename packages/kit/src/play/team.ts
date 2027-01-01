// Runners, control, possession, and team play for real-time team sports.
// Times in options are seconds; timers in state are steps. No Date, no DOM.
import type { Random, Result, Seat, SquadDef, SquadStart, Strength } from '../api';
import {
  approach,
  clampTo,
  type Pad,
  type PadInput,
  readPad,
  roundTo,
  steerBy,
  toPad,
} from './pad';
import type { Arena, Body, Bump, Point } from './physics';
import {
  alternateSides,
  type Court,
  type CourtOptions,
  court,
  gapBetween as dist,
  drawLuck,
  gapToLine,
  type SportClock,
  type SportFlow,
  type SportFlowOptions,
  type SportSide,
  type SportSpot,
  type Sweep,
  sportClock,
  sweep,
} from './sport';
import {
  fixedSquad,
  type SportSquad,
  type SportSquadOptions,
  seatSquad,
  squadInputs,
  squadOfSport,
  squadPlace,
  squadSeats,
  yieldsSeat,
} from './squad';

export {
  fixedSquad,
  type SportSquad,
  type SportSquadOptions,
  squadLeaders,
  squadSeats,
  yieldsSeat,
} from './squad';

/** One player on the field. */
export interface Runner extends Body {
  /** Facing, a unit vector. */
  fx: number;
  fy: number;
  /** Steps before this runner may touch the ball again. */
  cool: number;
  /** Steps left of a dash. */
  dash: number;
  /** Steps before the next dash. */
  rest: number;
  /** Steps since this runner last passed or shot, up to 99. */
  hit: number;
  /** Steps left held still, present only while stunned. See `stun`. */
  stun?: number;
  /** Present while this runner is out of play. */
  out?: boolean;
}

/** What one seat controls. */
export interface SportSeat {
  side: SportSide;
  /** The runner this seat steers. */
  on: number;
  /** The teammate a pass would go to, or -1. */
  to: number;
  /** A press made early, to act on when the ball arrives. */
  queued: boolean;
  /** Steps before a computer seat switches again. */
  lock: number;
  /** Steps left in a run of quick switches. */
  cycle: number;
  /** Where a mouse pointed at a switch, ignored until it moves. */
  stale: Point | null;
  /** Steps left of asking a teammate steered by another seat for the ball. */
  ask?: number;
  taps: number;
  alts: number;
  swaps: number;
}

/** A ball, puck, disc, or flag, and who holds it. */
export interface SportBall extends Body {
  /** The runner holding it, or -1. */
  has: number;
  /** The runner who touched it last, or -1. */
  by: number;
  /** The side that touched it last. */
  side: SportSide;
  /** Empty when held or loose, `pass`, or a name the game gives a shot. */
  flight: string;
  /** Who a pass is meant for, or -1. */
  recv: number;
  /** Steps since it was caught or sent. */
  age: number;
  /** Whether the holder just caught a pass. */
  fed: boolean;
  /** Steps the holder can't be robbed. */
  safe: number;
}

/** The state `teamSport` works on. Extend it with the game's own fields. */
export interface SportState extends SportFlow {
  /** Side 0's runners, then side 1's. */
  p: Runner[];
  seats: SportSeat[];
  ball: SportBall;
  /** Steps each side has pressed the other side's carrier. */
  press: number[];
  /** Chance for computer players. See `drawLuck`. */
  luck: [number, number, number];
  /** Present when the squad players chose changes how seats work. See `fixedSquad`. */
  squad?: SportSquad;
}

/** How near the ball must come to be taken. 0 never takes it. */
export interface SportReach {
  loose?: number;
  /** The runner a pass is meant for. */
  recv?: number;
  /** An opponent cutting off a pass. */
  cut?: number;
  /** An opponent blocking a shot. */
  block?: number;
  /** Another teammate during a pass or shot. Defaults to 0. */
  mate?: number;
}

export interface TeamSportOptions extends SportFlowOptions {
  court: Court | CourtOptions;
  /** Runners on each side. */
  size: number;
  /** Radius of a runner. Defaults to 20. */
  radius?: number;
  /** Running speed in units a second. Defaults to 250. */
  speed?: number;
  /** Share of a change in speed taken up each sixtieth of a second. 0.1 is ice, 0.3 is grass. Defaults to 0.2. */
  grip?: number;
  /** Share of `speed` while carrying. 0 holds the carrier still. Defaults to 1. */
  carry?: number;
  /** Share of `speed` for runners nobody steers. Defaults to 0.9. */
  help?: number;
  /** The ball's radius, how far ahead of its carrier it sits, and its arena. */
  ball?: { r?: number; ahead?: number; arena?: Arena; drag?: number; flightDrag?: number };
  /**
   * Speed of a pass, how much it leads the receiver, how long a flight lasts,
   * and the distance beyond which passes are less favored. With `steer`, the
   * receiver follows the controls during the pass.
   */
  pass?: { speed?: number; lead?: number; lasts?: number; far?: number; steer?: boolean };
  /** Seconds after catching a pass in which `quick()` holds. Defaults to 0.67. */
  quick?: number;
  reach?: SportReach;
  /**
   * A burst of speed. `tired` is the seconds of slow recovery after it, and
   * within `home` of the ball it heads straight there. `false` turns it off.
   */
  dash?: false | { speed?: number; time?: number; rest?: number; tired?: number; home?: number };
  /** Winning the ball from a carrier. `false` turns it off. */
  steal?:
    | false
    | {
        /** How near a defender must be. */
        near?: number;
        /** How near a dashing defender must be. */
        hit?: number;
        /** Seconds of pressure a steered defender needs, and one nobody steers. */
        press?: number;
        help?: number;
        /** Seconds the robbed runner is stunned. */
        stun?: number;
      };
  /** Seconds a new holder is safe after a catch, a steal, and a restart. */
  safe?: { take?: number; steal?: number; start?: number };
  /**
   * Switching control. People switch only by hand. Computer seats switch to a
   * runner `margin` nearer the ball, unless `auto` is false. `claim: false`
   * leaves control where it is when a teammate gets the ball, for games with
   * several balls. `false` never switches.
   */
  switching?: false | { auto?: boolean; margin?: number; claim?: boolean };
  /** How players may share a side with computer teammates. See `TeamSport.squad`. */
  squad?: SportSquadOptions<any>;
  /**
   * Half the width of a plain net on each goal line. Shots go at it and score
   * when they cross. Leave it out to shoot and score in `hooks`.
   */
  net?: number;
  /** Longest seconds one runner may hold the ball before `hooks.expire`. */
  limit?: number;
  /** Where runners line up, as [distance from own end, across]. The first takes the ball. */
  lineup?: (side: SportSide, attacking: boolean) => readonly Point[];
  /** How teammates nobody steers spread out and defend. */
  shape?: {
    /** Distance of the outer lanes from the middle. */
    wide?: number;
    /** How far ahead of the carrier the foremost and hindmost helpers run. */
    ahead?: [number, number];
    /** Nearest and furthest from their own end that helpers attack. */
    range?: [number, number];
    /** Share of the way from a marked opponent toward goal that a defender stands. */
    sag?: number;
    /** Furthest from their own end that defenders follow. */
    most?: number;
  };
}

/** What a game adds to `tick()`. Every hook is optional. */
export interface SportHooks<S extends SportState> {
  /** The carrier pressed the main button. Without this or `net`, the press does nothing. */
  shoot?(s: S, seat: Seat, pad: Pad, random: Random): void;
  /** Each step a seat carries the ball, before it acts. */
  aim?(s: S, seat: Seat, pad: Pad, push: Point): void;
  /** The second button with the ball. Return true to skip the usual pass. */
  pass?(s: S, seat: Seat, pad: Pad, random: Random): boolean | void;
  /** The main button without the ball. Return true to skip the usual dash. */
  defend?(s: S, seat: Seat, pad: Pad, push: Point): boolean | void;
  /** The second button without the ball. Return true to skip switching. */
  alt?(s: S, seat: Seat, pad: Pad, push: Point): boolean | void;
  /** Moves a runner nobody steers. Return true to skip the usual play. */
  help?(s: S, i: number): boolean | void;
  /** After runners move and before the ball does. */
  moved?(s: S, random: Random): void;
  /** Moves a free ball in place of the usual flight, catches and `took` included. */
  fly?(s: S, random: Random): void;
  /** More things a flying ball can meet. Use indexes from `p.length` up. */
  meet?(s: S, look: Sweep, body: Body): void;
  /** The ball met one of those, with the speed it had. */
  met?(s: S, index: number, pace: number, random: Random): void;
  /** After a free ball moved without being taken. */
  flown?(s: S, random: Random): void;
  /** How near the ball must come for runner `i`, in place of `reach`. Check `cool` and `out` yourself. */
  reach?(s: S, i: number): number;
  /** After runner `i` caught or won the ball. */
  took?(s: S, i: number, random: Random): void;
  /** Runner `i` won the ball from `from`. Return true to skip handing it over. */
  stole?(s: S, i: number, from: number, hit: boolean, random: Random): boolean | void;
  /** The carrier held the ball past `limit`. */
  expire?(s: S, random: Random): void;
  /** Whether the end of time should wait. Defaults to while a shot is in flight. */
  busy?(s: S): boolean;
  /** Sets up after a pause. Defaults to giving the ball to the side that didn't score. */
  restart?(s: S, random: Random): void;
}

export interface SportSkill {
  /** Share of full speed when attacking and when chasing. */
  speed: number;
  chase: number;
  /** Steps before acting on a new possession. Give it in seconds in `skill`. */
  think: number;
  /** Distance from goal at which it shoots. */
  range: number;
  /** Chances of dashing, of a quick shot, and of choosing well. */
  check: number;
  quick: number;
  smart: number;
  /** How loosely it defends, in units. */
  guard: number;
}

/** What a computer seat can do in one step. */
export interface SportHand<K extends SportSkill = SportSkill> {
  seat: Seat;
  side: SportSide;
  me: Runner;
  skill: K;
  /** Whether this possession is played well. */
  smart: boolean;
  /** Heads for (x, y), pressing a button on the way. */
  go(x: number, y: number, speed?: number, act?: 'main' | 'alt'): PadInput;
  /** Points at (x, y) and presses, which aims a shot or picks a pass. */
  aim(x: number, y: number, act: 'main' | 'alt'): PadInput;
  stay(): PadInput;
  /** True once every `seconds`, for trying something now and then. */
  every(seconds: number): boolean;
}

export interface SportBotOptions<S extends SportState, K extends SportSkill = SportSkill> {
  skill?: Partial<Record<Strength, Partial<K>>>;
  /** Whether a shot from here is worth taking, beyond being in range. */
  canShoot?(s: S, h: SportHand<K>, quick: boolean): boolean;
  /** Takes the shot. */
  shoot?(s: S, h: SportHand<K>): PadInput;
  /** Adds to the worth of passing to runner `i`. */
  worth?(s: S, h: SportHand<K>, i: number, far: number): number;
  /** Where to carry the ball. */
  drive?(s: S, h: SportHand<K>): Point;
  /** Where to go while a shot is in flight. */
  follow?(s: S, h: SportHand<K>): Point;
  /** Replaces any decision by returning an input. */
  first?(s: S, h: SportHand<K>): PadInput | null | undefined;
}

export interface TeamSport<S extends SportState = SportState> {
  readonly court: Court;
  readonly clock: SportClock;
  readonly rate: number;
  readonly maxSteps: number;
  readonly size: number;
  readonly radius: number;
  readonly speed: number;
  /** Half the width of each plain net, or 0. */
  readonly net: number;
  /** Whole steps in `seconds`. */
  steps(seconds: number): number;
  /** For `defineGame({ squad })`. Pass `ctx.squad` on to `start`. */
  readonly squad: SquadDef;

  /** A fresh match. `sides` is a seat count, with sides alternating, or each seat's side. */
  start(
    o: {
      goal?: number;
      seconds?: number;
      sides?: number | readonly SportSide[];
      first?: SportSide;
      /** `ctx.squad` from `setup`. */
      squad?: SquadStart;
    },
    random: Random,
  ): SportState;
  /** Lines everyone up and gives `side` the ball. */
  restart(s: S, side: SportSide, random: Random): void;
  /** Advances the whole match one step. */
  tick(s: S, inputs: readonly unknown[], random: Random, hooks?: SportHooks<S>): void;
  /** Adds points for `side` and stops play. */
  score(s: S, side: SportSide, points?: number, call?: string): void;
  /** For `end`. Every seat of the winning side wins. */
  end(s: S): Result | null;
  /** Paths for `useRealtime({ glide })`. */
  glide(more?: readonly string[]): { paths: string[]; jump: number };

  // Sides
  sideOf(i: number): SportSide;
  /** Indexes of `side`'s runners. */
  members(side: SportSide): number[];
  /** The seat steering runner `i`, or -1. */
  seatOf(s: S, i: number): Seat;
  /** Whether `side` holds the ball or is passing it. */
  attacking(s: S, side: SportSide, ball?: SportBall): boolean;

  // Movement
  /** Reads every seat's controls. Call once a step. */
  read(s: S, inputs: readonly unknown[]): Pad[];
  /** Counts down every runner's and seat's timers. */
  count(s: S): void;
  /** The push the controls give the runner a seat steers. */
  push(s: S, seat: Seat, pad: Pad): Point;
  /** Moves a runner one step, pushed along (dx, dy). */
  move(p: Runner, dx: number, dy: number, speed?: number, grip?: number): void;
  /** Runs toward (x, y), easing in on arrival. */
  toward(p: Runner, x: number, y: number, speed?: number): void;
  /** Starts a dash along (dx, dy). False when it can't. */
  dash(p: Runner, dx: number, dy: number): boolean;
  /** Holds a runner still for `seconds`. 0 frees them. */
  stun(p: Runner, seconds: number): void;
  /** Carries on a dash. True while one is under way. */
  dashing(p: Runner): boolean;
  /** Pushes overlapping runners apart. */
  separate(s: S): void;
  /** Keeps runners on the field and rounds their numbers. */
  tidy(s: S): void;
  /** Moves a free aiming mark with the controls. */
  steerMark(mark: SportSpot, pad: Pad, speed?: number): void;

  // Control
  /** Gives `seat` control of runner `i`. */
  control(s: S, seat: Seat, i: number, pad?: Pad): void;
  /** The runner of `side` nearest `at` that passes `ok`, or -1. */
  nearest(s: S, side: SportSide, at: SportSpot, ok?: (i: number) => boolean): number;
  /** The runner a press of Switch would take, or -1. */
  next(s: S, seat: Seat, at?: SportSpot): number;
  /** Runners `seat` could switch to. */
  free(s: S, seat: Seat): number[];
  /** Whether every runner of `side` has a seat of its own, so nobody switches. */
  crowded(s: S, side: SportSide): boolean;
  /**
   * The second button without the ball when seats share a side. Asks for the
   * ball while another seat of the side carries it, or dashes when `crowded`.
   * False when neither applies, so the press is free to switch.
   */
  askOrDash(s: S, seat: Seat, push: Point): boolean;
  /** Switches when `manual` (by default a `swap` press), to the runner picked or the one nearest `at`. True when control changed. */
  switchFor(s: S, seat: Seat, pad: Pad, at?: SportSpot, manual?: boolean): boolean;
  /** Makes sure some seat of runner `i`'s side steers it. */
  claim(s: S, i: number, prefer?: Seat, pad?: Pad): void;
  /** Takes runner `i` out of play, moving control elsewhere. */
  bench(s: S, i: number): void;
  /** Brings runner `i` back into play at `at`. */
  unbench(s: S, i: number, at?: SportSpot): void;

  // Possession
  newBall(x: number, y: number): SportBall;
  /** Puts the ball in front of its carrier. */
  hold(s: S, ball?: SportBall): void;
  /** Gives runner `i` the ball. */
  take(s: S, i: number, random: Random, ball?: SportBall): void;
  /** Sends the ball from its carrier toward (x, y). */
  send(s: S, x: number, y: number, speed: number, flight: string, ball?: SportBall): void;
  /** Passes to runner `to`, leading them. */
  pass(s: S, to: number, pad?: Pad, ball?: SportBall): void;
  /** Lets the ball go loose. */
  drop(s: S, ball?: SportBall): void;
  /** Whether the carrier has just caught a pass. */
  quick(s: S, ball?: SportBall): boolean;
  /** Where to throw so that a moving target meets a throw of `speed`. */
  lead(from: SportSpot, to: Body, speed: number, share?: number): SportSpot;
  /** The best of `among` to aim at from runner `from`, or -1. */
  pick(
    s: S,
    from: number,
    among: readonly number[],
    o?: { push?: Point; point?: Point; was?: number; worth?: (i: number) => number },
  ): number;
  /** The teammate the carrier would pass to. */
  pickMate(s: S, push?: Point, point?: Point, was?: number, ball?: SportBall): number;
  /**
   * Flies a free ball one step. Returns the index of the runner it reached,
   * an index given to `meet`, or -1. The ball stops there; call `take`.
   */
  fly(
    s: S,
    o?: {
      ball?: SportBall;
      reach?: (i: number) => number;
      meet?: (look: Sweep, body: Body) => void;
      bump?: (body: Body, bump: Bump) => void;
    },
  ): number;
  /** Lets defenders win the ball. Returns [taker, loser, hit] or null. Call `take` next. */
  contest(s: S, ball?: SportBall): [number, number, boolean] | null;

  // Reading the field
  /** How near the nearest opponent of `side` stands to the line from a to b. */
  lane(s: S, side: SportSide, a: SportSpot, b: SportSpot): number;
  /** Distance from `at` to the nearest opponent of `side`. */
  space(s: S, side: SportSide, at: SportSpot): number;
  /** Where runner `p` can meet a moving ball. */
  meet(p: SportSpot, ball: Body): Point;
  /** The point on the ball's path nearest `p`. */
  onPath(p: SportSpot, ball: Body): Point;
  /** A spot near `at` with room and an open lane from `from`. */
  open(s: S, side: SportSide, from: SportSpot, at: SportSpot, reach?: number): Point;
  /** For each of `guards`, one of `marks` to cover, paired in order across the field. -1 when there are none. */
  assign(s: S, guards: readonly number[], marks: readonly number[]): number[];
  /** Moves a runner nobody steers. */
  help(s: S, i: number): void;

  // Computer players
  /** Makes `realtime.bot` for a game of carrying, passing, and shooting. */
  bot<K extends SportSkill = SportSkill>(
    o?: SportBotOptions<S, K>,
  ): (s: S, seat: Seat, strength: Strength) => PadInput;
}

const SPORT_SKILL: Record<Strength, SportSkill> = {
  easy: {
    speed: 0.8,
    chase: 0.7,
    think: 0.75,
    range: 0.38,
    check: 0.15,
    quick: 0.4,
    smart: 0.5,
    guard: 60,
  },
  medium: {
    speed: 0.88,
    chase: 0.8,
    think: 0.5,
    range: 0.34,
    check: 0.25,
    quick: 0.65,
    smart: 0.7,
    guard: 40,
  },
  hard: {
    speed: 0.96,
    chase: 0.92,
    think: 1 / 3,
    range: 0.31,
    check: 0.5,
    quick: 0.85,
    smart: 0.9,
    guard: 25,
  },
};
const NONE: Point = [0, 0];

/**
 * Two sides of runners on a field, each seat steering one. Create it once at
 * the top of a file, then call `start` in `setup`, `tick` in `realtime.tick`,
 * `bot()` for `realtime.bot`, and `end` in `end`. Games with another flow call
 * the single pieces from their own `tick`.
 */
export function teamSport<S extends SportState = SportState>(o: TeamSportOptions): TeamSport<S> {
  const f: Court = 'fence' in o.court ? o.court : court(o.court);
  const clock = sportClock(o);
  const { rate, steps } = clock;
  const dt = 1 / rate;
  const W = f.width;
  const H = f.height;
  const size = o.size;
  const all = size * 2;
  const R = o.radius ?? 20;
  // Distances tuned for a runner of radius 20 scale with the runner.
  const u = R / 20;
  const speed = o.speed ?? 250;
  // Grip is given per sixtieth of a second, so other rates feel the same.
  const perStep = (g: number) =>
    rate === 60 || g >= 1 ? g : 1 - 1 / (1 + (g / (1 - g)) * (60 / rate));
  const grip = perStep(o.grip ?? 0.2);
  const turnRate = perStep(0.15);
  const coast = perStep(0.06);
  const carryK = o.carry ?? 1;
  const helpK = o.help ?? 0.9;
  const br = o.ball?.r ?? 9 * u;
  const ahead = o.ball?.ahead ?? R + 12 * u;
  const drag = o.ball?.drag ?? 0.7;
  const flightDrag = o.ball?.flightDrag ?? 0.25;
  let ground = o.ball?.arena;
  const passSpeed = o.pass?.speed ?? 760;
  const passLead = o.pass?.lead ?? 0.8;
  const lasts = steps(o.pass?.lasts ?? 70 / 60);
  const farPass = o.pass?.far ?? 380 * u;
  const quickFor = steps(o.quick ?? 40 / 60);
  const reach = {
    loose: o.reach?.loose ?? 34 * u,
    recv: o.reach?.recv ?? 44 * u,
    cut: o.reach?.cut ?? 22 * u,
    block: o.reach?.block ?? 20 * u,
    mate: o.reach?.mate ?? 0,
  };
  const dashO = o.dash === false ? null : (o.dash ?? {});
  const dashSpeed = dashO?.speed ?? 560;
  const dashFor = steps(dashO?.time ?? 13 / 60);
  const restFor = steps(dashO?.rest ?? 1.5);
  const tiredFor = steps(dashO?.tired ?? 0.5);
  const homeIn = dashO?.home ?? 130 * u;
  const stealO = o.steal === false ? null : (o.steal ?? {});
  const stealNear = stealO?.near ?? 46 * u;
  const stealHit = stealO?.hit ?? 54 * u;
  const pressFor = steps(stealO?.press ?? 0.6);
  const helpPress = steps(stealO?.help ?? 70 / 60);
  const stunFor = steps(stealO?.stun ?? 50 / 60);
  const safeTake = steps(o.safe?.take ?? 0.5);
  const safeSteal = steps(o.safe?.steal ?? 1);
  const safeStart = steps(o.safe?.start ?? 1.5);
  const sw = o.switching === false ? null : (o.switching ?? {});
  const auto = !!sw && sw.auto !== false;
  const claims = !!sw && sw.claim !== false;
  const margin = sw?.margin ?? 110 * u;
  const lockFor = steps(40 / 60);
  const cycleFor = steps(100 / 60);
  const net = o.net ?? 0;
  const limit = o.limit ? steps(o.limit) : 0;
  const wide = o.shape?.wide ?? H * 0.285;
  const [fore, hind] = o.shape?.ahead ?? [150 * u, 40 * u];
  const [low, high] = o.shape?.range ?? [W * 0.26, W - f.line - 150 * u];
  const sag = o.shape?.sag ?? 0.3;
  const most = o.shape?.most ?? W * 0.56;
  const edge = 60 * u;

  const sideOf = (i: number) => (i < size ? 0 : 1);
  const roster = [0, 1].map((side) => Array.from({ length: size }, (_, i) => side * size + i));
  const live = (s: S, i: number) => !s.p[i].out;

  const seatOf = (s: S, i: number) => {
    for (let k = 0; k < s.seats.length; k++) if (s.seats[k].on === i) return k;
    return -1;
  };
  /** The seat that keeps runner `i` from others, or -1. */
  const keeper = (s: S, i: number) => {
    const k = seatOf(s, i);
    return k >= 0 && s.squad && yieldsSeat(s, k) ? -1 : k;
  };
  const switches = (s: S) => !!sw && !fixedSquad(s);
  const attacking = (s: S, side: SportSide, b = s.ball) =>
    b.side === side && (b.has >= 0 || b.flight === 'pass');

  const lineup =
    o.lineup ??
    ((_side: SportSide, att: boolean): Point[] => {
      const out: Point[] = [[f.cx - (att ? 40 : 190) * u, 0]];
      const n = size - 1;
      for (let i = 0; i < n; i++) {
        const across = n === 1 ? -wide * 0.8 : -wide + (2 * wide * i) / (n - 1);
        out.push([f.cx - (att ? 150 : 230) * u - (Math.abs(across) < 1 ? 60 * u : 0), across]);
      }
      return out;
    });

  // Reading the field
  const far = 400 * u;
  const lane = (s: S, side: SportSide, a: SportSpot, b: SportSpot) => {
    let near = far;
    for (let i = (1 - side) * size; i < (2 - side) * size; i++) {
      if (s.p[i].out) continue;
      const d = gapToLine(s.p[i], a, b);
      if (d < near) near = d;
    }
    return near;
  };
  const space = (s: S, side: SportSide, at: SportSpot) => {
    let near = far;
    for (let i = (1 - side) * size; i < (2 - side) * size; i++)
      if (!s.p[i].out) near = Math.min(near, dist(at, s.p[i]));
    return near;
  };
  const nearest = (s: S, side: SportSide, at: SportSpot, ok?: (i: number) => boolean) => {
    let best = -1;
    let near = Infinity;
    for (let i = side * size; i < side * size + size; i++) {
      if (s.p[i].out || (ok && !ok(i))) continue;
      const d = dist(s.p[i], at);
      if (d < near) {
        near = d;
        best = i;
      }
    }
    return best;
  };
  const keep = (b: SportSpot, side?: SportSide) => f.keep(b, R, side);
  const meet = (p: SportSpot, b: Body): Point => {
    const time = Math.min(0.6, dist(p, b) / (speed + 300));
    const spot = { x: b.x + b.vx * time, y: b.y + b.vy * time };
    f.fence(spot, br);
    return [spot.x, spot.y];
  };
  const onPath = (p: SportSpot, b: Body): Point => {
    const v2 = b.vx * b.vx + b.vy * b.vy;
    if (v2 < 100) return [b.x, b.y];
    const k = Math.max(0, ((p.x - b.x) * b.vx + (p.y - b.y) * b.vy) / v2);
    return [b.x + b.vx * k, b.y + b.vy * k];
  };

  // Movement
  const move = (p: Runner, dx: number, dy: number, v = speed, g = grip) => {
    p.vx += (dx * v - p.vx) * g;
    p.vy += (dy * v - p.vy) * g;
    p.x += p.vx * dt;
    p.y += p.vy * dt;
    const m = Math.sqrt(p.vx * p.vx + p.vy * p.vy);
    if (m > 40 * u) {
      const fx = p.fx + (p.vx / m - p.fx) * turnRate;
      const fy = p.fy + (p.vy / m - p.fy) * turnRate;
      const l = Math.sqrt(fx * fx + fy * fy);
      if (l > 0.2) {
        p.fx = fx / l;
        p.fy = fy / l;
      } else {
        p.fx = p.vx / m;
        p.fy = p.vy / m;
      }
    }
  };
  const toward = (p: Runner, x: number, y: number, v = speed) => {
    const spot = { x, y };
    keep(spot);
    const via = f.around(p, spot, R);
    const dx = via.x - p.x;
    const dy = via.y - p.y;
    const d = Math.sqrt(dx * dx + dy * dy);
    if (d < 2) return move(p, 0, 0, 0);
    const k = Math.min(1, d / (60 * u)) / d;
    move(p, dx * k, dy * k, v);
  };
  const push = (s: S, seat: Seat, pad: Pad): Point => {
    const t = s.seats[seat];
    const p = s.p[t.on];
    if (!pad.pointing) {
      t.stale = null;
      const d = Math.sqrt(pad.x * pad.x + pad.y * pad.y);
      return d > 1 ? [pad.x / d, pad.y / d] : [pad.x, pad.y];
    }
    if (t.stale) {
      if (dist(pad, { x: t.stale[0], y: t.stale[1] }) < 30 * u) return [0, 0];
      t.stale = null;
    }
    const dx = pad.x - p.x;
    const dy = pad.y - p.y;
    const d = Math.sqrt(dx * dx + dy * dy);
    if (d < 8 * u) return [0, 0];
    const k = Math.min(1, (d - 8 * u) / (40 * u)) / d;
    return [dx * k, dy * k];
  };
  const read = (s: S, given: readonly unknown[]) => {
    if (s.squad?.spare && claims) {
      const b = s.ball;
      claim(s, b.has >= 0 ? b.has : b.flight === 'pass' ? b.recv : -1);
    }
    const inputs = s.squad?.level ? squadInputs(s, given, mates ?? bot()) : given;
    return s.seats.map((t, i) => {
      const a = [t.taps];
      const b = [t.alts];
      const c = [t.swaps];
      const pad = readPad(inputs[i], a, 0, b, c);
      t.taps = a[0];
      t.alts = b[0];
      t.swaps = c[0];
      return pad;
    });
  };
  const count = (s: S) => {
    for (const p of s.p) {
      if (p.hit < 99) p.hit++;
      if (p.cool > 0) p.cool--;
      if (p.rest > 0) p.rest--;
      if (p.stun && --p.stun <= 0) delete p.stun;
    }
    for (const t of s.seats) {
      if (t.lock > 0) t.lock--;
      if (t.cycle > 0) t.cycle--;
      if (t.ask && --t.ask <= 0) delete t.ask;
    }
  };
  const dash = (p: Runner, dx: number, dy: number) => {
    if (!dashO || p.rest > 0 || p.out || p.stun) return false;
    const m = Math.sqrt(dx * dx + dy * dy);
    if (m === 0) {
      dx = p.fx;
      dy = p.fy;
    } else if (Math.abs(m - 1) > 1e-9) {
      dx /= m;
      dy /= m;
    }
    p.dash = dashFor;
    p.rest = restFor;
    p.vx = dx * dashSpeed;
    p.vy = dy * dashSpeed;
    return true;
  };
  const dashing = (p: Runner) => {
    if (p.dash <= 0) return false;
    p.dash--;
    p.x += p.vx * dt;
    p.y += p.vy * dt;
    return true;
  };
  const separate = (s: S) => {
    const min = R * 2;
    for (let i = 0; i < s.p.length; i++)
      for (let j = i + 1; j < s.p.length; j++) {
        const a = s.p[i];
        const b = s.p[j];
        if (a.out || b.out) continue;
        const dx = b.x - a.x;
        const dy = b.y - a.y;
        const d2 = dx * dx + dy * dy;
        if (d2 >= min * min) continue;
        const d = Math.sqrt(d2) || 1;
        const m = (min - d) / 2 / d;
        a.x -= dx * m;
        a.y -= dy * m;
        b.x += dx * m;
        b.y += dy * m;
      }
  };
  const tidy = (s: S) => {
    for (let i = 0; i < s.p.length; i++) {
      const p = s.p[i];
      if (!p.out) keep(p, sideOf(i));
      p.x = roundTo(p.x);
      p.y = roundTo(p.y);
      p.vx = roundTo(p.vx, 1);
      p.vy = roundTo(p.vy, 1);
      p.fx = roundTo(p.fx);
      p.fy = roundTo(p.fy);
    }
  };

  // Control
  const control = (s: S, seat: Seat, i: number, pad?: Pad) => {
    const t = s.seats[seat];
    if (t.on === i || i < 0) return;
    if (s.squad) {
      const k = seatOf(s, i);
      if (k >= 0 && yieldsSeat(s, k)) s.seats[k].on = t.on;
    }
    t.on = i;
    t.lock = lockFor;
    t.stale = pad?.pointing ? [pad.x, pad.y] : null;
  };
  const open1 = (s: S, i: number) => !s.p[i].out && keeper(s, i) < 0;
  const free = (s: S, seat: Seat) =>
    switches(s) ? roster[s.seats[seat].side].filter((i) => open1(s, i)) : [];
  const next = (s: S, seat: Seat, at: SportSpot = s.ball) => {
    if (!switches(s)) return -1;
    const t = s.seats[seat];
    if (t.cycle > 0) {
      for (let k = 1; k < size; k++) {
        const i = t.side * size + ((t.on + k) % size);
        if (open1(s, i)) return i;
      }
      return -1;
    }
    return nearest(s, t.side, at, (i) => keeper(s, i) < 0);
  };
  const picked = (s: S, seat: Seat, pad: Pad, toPass = false) => {
    const i = pad.pick ?? -1;
    const t = s.seats[seat];
    if (i < 0 || i >= s.p.length || sideOf(i) !== t.side) return -1;
    return (toPass ? i !== t.on && !s.p[i].out : open1(s, i)) ? i : -1;
  };
  const crowded = (s: S, side: SportSide) => {
    if (s.squad)
      return (
        fixedSquad(s) ||
        s.seats.filter((t, k) => t.side === side && !yieldsSeat(s, k)).length >= size
      );
    let n = 0;
    for (const t of s.seats) if (t.side === side) n++;
    return n > 1 && n >= size;
  };
  const askOrDash = (s: S, seat: Seat, [dx, dy]: Point) => {
    if (s.seats.length <= 2 && !fixedSquad(s)) return false;
    const t = s.seats[seat];
    const b = s.ball;
    // With another seat on the ball, the second button asks for it.
    if (b.has >= 0 && b.has !== t.on && sideOf(b.has) === t.side && keeper(s, b.has) >= 0) {
      t.ask = steps(1.2);
      return true;
    }
    if (!crowded(s, t.side)) return false;
    dash(s.p[t.on], dx, dy);
    return true;
  };
  const switchFor = (s: S, seat: Seat, pad: Pad, at: SportSpot = s.ball, manual = !!pad.swap) => {
    if (!switches(s) || !manual) return false;
    const t = s.seats[seat];
    const i = picked(s, seat, pad);
    const to = i >= 0 ? i : (pad.pick ?? -1) < 0 ? next(s, seat, at) : -1;
    if (to < 0) return false;
    control(s, seat, to, pad);
    t.cycle = cycleFor;
    return true;
  };
  /** The runner a computer seat would rather steer, or -1. */
  const better = (s: S, seat: Seat) => {
    const t = s.seats[seat];
    const p = s.p[t.on];
    const b = s.ball;
    if (!auto || t.lock > 0 || p.dash || attacking(s, t.side)) return -1;
    if (s.squad && (s.squad.fixed || yieldsSeat(s, seat))) return -1;
    const n = nearest(s, t.side, b, (i) => i === t.on || seatOf(s, i) < 0);
    if (n < 0 || n === t.on || dist(s.p[n], b) + margin >= dist(p, b)) return -1;
    // With several seats on a side, only the one nearest that runner takes it.
    const e = dist(p, s.p[n]);
    for (let k = 0; k < s.seats.length; k++) {
      const q = s.seats[k];
      if (k === seat || q.side !== t.side || (s.squad && yieldsSeat(s, k))) continue;
      const d = dist(s.p[q.on], s.p[n]);
      if (d < e || (d === e && k < seat)) return -1;
    }
    return n;
  };
  const claim = (s: S, i: number, prefer = -1, pad?: Pad) => {
    if (!switches(s) || i < 0 || keeper(s, i) >= 0) return;
    const side = sideOf(i);
    let best =
      prefer >= 0 && s.seats[prefer]?.side === side && !yieldsSeat(s, prefer) ? prefer : -1;
    if (best < 0) {
      let near = Infinity;
      for (let k = 0; k < s.seats.length; k++) {
        if (s.seats[k].side !== side || (s.squad && yieldsSeat(s, k))) continue;
        const d = dist(s.p[s.seats[k].on], s.p[i]);
        if (d < near) {
          near = d;
          best = k;
        }
      }
    }
    if (best >= 0) control(s, best, i, pad);
  };

  // Possession
  const newBall = (x: number, y: number): SportBall => ({
    x,
    y,
    vx: 0,
    vy: 0,
    has: -1,
    by: -1,
    side: 0,
    flight: '',
    recv: -1,
    age: 0,
    fed: false,
    safe: 0,
  });
  const hold = (s: S, b = s.ball) => {
    const p = s.p[b.has];
    b.x = roundTo(p.x + p.fx * ahead);
    b.y = roundTo(p.y + p.fy * ahead);
    b.vx = 0;
    b.vy = 0;
    f.fence(b, br + 1);
  };
  const take = (s: S, i: number, random: Random, b = s.ball) => {
    const side = sideOf(i);
    const from = b.flight === 'pass' && b.side === side && b.by >= 0 ? seatOf(s, b.by) : -1;
    b.fed = b.flight === 'pass' && b.side === side && b.by !== i;
    b.has = i;
    b.by = i;
    b.side = side;
    b.flight = '';
    b.recv = -1;
    b.age = 0;
    b.safe = safeTake;
    s.luck = drawLuck(random);
    s.press[0] = s.press[1] = 0;
    for (const t of s.seats) {
      if (t.ask) delete t.ask;
      if (t.side === side) t.cycle = 0;
      else {
        t.queued = false;
        t.lock = 0;
      }
    }
    const p = s.p[i];
    p.dash = 0;
    p.fx = f.way(side);
    p.fy = 0;
    if (claims) claim(s, i, from);
    hold(s, b);
  };
  const send = (s: S, x: number, y: number, v: number, flight: string, b = s.ball) => {
    const i = b.has;
    const p = s.p[i];
    const to = { x, y };
    const d = dist(p, to) || 1;
    p.fx = roundTo((x - p.x) / d);
    p.fy = roundTo((y - p.y) / d);
    hold(s, b);
    const e = dist(b, to) || 1;
    b.vx = roundTo(((x - b.x) / e) * v);
    b.vy = roundTo(((y - b.y) / e) * v);
    p.cool = steps(0.3);
    p.hit = 0;
    b.by = i;
    b.has = -1;
    b.flight = flight;
    b.age = 0;
    b.fed = false;
    b.recv = -1;
  };
  const lead = (from: SportSpot, to: Body, v: number, share = passLead): SportSpot => {
    const time = dist(from, to) / v;
    const spot = { x: to.x + to.vx * time * share, y: to.y + to.vy * time * share };
    keep(spot);
    return spot;
  };
  const pass = (s: S, to: number, pad?: Pad, b = s.ball) => {
    if (to < 0 || b.has < 0) return;
    const seat = seatOf(s, b.has);
    const spot = lead(b, s.p[to], passSpeed);
    send(s, spot.x, spot.y, passSpeed, 'pass', b);
    b.recv = to;
    if (seat >= 0) s.seats[seat].queued = false;
    if (claims) claim(s, to, seat, pad);
  };
  const drop = (s: S, b = s.ball) => {
    b.has = -1;
    b.flight = '';
    b.recv = -1;
    b.fed = false;
    for (const t of s.seats) t.queued = false;
  };
  const quick = (s: S, b = s.ball) => b.has >= 0 && b.fed && b.age <= quickFor;

  const pick: TeamSport<S>['pick'] = (s, from, among, c = {}) => {
    const p = s.p[from];
    const [dx, dy] = c.push ?? NONE;
    let best = -1;
    let top = -Infinity;
    for (const i of among) {
      if (i === from || s.p[i].out) continue;
      const q = s.p[i];
      const d = dist(p, q) || 1;
      let v = c.worth ? c.worth(i) : -d * 0.3;
      if (c.point) v -= dist({ x: c.point[0], y: c.point[1] }, q) * 1.5;
      else if (dx || dy)
        v += (((q.x - p.x) * dx + (q.y - p.y) * dy) / d) * (c.worth ? 180 : 400) * u;
      if (i === c.was) v += 30 * u;
      if (v > top) {
        top = v;
        best = i;
      }
    }
    return best;
  };
  const pickMate = (s: S, push: Point = NONE, point?: Point, was = -1, b = s.ball) => {
    if (b.has < 0) return -1;
    const side = sideOf(b.has);
    const p = s.p[b.has];
    return pick(s, b.has, roster[side], {
      push,
      point,
      was,
      worth(i) {
        const q = s.p[i];
        const d = dist(p, q) || 1;
        const clear = lane(s, side, p, q);
        return (
          Math.min(120 * u, clear) * 1.6 -
          (clear < 36 * u ? 250 * u : 0) +
          Math.min(160 * u, space(s, side, q)) * 0.6 +
          (q.x - p.x) * f.way(side) * 0.35 -
          Math.max(0, d - farPass) * 0.5 +
          (s.seats.length > 2 && s.seats[seatOf(s, i)]?.ask ? 400 * u : 0)
        );
      },
    });
  };

  const reachOf = (s: S, i: number, b: SportBall) => {
    const p = s.p[i];
    if (p.cool > 0 || p.out) return 0;
    if (i === b.recv) return reach.recv;
    if (!b.flight) return reach.loose;
    if (sideOf(i) === b.side) return reach.mate;
    return b.flight === 'pass' ? reach.cut : reach.block;
  };
  const fly: TeamSport<S>['fly'] = (s, c = {}) => {
    const b = c.ball ?? s.ball;
    ground ??= f.arena({ radius: br, cushion: 0.7 });
    let got = -1;
    ground.fly(b, dt, {
      drag: b.flight ? flightDrag : drag,
      meet(body, within) {
        const look = sweep(body, within);
        for (let i = 0; i < all; i++) {
          const r = c.reach ? c.reach(i) : reachOf(s, i, b);
          if (r) look.circle(s.p[i].x, s.p[i].y, r, i);
        }
        c.meet?.(look, body);
        return look.found();
      },
      bump(body, hit) {
        if (hit.kind !== 'block') {
          c.bump?.(body, hit);
          if (b.flight && b.flight !== 'pass') b.flight = '';
          else if (b.flight === 'pass' && b.age > steps(1 / 3)) {
            b.flight = '';
            b.recv = -1;
          }
          return;
        }
        body.vx = 0;
        body.vy = 0;
        got = hit.index;
        return true;
      },
    });
    return got;
  };
  const contest = (s: S, b = s.ball): [number, number, boolean] | null => {
    if (b.safe > 0) {
      b.safe--;
      return null;
    }
    if (!stealO || b.has < 0) return null;
    const from = b.has;
    const c = s.p[from];
    const foe = 1 - sideOf(from);
    let near = -1;
    let gap = Infinity;
    for (let i = foe * size; i < foe * size + size; i++) {
      const q = s.p[i];
      if (q.cool > 0 || q.out) continue;
      const d = Math.min(dist(q, c), dist(q, b) + 8 * u);
      if (q.dash > 0 && d < stealHit) {
        near = i;
        gap = -1;
        break;
      }
      if (d < gap) {
        gap = d;
        near = i;
      }
    }
    if (
      gap < 0 ||
      (gap < stealNear && ++s.press[foe] > (seatOf(s, near) >= 0 ? pressFor : helpPress))
    ) {
      c.cool = stunFor;
      c.rest = Math.max(c.rest, steps(40 / 60));
      if (gap < 0) {
        const q = s.p[near];
        c.vx = q.vx * 0.8;
        c.vy = q.vy * 0.8;
        c.cool = stunFor + steps(10 / 60);
      }
      return [near, from, gap < 0];
    }
    if (gap >= stealNear) s.press[foe] = approach(s.press[foe], 0, 1);
    return null;
  };

  // Team play
  const byY = (s: S) => (m: number, n: number) => s.p[m].y - s.p[n].y || m - n;
  const assign = (s: S, guards: readonly number[], marks: readonly number[]) => {
    const g = guards.slice().sort(byY(s));
    const m = marks.slice().sort(byY(s));
    if (!m.length) return guards.map(() => -1);
    return guards.map((i) => {
      const k = g.indexOf(i);
      return m[
        g.length === m.length
          ? k
          : Math.min(m.length - 1, Math.floor(((k + 0.5) * m.length) / g.length))
      ];
    });
  };
  const RING: Point[] = [
    [1, 0],
    [0.7, 0.7],
    [0, 1],
    [-0.7, 0.7],
    [-1, 0],
    [-0.7, -0.7],
    [0, -1],
    [0.7, -0.7],
  ];
  const open = (s: S, side: SportSide, from: SportSpot, at: SportSpot, r = 100 * u): Point => {
    let best: Point = [at.x, at.y];
    let top = -Infinity;
    for (let k = -1; k < 8; k++) {
      const spot =
        k < 0 ? { x: at.x, y: at.y } : { x: at.x + RING[k][0] * r, y: at.y + RING[k][1] * r };
      keep(spot, side);
      const v =
        Math.min(160 * u, space(s, side, spot)) +
        Math.min(120 * u, lane(s, side, from, spot)) -
        (k < 0 ? 0 : 20 * u);
      if (v > top) {
        top = v;
        best = [spot.x, spot.y];
      }
    }
    return best;
  };

  const help = (s: S, i: number) => {
    const side = sideOf(i);
    const p = s.p[i];
    const b = s.ball;
    const v = speed * helpK;
    const mates = roster[side].filter((j) => live(s, j));
    const helpers = mates.filter((j) => seatOf(s, j) < 0);
    const led = mates.filter((j) => seatOf(s, j) >= 0);
    const rank = helpers.indexOf(i);
    const order = helpers.slice().sort(byY(s));
    const slot = order.indexOf(i);

    if (attacking(s, side)) {
      const leadI = b.has >= 0 ? b.has : b.recv >= 0 ? b.recv : (led[0] ?? i);
      const lead = s.p[leadI];
      const n = helpers.length;
      const share = n > 1 ? rank / (n - 1) : 0;
      const deep = clampTo(f.depth(side, lead.x) + (fore + (hind - fore) * share), low, high);
      // Take the lanes the leaders aren't in.
      const lanes = Math.max(3, size);
      const laneY = (l: number) => f.mid - wide + (2 * wide * l) / (lanes - 1);
      const taken = new Set<number>();
      for (const j of [leadI, ...led]) {
        const off = s.p[j].y - f.mid;
        const gap = (2 * wide) / (lanes - 1);
        const l =
          lanes === 3
            ? off < -gap * 0.42
              ? 0
              : off > gap * 0.42
                ? 2
                : 1
            : Math.round(off / gap + (lanes - 1) / 2);
        taken.add(clampTo(l, 0, lanes - 1));
      }
      let openLanes: number[] = [];
      for (let l = 0; l < lanes; l++) if (!taken.has(l)) openLanes.push(l);
      if (!openLanes.length) openLanes = [0];
      let y = laneY(
        openLanes[
          Math.min(
            openLanes.length - 1,
            n >= openLanes.length ? slot : Math.floor(((slot + 0.5) * openLanes.length) / n),
          )
        ],
      );
      let x = f.at(side, deep);
      // Drift away from a defender in the lane.
      for (let j = (1 - side) * size; j < (2 - side) * size; j++) {
        const q = s.p[j];
        if (!q.out && dist(q, { x, y }) < 90 * u) {
          y += q.y < y ? 60 * u : -60 * u;
          x += f.way(side) * (f.depth(side, q.x) < deep ? 50 * u : -50 * u);
        }
      }
      // Give the carrier room.
      const room = 130 * u;
      if (Math.abs(y - lead.y) < room) {
        const up = n === 2 ? slot === 0 : y < lead.y || (y === lead.y && slot < n / 2);
        y = lead.y + (up ? -room : room);
      }
      return toward(p, x, clampTo(y, edge, H - edge), v);
    }

    const home = f.home(side);
    let leadFar = Infinity;
    for (const j of led) leadFar = Math.min(leadFar, dist(s.p[j], b));
    const first = nearest(s, side, b);
    if (b.has < 0 && first === i && leadFar > 160 * u) {
      const [mx, my] = meet(p, b);
      return toward(p, mx, my, v);
    }
    if (leadFar > 260 * u && first === i)
      return toward(p, b.x + (home.x - b.x) * 0.15, b.y + (home.y - b.y) * 0.15, v);

    // Guard an assigned opponent, staying between them and the goal.
    const chaser = b.has >= 0 ? b.has : nearest(s, 1 - side, b);
    let foes = roster[1 - side].filter((j) => j !== chaser && live(s, j));
    // Opponents another steered defender stands by are covered.
    if (foes.length > helpers.length) {
      const cover = led.filter((j) => j !== nearest(s, side, b, (k) => seatOf(s, k) >= 0));
      for (const j of cover) {
        if (foes.length <= helpers.length) break;
        const k = nearest(s, 1 - side, s.p[j], (m) => foes.includes(m));
        foes = foes.filter((m) => m !== k);
      }
    }
    const mark = assign(s, helpers, foes)[rank];
    if (mark < 0) return toward(p, b.x + (home.x - b.x) * 0.5, b.y + (home.y - b.y) * 0.5, v);
    const q = s.p[mark];
    let x = q.x + (home.x - q.x) * sag;
    const y = q.y + (home.y - q.y) * sag;
    if (f.depth(side, x) > most) x = f.at(side, most);
    toward(p, x, y, v);
  };

  // Flow
  const restart = (s: S, side: SportSide, random: Random) => {
    s.p = [];
    for (const k of [0, 1])
      for (const [d, across] of lineup(k, k === side)) {
        const at = f.spot(k, d, across);
        s.p.push({
          x: at.x,
          y: at.y,
          vx: 0,
          vy: 0,
          fx: f.way(k),
          fy: 0,
          cool: 0,
          dash: 0,
          rest: 0,
          hit: 99,
        });
      }
    const used = [0, 0];
    const played = s.scores[0] + s.scores[1];
    for (const t of s.seats) {
      const k = used[t.side]++;
      // Seats sharing a side take turns starting with the ball.
      const shared = s.seats.length > 2 ? s.seats.filter((q) => q.side === t.side).length : 1;
      const n = s.squad
        ? squadPlace(s, s.seats.indexOf(t), played)
        : shared > 1
          ? (k + shared - (played % shared)) % shared
          : k;
      if (t.ask) delete t.ask;
      t.on = t.side * size + (n % size);
      t.to = size > 1 ? t.side * size + ((n + 1) % size) : -1;
      t.queued = false;
      t.lock = 0;
      t.cycle = 0;
      t.stale = null;
    }
    s.press = [0, 0];
    s.ball.flight = '';
    take(s, side * size, random);
    s.ball.safe = safeStart;
    clock.ready(s);
    const seat = seatOf(s, side * size);
    if (seat >= 0) s.seats[seat].to = pickMate(s, NONE, undefined, s.seats[seat].to);
  };
  const score = (s: S, side: SportSide, points = 1, call = 'goal') => {
    clock.score(s, side, points, call);
    s.ball.has = -1;
    s.ball.recv = -1;
    s.ball.flight = '';
  };

  const shootAtNet = (s: S, seat: Seat, random: Random) => {
    const t = s.seats[seat];
    const fast = quick(s) || (t.queued && s.ball.fed);
    t.queued = false;
    const y = f.mid + (random.next() * 2 - 1) * net * (fast ? 0.8 : 1.1);
    send(s, f.goal(t.side).x, y, passSpeed * (fast ? 1.6 : 1.3), fast ? 'quick' : 'shot');
  };

  const act = (s: S, seat: Seat, pad: Pad, random: Random, h: SportHooks<S>) => {
    const t = s.seats[seat];
    const p = s.p[t.on];
    const b = s.ball;
    if (p.out) {
      const n = nearest(s, t.side, b, (i) => keeper(s, i) < 0);
      if (n >= 0 && switches(s)) control(s, seat, n);
      return;
    }
    const dir = push(s, seat, pad);
    const [dx, dy] = dir;
    if (p.stun) {
      if (b.has !== t.on) switchFor(s, seat, pad, b, !!pad.swap || !!pad.alt);
      return;
    }

    if (b.has === t.on) {
      const point: Point | undefined =
        pad.pointing && dist(pad, p) > 60 * u ? [pad.x, pad.y] : undefined;
      t.to = pickMate(s, dir, point, t.to);
      h.aim?.(s, seat, pad, dir);
      if ((h.shoot || net) && (pad.pressed || (t.queued && b.age >= 2)))
        return h.shoot ? h.shoot(s, seat, pad, random) : shootAtNet(s, seat, random);
      if (pad.alt) {
        if (h.pass?.(s, seat, pad, random) === true) return;
        if (t.to >= 0) return pass(s, t.to, pad);
      }
      const i = pad.swap ? picked(s, seat, pad, true) : -1;
      if (i >= 0) {
        t.to = i;
        return pass(s, i, pad);
      }
      move(p, dx, dy, speed * carryK);
      return;
    }
    if (b.flight === 'pass' && b.recv === t.on) {
      if (pad.pressed && (h.shoot || net)) t.queued = true;
      if (o.pass?.steer && (dx || dy)) return move(p, dx, dy, speed);
      const [x, y] = onPath(p, b);
      return toward(p, x, y, speed);
    }
    if (
      claims &&
      b.flight === 'pass' &&
      b.side === t.side &&
      b.recv >= 0 &&
      keeper(s, b.recv) < 0
    ) {
      claim(s, b.recv);
      if (t.on === b.recv) return;
    }
    const own = !!pad.alt && (h.alt?.(s, seat, pad, dir) === true || askOrDash(s, seat, dir));
    if (switchFor(s, seat, pad, b, !!pad.swap || (!!pad.alt && !own))) return;

    if (pad.pressed && h.defend?.(s, seat, pad, dir) !== true && dashO && p.rest === 0) {
      const c = b.has >= 0 ? s.p[b.has] : b;
      const d = dist(p, c) || 1;
      const m = Math.sqrt(dx * dx + dy * dy);
      // A dash near the ball homes in on it.
      if (m < 0.3 || d < homeIn) dash(p, (c.x - p.x) / d, (c.y - p.y) / d);
      else dash(p, dx / m, dy / m);
    }
    if (dashing(p)) return;
    const tired = dashO && p.rest > restFor - tiredFor ? 0.55 : 1;
    if (b.has < 0 && !b.flight && !dx && !dy && dist(p, b) < 220 * u) {
      const [x, y] = meet(p, b);
      return toward(p, x, y, speed * 0.8 * tired);
    }
    move(p, dx, dy, speed * tired);
  };

  const tick: TeamSport<S>['tick'] = (s, inputs, random, h = {}) => {
    if (s.over) return;
    const pads = read(s, inputs);
    const b = s.ball;
    const phase = clock.tick(s, h.busy ? h.busy(s) : !!b.flight && b.flight !== 'pass');
    if (phase === 'over') return;
    count(s);
    if (phase === 'pause' || phase === 'restart') {
      for (const p of s.p) if (!p.out) move(p, 0, 0, 0, coast);
      tidy(s);
      if (phase === 'restart') {
        if (h.restart) {
          h.restart(s, random);
          if (s.phase === 'pause') clock.ready(s);
        } else restart(s, s.last >= 0 ? 1 - s.last : 0, random);
      }
      return;
    }
    if (phase === 'ready') return;
    b.age++;
    for (let k = 0; k < s.seats.length; k++) act(s, k, pads[k], random, h);
    for (let i = 0; i < all; i++)
      if (!s.p[i].out && !s.p[i].stun && seatOf(s, i) < 0 && h.help?.(s, i) !== true) help(s, i);
    separate(s);
    tidy(s);
    h.moved?.(s, random);
    if (s.phase !== 'play') return;
    if (b.has >= 0) {
      hold(s);
      if (limit && b.age > limit && h.expire) return h.expire(s, random);
      const won = contest(s);
      if (won && h.stole?.(s, won[0], won[1], won[2], random) !== true) {
        take(s, won[0], random);
        b.safe = safeSteal;
        h.took?.(s, won[0], random);
      }
      return;
    }
    if (h.fly) return h.fly(s, random);
    const pace = Math.sqrt(b.vx * b.vx + b.vy * b.vy);
    const got = fly(s, {
      reach: h.reach && ((i) => h.reach!(s, i)),
      meet: net
        ? (look, body) => {
            for (const g of [0, 1]) {
              // A goal on the edge counts just inside it.
              const x = f.at(g, Math.max(f.line, br + 1));
              look.cross(x, -f.way(g), f.mid - net, f.mid + net, all + 1000 + g);
            }
            h.meet?.(s, look, body);
          }
        : h.meet && ((look, body) => h.meet!(s, look, body)),
    });
    if (net && got >= all + 1000) return score(s, 1 - (got - all - 1000));
    if (got >= all) return h.met?.(s, got, pace, random);
    if (got >= 0) {
      take(s, got, random);
      return h.took?.(s, got, random);
    }
    if (b.flight && b.age > lasts) drop(s);
    h.flown?.(s, random);
  };

  const bot = <K extends SportSkill = SportSkill>(c: SportBotOptions<S, K> = {}) => {
    const table = {} as Record<Strength, K>;
    for (const k of ['easy', 'medium', 'hard'] as Strength[]) {
      const base = SPORT_SKILL[k];
      const mine = (c.skill?.[k] ?? {}) as Partial<K>;
      table[k] = {
        ...base,
        range: base.range * W,
        ...mine,
        think: steps(mine.think ?? base.think),
      } as K;
    }
    const think = (s: S, seat: Seat, strength: Strength): PadInput => {
      const k = table[strength];
      const t = s.seats[seat];
      const side = t.side;
      const p = s.p[t.on];
      const b = s.ball;
      const [miss, choice, urge] = s.luck;
      const taps = (a?: string) => ({
        taps: a === 'main' ? t.taps + 1 : t.taps,
        altTaps: a === 'alt' ? t.alts + 1 : t.alts,
      });
      const go: SportHand<K>['go'] = (x, y, v = k.speed, a) => {
        const via = f.around(p, { x, y }, R);
        const dx = via.x - p.x;
        const dy = via.y - p.y;
        const d = Math.sqrt(dx * dx + dy * dy);
        const m = d < 4 ? 0 : (v * Math.min(1, d / 30)) / d;
        return toPad({ x: dx * m, y: dy * m, ...taps(a) });
      };
      const h: SportHand<K> = {
        seat,
        side,
        me: p,
        skill: k,
        smart: choice < k.smart,
        go,
        aim: (x, y, a) => toPad({ x, y, pointing: true, ...taps(a) }),
        stay: () => go(p.x, p.y),
        every: (sec) => b.age % Math.max(1, steps(sec)) === 0,
      };
      if (s.phase !== 'play' || p.out) return h.stay();
      const pick = better(s, seat);
      if (pick >= 0) return toPad({ ...taps(), swapTaps: t.swaps + 1, pick });
      const own = c.first?.(s, h);
      if (own) return own;
      const g = f.goal(side);
      const home = f.home(side);
      const way = f.way(side);

      if (b.has === t.on) {
        const d = dist(p, g);
        const room = space(s, side, p);
        const fire = () => (c.shoot ? c.shoot(s, h) : go(p.x, p.y, 0, 'main'));
        const can = (q: boolean) =>
          d < k.range + (q ? 40 * u : 0) && (!c.canShoot || c.canShoot(s, h, q));
        if (quick(s) && b.age >= steps(4 / 60) && can(true) && urge < k.quick) return fire();
        let mate = -1;
        let top = 0;
        for (const i of roster[side]) {
          if (i === b.has || s.p[i].out) continue;
          const q = s.p[i];
          if (lane(s, side, p, q) < (h.smart ? 45 : 25) * u) continue;
          const v =
            (q.x - p.x) * way * 0.6 +
            Math.min(200 * u, space(s, side, q)) -
            Math.min(200 * u, room) +
            (c.worth ? c.worth(s, h, i, d) : 0);
          if (v > top) {
            top = v;
            mate = i;
          }
        }
        const ready = b.age >= k.think;
        if (s.seats.length > 2 && b.age >= k.think / 2)
          for (const q of s.seats)
            if (q.ask && q.side === side && lane(s, side, p, s.p[q.on]) > 25 * u)
              return h.aim(s.p[q.on].x, s.p[q.on].y, 'alt');
        if (ready && can(false) && (lane(s, side, p, g) > 30 * u || !h.smart || b.age > steps(2.5)))
          return fire();
        if (ready && mate >= 0 && h.every(1 / 6)) {
          const want = (room < 100 * u ? 20 : b.age > steps(1.5) ? 40 : 140) * u;
          if (top > want) return h.aim(s.p[mate].x, s.p[mate].y, 'alt');
        }
        if (carryK === 0 && mate >= 0 && b.age > steps(2))
          return h.aim(s.p[mate].x, s.p[mate].y, 'alt');
        if (b.age > steps(4) && d < W * 0.6) return fire();
        // Carry toward goal, bending around the nearest defender.
        let [x, y] = c.drive
          ? c.drive(s, h)
          : [f.at(1 - side, f.line + 170 * u), f.mid + miss * 90 * u];
        let near = 160 * u;
        for (const i of roster[1 - side]) {
          const q = s.p[i];
          if (q.out) continue;
          const e = dist(p, q);
          if (e < near && (q.x - p.x) * way > -20 * u) {
            near = e;
            const away = p.y < q.y ? -1 : 1;
            const flip = p.y < 110 * u ? 1 : p.y > H - 110 * u ? -1 : away;
            y = p.y + flip * 140 * u;
            x = p.x + way * 120 * u;
          }
        }
        return go(x, clampTo(y, edge, H - edge));
      }

      // With several seats on a side, the one nearest the ball chases and the rest cover.
      const chaser = nearest(s, side, b, (i) => seatOf(s, i) >= 0);
      if (attacking(s, side) || chaser !== t.on) {
        const spot = coverSpot(s, t.on, chaser);
        if (spot) return go(spot[0], spot[1]);
      }

      if (b.has >= 0 && sideOf(b.has) !== side) {
        const q = s.p[b.has];
        const d = dist(p, q);
        if (b.age < k.think / 2) return h.stay();
        if (d < 100 * u && p.rest === 0 && b.safe === 0 && h.every(0.5) && urge < k.check)
          return go(q.x, q.y, k.speed, 'main');
        const e = dist(q, home) || 1;
        const back = d > 140 * u ? k.guard + 30 * u : 0;
        return go(
          q.x + q.vx * 0.25 + ((home.x - q.x) / e) * back,
          q.y + q.vy * 0.25 + ((home.y - q.y) / e) * back + miss * k.guard * 0.5,
          k.chase,
        );
      }
      if (b.flight === 'pass' && b.side !== side && b.recv >= 0) {
        const q = s.p[b.recv];
        return go(q.x + (home.x - q.x) * 0.1, q.y);
      }
      if (b.flight && b.flight !== 'pass') {
        const [x, y] = c.follow
          ? c.follow(s, h)
          : [f.at(1 - side, f.line + 200 * u), f.mid + miss * 80 * u];
        return go(x, y);
      }
      const [x, y] = meet(p, b);
      return go(x, y);
    };
    mates ??= think;
    return think;
  };
  let mates = o.squad?.bot;

  /** Where a second steered runner of a side should stand. */
  const coverSpot = (s: S, i: number, chaser: number): Point | null => {
    const side = sideOf(i);
    const b = s.ball;
    const led = roster[side].filter((j) => live(s, j) && seatOf(s, j) >= 0);
    if (led.length < 2) return null;
    if (attacking(s, side)) {
      const leadI = b.has >= 0 ? b.has : b.recv;
      if (leadI < 0 || leadI === i) return null;
      const rest = led.filter((j) => j !== leadI).sort(byY(s));
      const k = rest.indexOf(i);
      const lead = s.p[leadI];
      const y =
        rest.length === 1
          ? lead.y < f.mid
            ? f.mid + wide * 0.8
            : f.mid - wide * 0.8
          : f.mid + (k % 2 ? wide : -wide);
      const x = f.at(side, clampTo(f.depth(side, lead.x) + (k % 2 ? hind : fore), low, high));
      return open(s, side, lead, { x, y }, 70 * u);
    }
    const rest = led.filter((j) => j !== chaser);
    const skip = b.has >= 0 ? b.has : nearest(s, 1 - side, b);
    const foes = roster[1 - side].filter((j) => j !== skip && live(s, j));
    const mark = assign(s, rest, foes)[rest.indexOf(i)];
    if (mark < 0) return null;
    const q = s.p[mark];
    const home = f.home(side);
    return [q.x + (home.x - q.x) * sag, q.y + (home.y - q.y) * sag];
  };

  return {
    court: f,
    clock,
    rate,
    maxSteps: clock.maxSteps,
    size,
    radius: R,
    speed,
    net,
    steps,
    squad: squadOfSport(size, !!sw, o.squad),
    start({ goal, seconds, sides: given = 2, first = 0, squad }, random) {
      const own = typeof given === 'number' ? alternateSides(given) : given;
      const dealt = squad && seatSquad(own, size, squad, o.squad?.fill ?? !!sw);
      const list = dealt ? [...own, ...dealt.more] : own;
      const s = {
        ...clock.start({ goal, seconds }),
        p: [],
        seats: list.map((side) => ({
          side,
          on: side * size,
          to: -1,
          queued: false,
          lock: 0,
          cycle: 0,
          stale: null,
          taps: 0,
          alts: 0,
          swaps: 0,
        })),
        ball: newBall(f.cx, f.mid),
        press: [0, 0],
        luck: [0, 0, 0],
      } as unknown as S;
      if (dealt?.squad) s.squad = dealt.squad;
      restart(s, first, random);
      return s;
    },
    restart,
    tick,
    score,
    end: (s) =>
      clock.end(
        s,
        squadSeats(s).map((t) => t.side),
      ),
    glide: (more = []) => ({
      paths: ['ball.x', 'ball.y', 'p.*.x', 'p.*.y', ...more],
      jump: 120 * u,
    }),
    sideOf,
    members: (side) => roster[side].slice(),
    seatOf,
    attacking,
    read,
    count,
    push,
    move: (p, dx, dy, v, g) => move(p, dx, dy, v, g === undefined ? grip : perStep(g)),
    toward,
    dash,
    stun(p, seconds) {
      const n = steps(seconds);
      if (n <= 0) {
        delete p.stun;
        return;
      }
      p.stun = n;
      p.dash = 0;
      p.vx = p.vy = 0;
    },
    dashing,
    separate,
    tidy,
    steerMark(mark, pad, v = speed * 1.6) {
      if (pad.pointing) {
        mark.x = pad.x;
        mark.y = pad.y;
      } else [mark.x, mark.y] = steerBy(pad, mark.x, mark.y, v * dt);
      f.fence(mark, R);
      mark.x = roundTo(mark.x, 1);
      mark.y = roundTo(mark.y, 1);
    },
    control,
    nearest,
    next,
    free,
    switchFor,
    crowded,
    askOrDash,
    claim,
    bench(s, i) {
      s.p[i].out = true;
      s.p[i].vx = s.p[i].vy = 0;
      if (s.ball.has === i) drop(s);
      const k = seatOf(s, i);
      if (k >= 0)
        control(
          s,
          k,
          nearest(
            s,
            sideOf(i),
            s.p[i],
            (j) => (s.squad && !yieldsSeat(s, k) ? keeper(s, j) : seatOf(s, j)) < 0,
          ),
        );
    },
    unbench(s, i, at) {
      const p = s.p[i];
      delete p.out;
      delete p.stun;
      if (at) {
        p.x = at.x;
        p.y = at.y;
      }
      keep(p, sideOf(i));
    },
    newBall,
    hold,
    take,
    send,
    pass,
    drop,
    quick,
    lead,
    pick,
    pickMate,
    fly,
    contest,
    lane,
    space,
    meet,
    onPath,
    open,
    assign,
    help,
    bot,
  };
}
