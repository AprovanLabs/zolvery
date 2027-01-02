// A fuller `teamSport`: timing meter, dribbling and tackling, balls in the air,
// a possession clock, keepers, several balls, and timed freezes. Built on the
// single pieces of `teamSport`. No Date, no DOM.
import type { Random, Seat, Strength } from '../api';
import { goalkeepers, type Keeper, type KeeperOptions, type Keepers, netArena } from './keepers';
import { clampTo, type Pad, type PadInput, roundTo } from './pad';
import type { Body, Point } from './physics';
import {
  type AirBody,
  type Arcs,
  arcs,
  type Court,
  court,
  drawLuck,
  gapBetween as gap,
  gapToLine,
  type LobOptions,
  type SportPhase,
  type SportSide,
  type SportSpot,
} from './sport';
import {
  type HoldClock,
  type HoldClockState,
  holdClock,
  holdPad,
  type ShotMeter,
  type ShotMeterOptions,
  type ShotMeterState,
  type ShotRelease,
  scoreOn,
  shotMeter,
} from './sportparts';
import { squadLeaders, yieldsSeat } from './squad';
import {
  type Runner,
  type SportBall,
  type SportBotOptions,
  type SportHand,
  type SportHooks,
  type SportSkill,
  type SportState,
  type TeamSport,
  type TeamSportOptions,
  teamSport,
} from './team';

/** A ball with height. While `span` > 0 it is on a lofted flight to (lx, ly). */
export interface PlayBall extends SportBall, AirBody {
  /** Steps until a lofted flight arrives. */
  due: number;
  /** Steps the whole lofted flight takes, or 0. */
  span: number;
  /** Where the lofted flight arrives. */
  lx: number;
  ly: number;
}

/** What `sportPlay` keeps beside `teamSport`'s state. Each part is there only when turned on. */
export interface PlayKit {
  /** Steps on the match clock at the start, or of overtime. */
  full: number;
  /** Turns each side has taken. */
  turns: number[];
  /** Steps the side with the ball has had it. */
  used: number;
  /** One meter per seat. */
  meters?: ShotMeterState[];
  hold?: HoldClockState;
  /** Steps each runner has left in a jump. */
  air?: number[];
  /** Full length in steps of each runner's freeze, or 0. */
  ice?: number[];
  /** Balls after `s.ball`. */
  more?: PlayBall[];
  k?: Keeper[];
  /** The y on the goal line the carrier aims at. */
  aim?: number;
  /** The way each carrier has been driving, as x and y per runner. */
  drive?: number[];
  /** The hand each carrier dribbles with. */
  hand?: number[];
}

export interface PlayState extends SportState {
  ball: PlayBall;
  kit: PlayKit;
}

export interface PlayLoft extends Partial<LobOptions> {
  /** Name of the flight. Defaults to `shot`. */
  flight?: string;
  /** Height it leaves from. Defaults to the ball's height. */
  from?: number;
  /** Ground speed, used when `time` is left out. Defaults to 600. */
  speed?: number;
  /** Who it is meant for. */
  recv?: number;
  /** The runner sending a ball nobody holds, as for a volley. */
  by?: number;
  ball?: PlayBall;
}

export interface SportPlayOptions<S extends PlayState = PlayState>
  extends Omit<TeamSportOptions, 'limit'> {
  /** A timing meter for the main button with the ball. `close` is the distance from goal inside which one press shoots. */
  meter?:
    | false
    | (ShotMeterOptions & {
        close?: number;
        /** Share of speed kept while it runs. Defaults to 0. */
        move?: number;
      });
  /** Carrying with sharp cuts and defenders who hold their ground. */
  dribble?:
    | boolean
    | {
        /** How near a defender must be for a cut. Defaults to 100. */
        near?: number;
        /** Chance a cut stuns a defender leaning the wrong way. Defaults to 0.3. */
        trip?: number;
        /** Whether set defenders slow a carrier running into them. Defaults to true. */
        wall?: boolean;
        /** Holds the ball this far to the side away from the nearest defender. */
        aside?: number;
      };
  /** A tackle on the main button that can miss. Turns the usual steal off. */
  tackle?:
    | boolean
    | {
        reach?: number;
        /** Chance up close and at full reach. Defaults to [0.48, 0.18]. */
        odds?: [number, number];
        /** Seconds before trying again. Defaults to 1.33. */
        rest?: number;
        /** Seconds a miss leaves the tackler off balance. Defaults to 0.45. */
        miss?: number;
        /** Seconds the robbed carrier is stunned. Defaults to 0.2. */
        stun?: number;
        /** How often a second teammates nobody steers try. 0 never. Defaults to 0. */
        help?: number;
      };
  /** Distance at which pressure on a shooter starts and is full. */
  pressure?: { far?: number; full?: number };
  /** Balls in the air and jumps. */
  air?:
    | boolean
    | {
        gravity?: number;
        bounce?: number;
        keep?: number;
        /** Highest a standing and a jumping runner reach. Defaults to [58, 95]. */
        high?: [number, number];
        /** How far a standing and a jumping runner reach. Defaults to [36, 52]. */
        reach?: [number, number];
        /** Seconds of a jump. 0 turns jumps off. Defaults to 0.5. */
        jump?: number;
        /** How near a jumping opponent blocks a shot. 0 never. Defaults to 36. */
        block?: number;
        /** Highest a standing opponent blocks a lofted shot. Defaults to 0. */
        blockLow?: number;
        /** Lofts passes by default, arriving at this height. */
        pass?: number | false;
        /** Seconds a rebound hangs. Defaults to 0.8. */
        hang?: number;
        /** Whether walls keep lofted balls in. Defaults to true. */
        walls?: boolean;
        /** Height the ball is carried at. */
        carry?: number;
      };
  /** Seconds of possession per side, kept through passes. */
  hold?: number | { seconds: number; again?: number };
  /** Keepers and nets. Give the court a `line` inside the field. */
  keepers?:
    | boolean
    | (KeeperOptions & {
        /** Speed of a poor shot. Defaults to 980. */
        shot?: number;
        /** Speed of a perfect shot. Defaults to 1250. */
        fast?: number;
      });
  /** Fixed spots teammates spread to in attack, as [distance from the attacked end, across]. */
  spots?: {
    at: readonly Point[];
    /** Share of the field's length the carrier must pass first. Defaults to 0.4. */
    from?: number;
    /** Whether one teammate now and then runs at goal. Defaults to true. */
    cuts?: boolean;
  };
  /** Where each ball starts, for games with several. Control then stays put when a teammate gets one. */
  balls?: readonly SportSpot[];
  /** Seconds a freeze lasts by default. Turns freezes on. */
  freeze?: number;
  /** Whether the carrier may shoot now. */
  canFire?(s: S, seat: Seat): boolean;
  /** Whether this press shoots at once, skipping the meter. */
  instant?(s: S, seat: Seat, queued: boolean): boolean;
  /** Half the perfect zone in steps. */
  zone?(s: S, seat: Seat, steady: number): number;
  /** Which side is attacking, or -1, in place of who has the ball. */
  attacking?: (s: S) => SportSide;
  /** Whether runner `to` may receive a pass from `from`. */
  mates?: (s: S, from: number, to: number) => boolean;
  /** Seats of `side` that take turns starting with the ball. Defaults to `squadLeaders`. */
  leaders?: (s: S, side: SportSide) => readonly Seat[];
  /** Whether an idle runner drifts to a nearby loose ball. Defaults to true. */
  drift?: boolean;
  /** Whether teammates chase a ball in the air to its landing mark. Defaults to true. */
  chase?: boolean;
}

/** What a game adds to `sportPlay().tick`. Hooks that return true replace the usual play. */
export interface PlayHooks<S extends PlayState = PlayState>
  extends Omit<SportHooks<S>, 'reach' | 'took' | 'help' | 'stole'> {
  /** Runs first for each seat. Return true to handle the whole step yourself. */
  act?(s: S, seat: Seat, pad: Pad, push: Point, random: Random): boolean | void;
  /** The carrier shoots. `release` is null without a meter or for an instant shot. */
  fire?(
    s: S,
    seat: Seat,
    release: ShotRelease | null,
    pad: Pad,
    random: Random,
    queued: boolean,
  ): void;
  /** Moves the carrier. */
  carry?(s: S, seat: Seat, pad: Pad, push: Point, random: Random): boolean | void;
  /** Moves a steered runner without the ball. */
  walk?(s: S, seat: Seat, pad: Pad, push: Point, random: Random): boolean | void;
  /** Where Switch looks for a teammate. */
  near?(s: S, seat: Seat): SportSpot | undefined;
  /** The teammate a pass would go to. */
  target?(s: S, seat: Seat, push: Point, point: Point | undefined, ball: PlayBall): number;
  help?(s: S, i: number, random: Random): boolean | void;
  reach?(s: S, i: number, ball: PlayBall): number;
  /** Runner `i` reached a free ball. Return true to skip taking it. */
  touch?(s: S, i: number, ball: PlayBall, random: Random): boolean | void;
  took?(s: S, i: number, random: Random, ball: PlayBall): void;
  stole?(s: S, i: number, from: number, hit: boolean, random: Random): boolean | void;
  /** After a tackle. */
  tackled?(s: S, i: number, from: number, won: boolean, random: Random): void;
  /** After a sharp cut past defender `j`. */
  cut?(s: S, i: number, j: number, tripped: boolean): void;
  /** A lofted flight arrived. Return true when handled. */
  arrive?(s: S, ball: PlayBall, random: Random): boolean | void;
  /** A ball in the air hit the ground. Return true when handled. */
  land?(s: S, ball: PlayBall, random: Random): boolean | void;
  /** A jumping opponent blocked a shot. Return true to skip the usual swat. */
  blocked?(s: S, i: number, ball: PlayBall, random: Random): boolean | void;
  /** The ball crossed into `side`'s goal. Return true to skip scoring. */
  goal?(s: S, side: SportSide, random: Random): boolean | void;
  /** After a keeper's save. Return true to skip the usual rebound. */
  saved?(s: S, side: SportSide, kind: 'clear' | 'rebound', random: Random): boolean | void;
  /** Whether the possession clock runs now. */
  holding?(s: S): boolean;
  thaw?(s: S, i: number, random: Random): void;
  /** Each step outside play. */
  idle?(s: S, phase: SportPhase, random: Random): void;
  /** After everything else in a step of play. */
  after?(s: S, random: Random): void;
}

export interface PlaySkill extends SportSkill {
  /** Most seconds a release strays. */
  err: number;
  /** How steady to get before shooting with room. */
  plant: number;
  /** Chance of jumping to block. */
  block: number;
}

export interface PlayHand<K extends SportSkill = PlaySkill> extends SportHand<K> {
  skill: PlaySkill & K;
  /** Holds the main button, pressing it first with `press`. Keeps moving with `base`. */
  hold(held: boolean, press?: boolean, base?: PadInput): PadInput;
  /** Starts the meter, or keeps it held until this bot's moment. */
  time(): PadInput;
}

export interface PlayBotOptions<S extends PlayState, K extends SportSkill = PlaySkill>
  extends Omit<
    SportBotOptions<S, K>,
    'canShoot' | 'shoot' | 'worth' | 'drive' | 'follow' | 'first'
  > {
  canShoot?(s: S, h: PlayHand<K>, quick: boolean): boolean;
  shoot?(s: S, h: PlayHand<K>): PadInput;
  worth?(s: S, h: PlayHand<K>, i: number, far: number): number;
  drive?(s: S, h: PlayHand<K>): Point;
  follow?(s: S, h: PlayHand<K>): Point;
  first?(s: S, h: PlayHand<K>): PadInput | null | undefined;
}

export interface SportPlay<S extends PlayState = PlayState>
  extends Omit<TeamSport<S>, 'start' | 'tick' | 'bot' | 'take' | 'newBall'> {
  readonly meter: ShotMeter | null;
  readonly holdClock: HoldClock | null;
  readonly arcs: Arcs;
  readonly keepers: Keepers<S> | null;
  /** Steps in a jump, or 0. */
  readonly jumpFor: number;
  /** Distance from goal inside which one press shoots. */
  readonly close: number;
  readonly several: boolean;
  start(o: Parameters<TeamSport<S>['start']>[0], random: Random): PlayState;
  tick(s: S, inputs: readonly unknown[], random: Random, hooks?: PlayHooks<S>): void;
  bot<K extends SportSkill = PlaySkill>(
    o?: PlayBotOptions<S, K>,
  ): (s: S, seat: Seat, strength: Strength) => PadInput;
  newBall(x: number, y: number): PlayBall;
  take(s: S, i: number, random: Random, ball?: SportBall): void;

  /** Every ball in play. */
  balls(s: S): PlayBall[];
  /** The ball runner `i` holds. */
  held(s: S, i: number): PlayBall | undefined;
  /** The ball that matters most to `seat`. */
  focus(s: S, seat: Seat): PlayBall;
  /** Adds points without stopping play. */
  award(s: S, side: SportSide, points?: number, call?: string): boolean;

  /** Freezes runner `i` in place. Whoever steers it keeps it. */
  freeze(s: S, i: number, seconds?: number): void;
  thaw(s: S, i: number): void;
  frozen(s: S, i: number): boolean;

  /** The meter of `seat`. */
  meterOf(s: S, seat: Seat): ShotMeterState | undefined;
  /** Half the perfect zone for `seat`'s shot now. */
  zone(s: S, seat: Seat, steady?: number): number;
  /** Whether a shot now skips the meter. */
  instant(s: S, seat: Seat): boolean;
  /** How hard the defense presses runner `i`, from 0 to 1. */
  pressure(s: S, i: number, toward?: SportSpot): number;
  /** Moves carrier `i` with cuts and resistance. */
  dribble(s: S, i: number, push: Point, random: Random, hooks?: PlayHooks<S>): void;
  /** Runner `i` tries to win the ball. Null when it can't try. */
  tackle(s: S, i: number, random: Random, hooks?: PlayHooks<S>, ball?: PlayBall): boolean | null;
  /** What the main button does for `seat` by default. */
  action(s: S, seat: Seat): 'shoot' | 'finish' | 'cut' | 'tackle' | 'block' | 'jump' | 'dash';
  face(p: Runner, to: SportSpot): void;

  /** Sends a ball through the air. Returns the seconds it takes. */
  loft(s: S, x: number, y: number, o?: PlayLoft): number;
  /** Passes through the air to runner `to`, or to `at`. */
  lob(s: S, to: number, o?: PlayLoft & { at?: SportSpot; pad?: Pad }): void;
  /** Drops a loose ball at `at` for either side to win. */
  rebound(s: S, at: SportSpot, random: Random, o?: PlayLoft): void;
  /** Knocks a ball loose off runner `i`. */
  swat(s: S, i: number, random: Random, ball?: PlayBall): void;
  /** Where a lofted ball arrives, or null. */
  landing(ball: PlayBall): SportSpot | null;
  /** Share of a lofted flight left, 1 to 0. */
  left(ball: PlayBall): number;
  /** Where runner `p` should go for a free ball. */
  meetAt(p: SportSpot, ball: PlayBall): SportSpot;
  jump(s: S, i: number): boolean;
  /** How high runner `i` is in a jump, 0 to 1. */
  lift(s: S, i: number): number;
  /** The best placed runner who can reach a ball in the air, or -1. */
  catcher(s: S, ball: PlayBall, ok?: (i: number) => boolean): number;

  /** Shoots at goal past the keeper. `quality` 0 to 1. */
  strike(
    s: S,
    random: Random,
    o?: {
      quality?: number;
      quick?: boolean;
      y?: number;
      flight?: string;
      z?: number;
      curve?: number;
    },
  ): void;

  /** The runner of the seat whose turn it is on `side`, moving the turn on. */
  nextUp(s: S, side: SportSide): number;
  /** Gives the ball to `side` where everyone stands. */
  giveTo(s: S, side: SportSide, random: Random, wait?: number, to?: number): void;
  /** Where runner `i` spreads to in attack. */
  spread(s: S, i: number): Point | null;
  /** Sprints runner `i` toward goal or along `push`. */
  run(s: S, i: number, push?: Point): boolean;
}

const PLAY_SKILL: Record<Strength, Pick<PlaySkill, 'err' | 'plant' | 'block'>> = {
  easy: { err: 0.36, plant: 0.4, block: 0.15 },
  medium: { err: 0.23, plant: 0.6, block: 0.35 },
  hard: { err: 0.15, plant: 0.75, block: 0.5 },
};

const opt = <T extends object>(v: boolean | T | undefined): T | null =>
  v === undefined || v === false ? null : v === true ? ({} as T) : v;

/**
 * `teamSport` with more of what team games share. Use it the same way. Each
 * extra is off until its option turns it on, and every piece can be called
 * from your own `tick`.
 */
export function sportPlay<S extends PlayState = PlayState>(o: SportPlayOptions<S>): SportPlay<S> {
  const f: Court = 'fence' in o.court ? o.court : court(o.court);
  const R = o.radius ?? 20;
  const u = R / 20;
  const br = o.ball?.r ?? 9 * u;
  const several = !!o.balls && o.balls.length > 1;
  const tackleO = opt(o.tackle);
  const dribO = opt(o.dribble);
  const airO = opt(o.air);
  const keepO = opt(o.keepers);
  const meterO = o.meter ? o.meter : null;
  const mouth = keepO ? (keepO.mouth ?? o.net ?? 64 * u) : (o.net ?? 0);
  const switching = o.switching === undefined && several ? { claim: false } : o.switching;
  const claims = switching !== false && switching?.claim !== false;
  const base = teamSport<S>({
    ...o,
    court: f,
    switching,
    steal: tackleO ? false : o.steal,
    net: keepO ? 0 : o.net,
    ball:
      keepO && !o.ball?.arena
        ? { ...o.ball, arena: netArena(f, mouth, br, keepO.deep ?? 40 * u, 0.7, keepO.flush) }
        : o.ball,
  });
  const { steps, rate, speed, clock, sideOf, seatOf } = base;
  const all = o.size * 2;
  const roster = [base.members(0), base.members(1)];
  const carryK = o.carry ?? 1;
  const helpK = o.help ?? 0.9;
  const passSpeed = o.pass?.speed ?? 760;
  const lasts = steps(o.pass?.lasts ?? 70 / 60);
  const reach = {
    loose: o.reach?.loose ?? 34 * u,
    recv: o.reach?.recv ?? 44 * u,
    cut: o.reach?.cut ?? 22 * u,
    block: o.reach?.block ?? 20 * u,
    mate: o.reach?.mate ?? 0,
  };
  const dashO = o.dash === false ? null : (o.dash ?? {});
  const restFor = steps(dashO?.rest ?? 1.5);
  const tiredFor = steps(dashO?.tired ?? 0.5);
  const homeIn = dashO?.home ?? 130 * u;
  const safeSteal = steps(o.safe?.steal ?? 1);
  const safeStart = steps(o.safe?.start ?? 1.5);
  const extraFor = steps(o.overtime ?? 0);

  const meter = meterO ? shotMeter({ rate, ...meterO }) : null;
  const close = meterO?.close ?? 0;
  const meterMove = meterO?.move ?? 0;
  const holdO = typeof o.hold === 'number' ? { seconds: o.hold } : o.hold;
  const hold = holdO ? holdClock({ rate, ...holdO }) : null;
  const keepers = keepO ? goalkeepers(base, { mouth, ball: br, ...keepO }) : null;
  const flush = !!keepO?.flush;
  const shotSpeed = keepO?.shot ?? 980;
  const fastSpeed = keepO?.fast ?? 1250;
  const sky = arcs({
    rate,
    gravity: airO?.gravity,
    bounce: airO?.bounce ?? 0.5,
    keep: airO?.keep ?? 0.7,
  });
  const [high0, high1] = airO?.high ?? [58 * u, 95 * u];
  const [reach0, reach1] = airO?.reach ?? [36 * u, 52 * u];
  const jumpFor = airO ? steps(airO.jump ?? 0.5) : 0;
  const blockR = airO?.block ?? 36 * u;
  const blockLow = airO?.blockLow ?? 0;
  const passZ = airO?.pass ?? false;
  const hang = airO?.hang ?? 0.8;
  const walls = airO?.walls ?? true;
  const carryZ = airO?.carry ?? 0;
  const cutNear = dribO?.near ?? 100 * u;
  const trip = dribO?.trip ?? 0.3;
  const aside = dribO?.aside ?? 0;
  const tReach = tackleO?.reach ?? 72 * u;
  const [t0, t1] = tackleO?.odds ?? [0.48, 0.18];
  const tRest = steps(tackleO?.rest ?? 80 / 60);
  const tHelp = tackleO?.help ?? 0;
  const pFar = o.pressure?.far ?? 120 * u;
  const pFull = o.pressure?.full ?? 50 * u;
  const freezeFor = o.freeze ?? 5;

  const say = (s: S, call: string, side: SportSide) => clock.say(s, call, side, 0.9);
  const withZ = (b: SportBall): PlayBall => ({ ...b, z: 0, vz: 0, due: 0, span: 0, lx: 0, ly: 0 });
  const newBall = (x: number, y: number) => withZ(base.newBall(x, y));
  const balls = (s: S): PlayBall[] => (s.kit.more ? [s.ball, ...s.kit.more] : [s.ball]);
  const held = (s: S, i: number) => {
    if (s.ball.has === i) return s.ball;
    return s.kit.more?.find((b) => b.has === i);
  };
  const frozen = (s: S, i: number) => (s.kit.ice?.[i] ?? 0) > 0;
  const able = (s: S, i: number) => !s.p[i].out && !frozen(s, i);
  const up = (s: S, i: number) => (s.kit.air?.[i] ?? 0) > 0;
  const isShot = (b: SportBall) => !!b.flight && b.flight !== 'pass' && b.flight !== 'rebound';
  const aloft = (b: PlayBall) => b.has < 0 && (b.span > 0 || b.z > 0 || b.vz > 0);
  const attacking = (s: S, side: SportSide, b?: SportBall) => {
    if (o.attacking) return o.attacking(s) === side;
    if (b || !s.kit?.more) return base.attacking(s, side, b);
    return balls(s).some((q) => base.attacking(s, side, q));
  };
  const landing = (b: PlayBall) => (b.span > 0 && b.has < 0 ? { x: b.lx, y: b.ly } : null);
  const meetAt = (p: SportSpot, b: PlayBall): SportSpot => {
    const l = landing(b);
    if (l) return l;
    const [x, y] = base.meet(p, b);
    return { x, y };
  };
  const focus = (s: S, seat: Seat) => {
    if (!s.kit.more) return s.ball;
    const i = s.seats[seat].on;
    const mine = held(s, i);
    if (mine) return mine;
    const p = s.p[i];
    let best = s.ball;
    let top = Infinity;
    for (const b of balls(s)) {
      // A ball coming at this runner matters most.
      const threat =
        isShot(b) &&
        b.side !== sideOf(i) &&
        gapToLine(p, b, { x: b.x + b.vx, y: b.y + b.vy }) < 80 * u;
      const d = (threat ? -1000 : 0) + gap(p, b) + (b.has >= 0 ? 300 * u : 0);
      if (d < top) {
        top = d;
        best = b;
      }
    }
    return best;
  };
  const face = (p: Runner, to: SportSpot) => {
    const d = gap(p, to);
    if (d < 1) return;
    p.fx = roundTo((to.x - p.x) / d);
    p.fy = roundTo((to.y - p.y) / d);
  };
  const ground = (b: PlayBall) => {
    b.z = b.vz = b.due = b.span = 0;
    if (b.bend) delete b.bend;
  };
  const calm = (s: S, i: number) => {
    const k = seatOf(s, i);
    if (meter && k >= 0) meter.reset(s.kit.meters![k]);
    if (s.kit.drive) s.kit.drive[i * 2] = s.kit.drive[i * 2 + 1] = 0;
  };
  const carryBall = (s: S, b: PlayBall) => {
    base.hold(s, b);
    b.z = carryZ;
    if (aside && s.kit.hand) {
      const p = s.p[b.has];
      const a = s.kit.hand[b.has] * aside;
      b.x = roundTo(b.x - p.fy * a);
      b.y = roundTo(b.y + p.fx * a);
      f.fence(b, br);
    }
    if (flush) b.x = clampTo(b.x, f.line + br, f.width - f.line - br);
  };
  const take = (s: S, i: number, random: Random, ball: SportBall = s.ball) => {
    const b = ball as PlayBall;
    const side = sideOf(i);
    if (b.has >= 0 && b.has !== i) calm(s, b.has);
    const won = b.flight !== 'pass';
    if (b.side !== side) s.kit.used = 0;
    if (hold && s.kit.hold) hold.give(s.kit.hold, side, won);
    base.take(s, i, random, b);
    ground(b);
    calm(s, i);
    if (s.kit.air) s.kit.air[i] = Math.min(s.kit.air[i], steps(8 / 60));
    if (dribO) face(s.p[i], f.goal(side));
    carryBall(s, b);
  };
  const got = (s: S, i: number, random: Random, b: PlayBall, h: PlayHooks<S>) => {
    take(s, i, random, b);
    h.took?.(s, i, random, b);
  };

  const freeze = (s: S, i: number, seconds = freezeFor) => {
    s.kit.ice ??= s.p.map(() => 0);
    const b = held(s, i);
    calm(s, i);
    if (b) base.drop(s, b);
    base.stun(s.p[i], seconds);
    s.kit.ice[i] = steps(seconds);
    if (s.kit.air) s.kit.air[i] = 0;
  };
  const thaw = (s: S, i: number) => {
    if (s.kit.ice) s.kit.ice[i] = 0;
    base.stun(s.p[i], 0);
  };

  const pressure = (s: S, i: number, toward?: SportSpot) => {
    const p = s.p[i];
    const side = sideOf(i);
    const g = toward ?? f.goal(side);
    const far = gap(p, g) || 1;
    let most = 0;
    for (const j of roster[1 - side]) {
      const q = s.p[j];
      if (q.stun || q.out) continue;
      const d = gap(p, q) || 1;
      const front = ((q.x - p.x) * (g.x - p.x) + (q.y - p.y) * (g.y - p.y)) / (d * far);
      let c = clampTo((pFar - d) / (pFar - pFull), 0, 1) * (front > 0.2 ? 1 : 0.5);
      if (up(s, j)) c = Math.min(1, c * 1.4);
      if (c > most) most = c;
    }
    return most;
  };
  const zone = (s: S, seat: Seat, steady?: number) => {
    if (!meter) return 0;
    const t = s.seats[seat];
    const k = steady ?? meter.steady(s.kit.meters![seat]);
    if (o.zone) return o.zone(s, seat, k);
    const b = held(s, t.on);
    return meter.window({
      far: gap(s.p[t.on], f.goal(t.side)),
      pressure: pressure(s, t.on),
      fresh: !!b && base.quick(s, b),
      steady: k,
    });
  };
  const instant = (s: S, seat: Seat, queued = false) => {
    if (!meter) return true;
    if (o.instant) return o.instant(s, seat, queued);
    const t = s.seats[seat];
    return close > 0 && gap(s.p[t.on], f.goal(t.side)) < close + (queued ? 40 * u : 0);
  };

  const dribble: SportPlay<S>['dribble'] = (s, i, [dx, dy], random, h = {}) => {
    const p = s.p[i];
    const b = held(s, i);
    const v = speed * carryK;
    if (!dribO || !b || !s.kit.drive) return base.move(p, dx, dy, v);
    if (base.dashing(p)) return;
    const side = sideOf(i);
    const j = base.nearest(s, 1 - side, p, (n) => able(s, n));
    const q = s.p[j];
    const near = q ? gap(p, q) : Infinity;
    const m = Math.sqrt(dx * dx + dy * dy);
    const dr = s.kit.drive;
    if (q && s.kit.hand && near < 140 * u && b.age % 10 === 0) {
      const cross = p.fx * (q.y - p.y) - p.fy * (q.x - p.x);
      if (Math.abs(cross) > 10 * u) s.kit.hand[i] = cross > 0 ? -1 : 1;
    }
    const ex = dr[i * 2];
    const ey = dr[i * 2 + 1];
    const e = Math.sqrt(ex * ex + ey * ey);
    if (
      q &&
      m > 0.6 &&
      e > 0.5 &&
      near < cutNear &&
      (dx * ex + dy * ey) / (m * e) < 0.25 &&
      base.dash(p, dx, dy)
    ) {
      p.fx = roundTo(dx / m);
      p.fy = roundTo(dy / m);
      if (s.kit.hand) s.kit.hand[i] = -s.kit.hand[i];
      dr[i * 2] = dr[i * 2 + 1] = 0;
      b.safe = Math.max(b.safe, steps(1 / 3));
      const leaning = (q.vx * ex + q.vy * ey) / e;
      const fell =
        near < cutNear * 0.85 && random.next() < (leaning > 100 * u ? trip : trip * 0.13);
      if (fell) {
        base.stun(q, 0.55);
        if (s.kit.air) s.kit.air[j] = 0;
      }
      h.cut?.(s, i, j, fell);
      return;
    }
    const k = Math.min(1, (0.08 * 60) / rate);
    dr[i * 2] = roundTo(ex + (dx - ex) * k, 3);
    dr[i * 2 + 1] = roundTo(ey + (dy - ey) * k, 3);
    let now = v;
    if (dribO.wall !== false && m >= 0.1)
      for (const n of roster[1 - side]) {
        const w = s.p[n];
        const d = gap(p, w) || 1;
        if (w.stun || w.out || d > R * 2 + 10 * u) continue;
        const ux = (w.x - p.x) / d;
        const uy = (w.y - p.y) / d;
        const into = dx * ux + dy * uy;
        if (into > 0) {
          dx -= ux * into * 0.85;
          dy -= uy * into * 0.85;
          now = v * 0.74;
        }
      }
    base.move(p, dx, dy, now);
    if (m < 0.1) face(p, f.goal(side));
  };

  const tackle: SportPlay<S>['tackle'] = (s, i, random, h = {}, ball) => {
    const b = ball ?? s.ball;
    const p = s.p[i];
    if (b.has < 0 || sideOf(b.has) === sideOf(i) || p.rest > 0 || p.stun) return null;
    const from = b.has;
    const c = s.p[from];
    p.rest = tRest;
    p.hit = 0;
    const d = gap(p, c);
    const r = Math.min(d, gap(p, b) + 12 * u);
    face(p, c);
    if (d < tReach * 1.5) {
      p.vx = roundTo(p.fx * 300 * u, 1);
      p.vy = roundTo(p.fy * 300 * u, 1);
    }
    const chance = t0 + (t1 - t0) * clampTo((r - tReach * 0.62) / (tReach * 0.42), 0, 1);
    const won = r < tReach && b.safe === 0 && c.dash === 0 && random.next() < chance;
    if (won) {
      c.cool = steps(0.5);
      base.stun(c, tackleO?.stun ?? 0.2);
      if (h.stole?.(s, i, from, true, random) !== true) {
        got(s, i, random, b, h);
        b.safe = safeSteal;
        say(s, 'steal', sideOf(i));
      }
    } else base.stun(p, tackleO?.miss ?? 0.45);
    h.tackled?.(s, i, from, won, random);
    return won;
  };

  const jump = (s: S, i: number) => {
    if (!jumpFor || !s.kit.air || s.kit.air[i] > 0 || s.p[i].stun || s.p[i].out) return false;
    s.kit.air[i] = jumpFor;
    return true;
  };
  const lift = (s: S, i: number) => {
    const a = s.kit.air?.[i] ?? 0;
    if (a <= 0) return 0;
    const t = a / jumpFor;
    return 4 * t * (1 - t);
  };

  const loft: SportPlay<S>['loft'] = (s, x, y, l = {}) => {
    const b = l.ball ?? s.ball;
    const flight = l.flight ?? 'shot';
    const z0 = l.from ?? b.z;
    if (b.has >= 0) {
      calm(s, b.has);
      s.p[b.has].dash = 0;
      base.send(s, x, y, 300, flight, b);
    } else {
      b.flight = flight;
      b.age = 0;
      b.fed = false;
      b.recv = -1;
      if (l.by !== undefined && l.by >= 0) {
        const p = s.p[l.by];
        b.by = l.by;
        b.side = sideOf(l.by);
        p.cool = steps(0.3);
        p.hit = 0;
        face(p, { x, y });
      }
    }
    b.z = z0;
    const time = l.time ?? Math.max(0.15, gap(b, { x, y }) / (l.speed ?? 600 * u));
    // Whole steps, so the ball arrives as `due` runs out.
    const exact = sky.lob(b, x, y, { ...l, time }) * rate;
    const n = Math.max(1, l.over ? Math.ceil(exact - 1e-6) : Math.round(exact));
    sky.lob(b, x, y, { time: n / rate, z: l.z, curve: l.curve });
    b.due = b.span = n;
    b.lx = Math.round(x);
    b.ly = Math.round(y);
    b.recv = l.recv ?? -1;
    return n / rate;
  };
  const lob: SportPlay<S>['lob'] = (s, to, l = {}) => {
    const b = l.ball ?? s.ball;
    const from = b.has >= 0 ? b.has : (l.by ?? -1);
    if (to < 0) return;
    const seat = from >= 0 ? seatOf(s, from) : -1;
    const at = l.at ?? base.lead(b, s.p[to], l.speed ?? passSpeed);
    loft(s, at.x, at.y, {
      speed: passSpeed,
      from: l.from ?? Math.max(b.z, 20 * u),
      z: passZ === false ? 30 * u : passZ,
      ...l,
      flight: 'pass',
      recv: to,
      ball: b,
    });
    if (seat >= 0) s.seats[seat].queued = false;
    if (claims) base.claim(s, to, seat, l.pad);
  };
  const loosen = (s: S, b: PlayBall, random: Random) => {
    base.drop(s, b);
    b.age = 0;
    b.due = b.span = 0;
    for (const t of s.seats) t.lock = 0;
    s.luck = drawLuck(random);
  };
  const rebound: SportPlay<S>['rebound'] = (s, at, random, l = {}) => {
    const b = l.ball ?? s.ball;
    const spot = { x: at.x, y: at.y };
    f.fence(spot, 40 * u);
    if (b.by >= 0) s.p[b.by].cool = steps(1 / 6);
    loosen(s, b, random);
    loft(s, spot.x, spot.y, { time: hang, z: high0 * 0.9, ...l, flight: 'rebound', ball: b });
  };
  const swat = (s: S, i: number, random: Random, b = s.ball) => {
    const side = sideOf(i);
    if (b.by >= 0) s.p[b.by].cool = steps(0.75);
    s.p[i].cool = steps(0.2);
    loosen(s, b, random);
    if (b.bend) delete b.bend;
    b.vx = roundTo(f.way(side) * (220 + random.next() * 120) * u);
    b.vy = roundTo((random.next() * 2 - 1) * 220 * u);
    b.vz = 120;
    b.z = Math.max(b.z, 1);
    b.side = side;
    b.by = i;
    s.kit.used = 0;
    if (hold && s.kit.hold) hold.reset(s.kit.hold, side);
    say(s, 'block', side);
  };
  const catcher = (s: S, b: PlayBall, ok?: (i: number) => boolean) => {
    let best = -1;
    let top = Infinity;
    for (let i = 0; i < all; i++) {
      const p = s.p[i];
      if (p.cool > 0 || p.stun || p.out || held(s, i) || (ok && !ok(i))) continue;
      const a = up(s, i);
      if (b.z > (a ? high1 : high0)) continue;
      const d = gap(p, b);
      if (d > (a ? reach1 : reach0)) continue;
      const v = d - (a ? 15 * u : 0);
      if (v < top) {
        top = v;
        best = i;
      }
    }
    return best;
  };

  const strike: SportPlay<S>['strike'] = (s, random, c = {}) => {
    const b = s.ball;
    if (b.has < 0) return;
    const side = sideOf(b.has);
    const q = c.quality ?? 0.6;
    const quick = c.quick ?? q >= 1;
    const flight = c.flight ?? (quick ? 'quick' : 'shot');
    const g = f.goal(side);
    const v = shotSpeed + (fastSpeed - shotSpeed) * q;
    calm(s, b.has);
    s.p[b.has].dash = 0;
    let y: number;
    if (keepers && s.kit.k) {
      y = keepers.stray(
        side,
        b,
        c.y ?? s.kit.aim ?? keepers.aim(s.kit.k, side, b),
        random,
        1.8 - q * 1.4,
      );
      keepers.warn(s.kit.k, side, random, q * 0.08);
    } else y = c.y ?? f.mid + (random.next() * 2 - 1) * mouth * (1.6 - q);
    s.luck = drawLuck(random);
    if (c.z !== undefined || c.curve) {
      const span = g.x - b.x;
      const past = f.way(side) * 30 * u;
      const over = { x: g.x + past, y: Math.abs(span) < 1 ? y : y + ((y - b.y) * past) / span };
      loft(s, over.x, over.y, {
        flight,
        speed: v,
        z: c.z ?? 0,
        curve: c.curve,
        from: Math.max(b.z, 2),
      });
    } else {
      base.send(s, g.x, y, v, flight, b);
      ground(b);
    }
  };

  const nextUp = (s: S, side: SportSide) => {
    const n = s.kit.turns[side];
    const lead = o.leaders?.(s, side);
    const among = lead?.length ? lead : squadLeaders(s, side);
    const k = among.length ? among[n % among.length] : -1;
    s.kit.turns[side] = (s.kit.turns[side] + 1) % 60;
    return k >= 0 ? s.seats[k].on : side * o.size;
  };
  const pickMate = (s: S, push: Point = [0, 0], point?: Point, was = -1, b: SportBall = s.ball) => {
    if (!o.mates && !s.kit?.ice) return base.pickMate(s, push, point, was, b);
    if (b.has < 0) return -1;
    const side = sideOf(b.has);
    const p = s.p[b.has];
    const among = roster[side].filter(
      (i) => able(s, i) && !held(s, i) && (!o.mates || o.mates(s, b.has, i)),
    );
    return base.pick(s, b.has, among, {
      push,
      point,
      was,
      worth(i) {
        const q = s.p[i];
        const clear = base.lane(s, side, p, q);
        return (
          Math.min(120 * u, clear) * 1.6 -
          (clear < 36 * u ? 250 * u : 0) +
          Math.min(160 * u, base.space(s, side, q)) * 0.6 +
          (o.mates ? 0 : (q.x - p.x) * f.way(side) * 0.35) +
          (s.seats[seatOf(s, i)]?.ask ? 400 * u : 0)
        );
      },
    });
  };
  const fresh = (s: S, side: SportSide) => {
    const kit = s.kit;
    kit.used = 0;
    if (hold && kit.hold) hold.reset(kit.hold, side);
    if (meter) for (const m of kit.meters!) meter.reset(m);
    if (kit.air) kit.air.fill(0);
    if (kit.ice) kit.ice.fill(0);
    if (kit.drive) kit.drive.fill(0);
    if (keepers) {
      kit.k = keepers.start();
      kit.aim = keepers.aim(kit.k, side, s.ball);
    }
  };
  const giveTo: SportPlay<S>['giveTo'] = (s, side, random, wait, to) => {
    const i = to ?? nextUp(s, side);
    s.p.forEach((p) => {
      p.dash = p.cool = 0;
      base.stun(p, 0);
    });
    for (const t of s.seats) t.queued = false;
    s.ball.flight = '';
    s.ball.has = -1;
    take(s, i, random);
    fresh(s, side);
    s.ball.safe = safeStart;
    clock.ready(s, wait);
    const k = seatOf(s, i);
    if (k >= 0) s.seats[k].to = pickMate(s, [0, 0], undefined, s.seats[k].to);
  };
  const place = (s: S) => {
    if (!o.balls) return;
    const list = o.balls.map((at) => newBall(at.x, at.y));
    s.ball = list[0];
    if (several) s.kit.more = list.slice(1);
  };
  const restart = (s: S, side: SportSide, random: Random) => {
    base.restart(s, side, random);
    ground(s.ball);
    fresh(s, side);
    if (o.balls) return place(s);
    s.kit.turns[side] = (s.kit.turns[side] + 1) % 60;
    carryBall(s, s.ball);
  };

  const spread = (s: S, i: number): Point | null => {
    const sp = o.spots;
    const b = s.ball;
    if (!sp) return null;
    const side = sideOf(i);
    const leadI = b.has >= 0 ? b.has : b.recv;
    if (leadI < 0 || leadI === i) return null;
    const lead = s.p[leadI];
    if (f.depth(side, lead.x) < f.width * (sp.from ?? 0.4)) return null;
    const others = roster[side]
      .filter((j) => j !== leadI && able(s, j))
      .sort((m, n) => s.p[m].y - s.p[n].y || m - n);
    const rank = others.indexOf(i);
    const g = f.goal(side);
    if (sp.cuts !== false) {
      const cycle = (s.kit.used + rank * steps(2.5)) % steps(5);
      if (cycle > steps(3.2) && cycle < steps(4.6) && gap(lead, g) > 150 * u)
        return [g.x - f.way(side) * 60 * u, f.mid + (rank % 2 ? 40 : -40) * u];
    }
    const free = sp.at
      .map(([d, a]) => ({ x: f.at(1 - side, d), y: f.mid + a }))
      .sort((m, n) => gap(n, lead) - gap(m, lead))
      .slice(0, others.length)
      .sort((m, n) => m.y - n.y);
    const spot = free[rank % free.length];
    const j = base.nearest(s, 1 - side, spot);
    if (j >= 0 && gap(s.p[j], spot) < 70 * u) {
      spot.y += s.p[j].y < spot.y ? 55 * u : -55 * u;
      spot.x -= f.way(side) * 25 * u;
    }
    return [spot.x, clampTo(spot.y, 40 * u, f.height - 40 * u)];
  };
  const run = (s: S, i: number, push: Point = [0, 0]) => {
    const p = s.p[i];
    const g = f.goal(sideOf(i));
    return push[0] || push[1] ? base.dash(p, push[0], push[1]) : base.dash(p, g.x - p.x, g.y - p.y);
  };

  const rising = (s: S, i: number) => {
    const k = seatOf(s, i);
    return k >= 0 ? (s.kit.meters?.[k]?.rise ?? 0) : 0;
  };
  const action: SportPlay<S>['action'] = (s, seat) => {
    const t = s.seats[seat];
    const p = s.p[t.on];
    if (held(s, t.on)) return meter && instant(s, seat) ? 'finish' : 'shoot';
    const b = focus(s, seat);
    if (!several && attacking(s, t.side)) {
      if (b.recv === t.on || s.seats.length <= 2 || (b.has < 0 && b.by === t.on)) return 'shoot';
      return 'cut';
    }
    if (b.has >= 0 && sideOf(b.has) !== t.side) {
      if (
        jumpFor &&
        (rising(s, b.has) > 0 || (close > 0 && gap(p, f.home(t.side)) < close + 40 * u))
      )
        return 'block';
      if (tackleO) return 'tackle';
      return jumpFor ? 'block' : 'dash';
    }
    if (jumpFor) return isShot(b) && b.side !== t.side && b.span > 0 ? 'block' : 'jump';
    return 'dash';
  };

  const fire = (
    s: S,
    seat: Seat,
    r: ShotRelease | null,
    pad: Pad,
    random: Random,
    queued: boolean,
    h: PlayHooks<S>,
  ) => {
    const t = s.seats[seat];
    t.queued = false;
    if (h.fire) return h.fire(s, seat, r, pad, random, queued);
    if (h.shoot) return h.shoot(s, seat, pad, random);
    const quick = queued || base.quick(s);
    strike(s, random, { quality: r ? r.quality : quick ? 1 : 0.6, quick: r ? r.perfect : quick });
  };
  const canFire = (s: S, seat: Seat, h: PlayHooks<S>) =>
    (!!h.fire || !!h.shoot || mouth > 0) && (o.canFire?.(s, seat) ?? true);
  const passTo = (s: S, to: number, pad: Pad | undefined, b: PlayBall) => {
    if (to < 0 || b.has < 0) return;
    calm(s, b.has);
    s.p[b.has].dash = 0;
    if (passZ !== false) lob(s, to, { pad, ball: b });
    else {
      base.pass(s, to, pad, b);
      ground(b);
    }
  };

  const act = (s: S, seat: Seat, pad: Pad, random: Random, h: PlayHooks<S>) => {
    const t = s.seats[seat];
    const p = s.p[t.on];
    const m = s.kit.meters?.[seat];
    if (p.out) {
      const n = base.next(s, seat, s.ball);
      if (n >= 0) base.control(s, seat, n);
      return;
    }
    const dir = base.push(s, seat, pad);
    const [dx, dy] = dir;
    const mine = held(s, t.on);
    if (m && !mine && m.rise > 0 && !h.act) meter!.reset(m);
    if (h.act?.(s, seat, pad, dir, random) === true) return;
    if (m && m.since < 99 && !(m.rise > 0 && mine)) m.since++;
    const b = mine ?? focus(s, seat);
    const look = () => h.near?.(s, seat) ?? landing(b) ?? b;

    if (p.stun) {
      if (mine && m) meter!.reset(m);
      if (!mine) {
        const own = !!pad.alt && h.alt?.(s, seat, pad, dir) === true;
        base.switchFor(s, seat, pad, look(), !!pad.swap || (!!pad.alt && !own));
      }
      return;
    }

    if (mine) {
      const point: Point | undefined =
        pad.pointing && gap(pad, p) > 60 * u ? [pad.x, pad.y] : undefined;
      const aiming = !!m && m.rise > 0;
      if (!aiming)
        t.to = h.target ? h.target(s, seat, dir, point, mine) : pickMate(s, dir, point, t.to, mine);
      if (keepers && s.kit.k && !aiming)
        s.kit.aim = roundTo(keepers.aim(s.kit.k, t.side, mine, keepers.lean(t.side, pad)), 0);
      h.aim?.(s, seat, pad, dir);
      if (mine.has !== t.on) return;
      if (pad.alt) {
        if (h.pass?.(s, seat, pad, random) === true) return;
        if (t.to >= 0) return passTo(s, t.to, pad, mine);
      }
      const pick = pad.swap ? (pad.pick ?? -1) : -1;
      if (
        pick >= 0 &&
        pick < all &&
        pick !== t.on &&
        sideOf(pick) === t.side &&
        able(s, pick) &&
        (!o.mates || o.mates(s, t.on, pick))
      ) {
        t.to = pick;
        if (h.pass?.(s, seat, pad, random) === true) return;
        return passTo(s, pick, pad, mine);
      }
      if (aiming && m && meter) {
        const r = meter.step(m, pad, m.win, t.on);
        if (r) return fire(s, seat, r, pad, random, false, h);
        if (meterMove > 0) base.move(p, dx, dy, speed * meterMove);
        else base.move(p, 0, 0, 0, 0.3);
        if (mouth || !h.fire) face(p, f.goal(t.side));
        return;
      }
      const queued = t.queued && mine.age >= 2;
      if ((pad.pressed || queued) && canFire(s, seat, h)) {
        if (!m || !meter || instant(s, seat, queued))
          return fire(s, seat, null, pad, random, queued, h);
        t.queued = false;
        p.dash = 0;
        meter.begin(m, zone(s, seat), pad.held);
        return;
      }
      if (queued) t.queued = false;
      if (h.carry?.(s, seat, pad, dir, random) !== true) dribble(s, t.on, dir, random, h);
      if (m && meter) meter.settle(m, dx * dx + dy * dy < 0.01 && !p.dash);
      return;
    }

    const coming = balls(s).find((q) => q.flight === 'pass' && q.recv === t.on);
    if (coming) {
      if (pad.pressed) t.queued = true;
      if (h.walk?.(s, seat, pad, dir, random) === true) return;
      const from = coming.by >= 0 ? seatOf(s, coming.by) : -1;
      if (
        (o.pass?.steer || (s.seats.length > 2 && from >= 0 && !yieldsSeat(s, from))) &&
        (dx || dy)
      )
        return base.move(p, dx, dy, speed);
      const l = landing(coming);
      if (l) return base.toward(p, l.x, l.y, speed);
      const [x, y] = base.onPath(p, coming);
      return base.toward(p, x, y, speed);
    }
    if (
      claims &&
      b.flight === 'pass' &&
      b.side === t.side &&
      b.recv >= 0 &&
      (seatOf(s, b.recv) < 0 || yieldsSeat(s, seatOf(s, b.recv)))
    ) {
      base.claim(s, b.recv);
      if (t.on === b.recv) return;
    }
    const own = !!pad.alt && (h.alt?.(s, seat, pad, dir) === true || base.askOrDash(s, seat, dir));
    if (base.switchFor(s, seat, pad, look(), !!pad.swap || (!!pad.alt && !own))) return;

    if (pad.pressed && h.defend?.(s, seat, pad, dir) !== true) {
      const a = action(s, seat);
      if (a === 'shoot' || a === 'finish') t.queued = true;
      else if (a === 'cut') run(s, t.on, dir);
      else if (a === 'tackle') {
        tackle(s, t.on, random, h, b);
        if (b.has === t.on || p.stun) return;
      } else if (a === 'block' || a === 'jump') {
        if (jump(s, t.on) && b.has >= 0) {
          const c = s.p[b.has];
          const d = gap(p, c) || 1;
          if (d < 120 * u) {
            p.vx = ((c.x - p.x) / d) * 150 * u;
            p.vy = ((c.y - p.y) / d) * 150 * u;
          }
        }
      } else if (dashO && p.rest === 0) {
        const c = b.has >= 0 ? s.p[b.has] : b;
        const d = gap(p, c) || 1;
        const k = Math.sqrt(dx * dx + dy * dy);
        if (k < 0.3 || (d < homeIn && !several)) base.dash(p, (c.x - p.x) / d, (c.y - p.y) / d);
        else base.dash(p, dx / k, dy / k);
      }
    }
    if (base.dashing(p)) return;
    if (h.walk?.(s, seat, pad, dir, random) === true) return;
    if (up(s, t.on)) return base.move(p, dx, dy, speed * 0.5, 0.05);
    const tired = dashO && !tackleO && p.rest > restFor - tiredFor ? 0.55 : 1;
    if (o.drift !== false && b.has < 0 && (!b.flight || b.flight === 'rebound') && !dx && !dy) {
      const at = meetAt(p, b);
      if (gap(p, at) < 220 * u) return base.toward(p, at.x, at.y, speed * 0.8 * tired);
    }
    base.move(p, dx, dy, speed * tired);
  };

  const help = (s: S, i: number, random?: Random, h: PlayHooks<S> = {}) => {
    const p = s.p[i];
    const side = sideOf(i);
    const v = speed * helpK;
    if (base.dashing(p)) return;
    const b = s.ball;
    if (several) {
      // Fetch the nearest loose ball this runner is best placed for.
      for (const q of balls(s)) {
        if (q.has >= 0 || isShot(q)) continue;
        const at = meetAt(p, q);
        if (base.nearest(s, side, at, (j) => able(s, j) && !held(s, j)) === i)
          return base.toward(p, at.x, at.y, v);
      }
      return base.move(p, 0, 0, 0);
    }
    if (b.flight === 'pass' && b.recv === i) {
      const at = landing(b);
      if (at) return base.toward(p, at.x, at.y, speed);
    }
    if (attacking(s, side)) {
      const at = spread(s, i);
      if (at) return base.toward(p, at[0], at[1], v);
      return base.help(s, i);
    }
    if (
      o.chase !== false &&
      b.has < 0 &&
      (!b.flight || b.flight === 'rebound' || (b.span > 0 && !keepers))
    ) {
      const at = meetAt(p, b);
      if (base.nearest(s, side, at, (j) => able(s, j)) === i) {
        if (b.span > 0 && b.due < jumpFor / 2 && gap(p, b) < 60 * u && b.flight === 'rebound')
          jump(s, i);
        return base.toward(p, at.x, at.y, v);
      }
    }
    base.help(s, i);
    if (!random || b.has < 0 || sideOf(b.has) === side) return;
    const d = gap(p, s.p[b.has]);
    if (
      meter &&
      jumpFor &&
      rising(s, b.has) === Math.round(meter.peak * 0.43) &&
      d < 80 * u &&
      random.next() < 0.35
    )
      jump(s, i);
    else if (tHelp > 0 && d < tReach && b.safe === 0 && random.next() < tHelp / rate)
      tackle(s, i, random, h, b);
  };

  const KEEP = all + 2000;
  const scored = (s: S, g: SportSide, random: Random, h: PlayHooks<S>) => {
    if (h.goal?.(s, g, random) === true) return;
    score(s, 1 - g, 1, s.ball.flight === 'quick' ? 'quick' : 'goal');
  };
  const save = (s: S, g: SportSide, random: Random, pace: number, h: PlayHooks<S>) => {
    const b = s.ball;
    const z = b.z;
    const kind = keepers!.save(s, s.kit.k!, g, random, pace, b);
    ground(b);
    s.kit.used = 0;
    if (hold && s.kit.hold) hold.reset(s.kit.hold, g);
    if (h.saved?.(s, g, kind, random) === true) return;
    if (kind === 'rebound' && airO) {
      const v = Math.sqrt(b.vx * b.vx + b.vy * b.vy) || 1;
      const out = (150 + random.next() * 110) * u;
      b.z = Math.max(z, 20 * u);
      rebound(s, { x: b.x + (b.vx / v) * out, y: b.y + (b.vy / v) * out }, random);
      say(s, 'save', g);
    }
  };
  const touched = (s: S, i: number, b: PlayBall, random: Random, h: PlayHooks<S>) => {
    if (h.touch?.(s, i, b, random) === true) return;
    // A passer who shares the side can queue a shot for the receiver too.
    const from = b.flight === 'pass' && b.recv === i && b.by >= 0 ? seatOf(s, b.by) : -1;
    const called = from >= 0 && s.seats[from].queued;
    if (from >= 0) s.seats[from].queued = false;
    got(s, i, random, b, h);
    const k = seatOf(s, i);
    if (called && k >= 0 && b.has === i) s.seats[k].queued = true;
  };
  const reachOf = (s: S, i: number, b: PlayBall, h: PlayHooks<S>) => {
    const p = s.p[i];
    if (frozen(s, i) || (several && held(s, i))) return 0;
    if (h.reach) return h.reach(s, i, b);
    if (p.cool > 0 || p.out || (p.stun && tackleO)) return 0;
    if (i === b.recv) return reach.recv;
    if (!b.flight || b.flight === 'rebound') return reach.loose;
    if (sideOf(i) === b.side) return reach.mate;
    return b.flight === 'pass' ? reach.cut : reach.block;
  };

  const flyAir = (s: S, b: PlayBall, random: Random, h: PlayHooks<S>) => {
    const from = { x: b.x, y: b.y };
    const pace = Math.sqrt(b.vx * b.vx + b.vy * b.vy);
    const down = sky.step(b);
    if (b.span > 0 && b.due > 0) b.due--;
    if (keepers && s.kit.k && b === s.ball) {
      const hit = keepers.crossed(s.kit.k, b, from);
      if (hit)
        return hit.kind === 'save'
          ? save(s, hit.side, random, pace, h)
          : scored(s, hit.side, random, h);
    }
    if (flush && (b.x < f.line + br || b.x > f.width - f.line - br)) {
      if (Math.abs(b.y - f.mid) >= mouth) {
        b.x = clampTo(b.x, f.line + br, f.width - f.line - br);
        b.vx = roundTo(f.way(f.half(b.x)) * Math.abs(b.vx) * 0.6);
        if (b.bend) delete b.bend;
        if (b.flight !== 'rebound') base.drop(s, b);
        b.due = b.span = 0;
      }
    }
    const arrived = b.span > 0 && b.due === 0;
    if (b.flight === 'pass') {
      let i = -1;
      if (h.reach) i = nearestIn(s, b, from, h);
      else {
        // A lob leaves over the head of anyone pressing the passer.
        if (b.age > steps(0.12))
          for (const j of roster[1 - b.side]) {
            const q = s.p[j];
            if (q.cool > 0 || q.stun || q.out) continue;
            if (b.z <= (up(s, j) ? high1 : high0) && gapToLine(q, from, b) < reach.cut) i = j;
          }
        if (
          i < 0 &&
          b.recv >= 0 &&
          able(s, b.recv) &&
          b.z <= high1 &&
          gap(s.p[b.recv], b) < reach.recv
        )
          i = b.recv;
      }
      if (i >= 0) return touched(s, i, b, random, h);
    } else if (isShot(b)) {
      if (h.reach) {
        const i = nearestIn(s, b, from, h);
        if (i >= 0) return touched(s, i, b, random, h);
      } else if (blockR > 0)
        for (const j of roster[1 - b.side]) {
          const q = s.p[j];
          if (q.cool > 0 || q.stun || q.out) continue;
          const a = s.kit.air?.[j] ?? 0;
          const can =
            (a > 2 && a < jumpFor - 1 && b.z <= high1 * 1.25) || (blockLow > 0 && b.z <= blockLow);
          if (can && gapToLine(q, from, b) < blockR) {
            if (h.blocked?.(s, j, b, random) !== true) swat(s, j, random, b);
            return;
          }
        }
    } else if (!(b.flight === 'rebound' && b.vz > 0)) {
      const i = h.reach ? nearestIn(s, b, from, h) : catcher(s, b);
      if (i >= 0) return touched(s, i, b, random, h);
    }
    if (arrived) {
      if (h.arrive?.(s, b, random) === true) return;
      if (
        b.flight === 'pass' &&
        b.recv >= 0 &&
        able(s, b.recv) &&
        gap(s.p[b.recv], b) < reach.recv * 1.6
      )
        return touched(s, b.recv, b, random, h);
      b.due = b.span = 0;
      if (b.flight !== 'rebound') base.drop(s, b);
      else b.flight = '';
    }
    if (down && h.land?.(s, b, random) === true) return;
    if (walls) {
      if (b.x < br || b.x > f.width - br) b.vx = roundTo(-b.vx * 0.6);
      if (b.y < br || b.y > f.height - br) b.vy = roundTo(-b.vy * 0.6);
      f.fence(b, br);
    }
    h.flown?.(s, random);
  };
  const nearestIn = (s: S, b: PlayBall, from: SportSpot, h: PlayHooks<S>) => {
    let best = -1;
    let top = Infinity;
    for (let i = 0; i < all; i++) {
      const r = reachOf(s, i, b, h);
      if (!r) continue;
      const d = gapToLine(s.p[i], from, b);
      if (d < r && d < top) {
        top = d;
        best = i;
      }
    }
    return best;
  };
  const flyGround = (s: S, b: PlayBall, random: Random, h: PlayHooks<S>) => {
    const pace: number = Math.sqrt(b.vx * b.vx + b.vy * b.vy);
    const main = b === s.ball;
    const i = base.fly(s, {
      ball: b,
      reach: (j) => reachOf(s, j, b, h),
      meet(look, body: Body) {
        if (main && keepers && s.kit.k) keepers.meet(s.kit.k, b, look, body, KEEP);
        else if (main && mouth)
          for (const g of [0, 1])
            look.cross(
              f.at(g, Math.max(f.line, br + 1)),
              -f.way(g),
              f.mid - mouth,
              f.mid + mouth,
              KEEP + 2 + g,
            );
        h.meet?.(s, look, body);
      },
    });
    if (i >= KEEP) {
      const n = i - KEEP;
      return n < 2 ? save(s, n, random, pace, h) : scored(s, n - 2, random, h);
    }
    if (i >= all) return h.met?.(s, i, pace, random);
    if (i >= 0) return touched(s, i, b, random, h);
    if (b.flight && b.age > lasts) base.drop(s, b);
    if (main && keepers) {
      const g = keepers.stuck(b);
      if (g >= 0) return save(s, g, random, 0, h);
    }
    h.flown?.(s, random);
  };

  const score = (s: S, side: SportSide, points = 1, call = 'goal') => {
    base.score(s, side, points, call);
    s.ball.due = s.ball.span = 0;
    if (meter) for (const m of s.kit.meters!) meter.reset(m);
  };

  const tick: SportPlay<S>['tick'] = (s, inputs, random, h = {}) => {
    if (s.over) return;
    const pads = base.read(s, inputs);
    const kit = s.kit;
    const wasExtra = s.extra;
    const phase = clock.tick(s, h.busy ? h.busy(s) : balls(s).some(isShot));
    if (s.extra && !wasExtra && extraFor) kit.full = extraFor;
    if (phase === 'over') return;
    // Freezes wait out stoppages.
    if (phase === 'play' || !kit.ice) base.count(s);
    else {
      const kept = kit.ice.map((n, i) => (n > 0 ? s.p[i].stun : 0));
      base.count(s);
      kept.forEach((n, i) => {
        if (n) s.p[i].stun = n;
      });
    }
    if (kit.air) for (let i = 0; i < all; i++) if (kit.air[i] > 0) kit.air[i]--;
    if (phase !== 'play') {
      h.idle?.(s, phase, random);
      if (phase === 'ready') return;
      for (const p of s.p) if (!p.out) base.move(p, 0, 0, 0, 0.06);
      base.tidy(s);
      if (s.ball.has < 0 && (s.ball.z > 0 || s.ball.vz > 0)) {
        s.ball.vx = roundTo(s.ball.vx * 0.8);
        s.ball.vy = roundTo(s.ball.vy * 0.8);
        sky.step(s.ball);
        f.fence(s.ball, br);
      }
      if (phase === 'restart') {
        if (h.restart) {
          h.restart(s, random);
          if (s.phase === 'pause') clock.ready(s);
        } else restart(s, s.last >= 0 ? 1 - s.last : 0, random);
      }
      return;
    }
    if (kit.ice)
      for (let i = 0; i < all; i++)
        if (kit.ice[i] > 0 && !s.p[i].stun) {
          kit.ice[i] = 0;
          h.thaw?.(s, i, random);
        }
    const b0 = s.ball;
    const holding = h.holding ? h.holding(s) : b0.has >= 0 || b0.flight === 'pass';
    if (holding) kit.used++;
    if (hold && kit.hold && hold.tick(kit.hold, holding)) {
      if (h.expire) h.expire(s, random);
      else {
        const next = 1 - kit.hold.side;
        giveTo(s, next, random, 1);
        clock.say(s, 'clock', next, 1.2);
      }
      if (s.phase !== 'play' || s.over) return;
    }
    // A catch stays fresh while the shooter winds up.
    for (const b of balls(s)) if (b.has < 0 || !rising(s, b.has)) b.age++;
    for (let k = 0; k < s.seats.length; k++) {
      act(s, k, pads[k], random, h);
      if (s.phase !== 'play' || s.over) return;
    }
    for (let i = 0; i < all; i++)
      if (!s.p[i].out && !s.p[i].stun && seatOf(s, i) < 0 && h.help?.(s, i, random) !== true)
        help(s, i, random, h);
    base.separate(s);
    base.tidy(s);
    if (keepers && kit.k) keepers.guard(kit.k, s.ball);
    h.moved?.(s, random);
    if (s.phase !== 'play' || s.over) return;
    for (const b of balls(s)) {
      if (b.has >= 0) {
        carryBall(s, b);
        const won = base.contest(s, b);
        if (won && h.stole?.(s, won[0], won[1], won[2], random) !== true) {
          got(s, won[0], random, b, h);
          b.safe = safeSteal;
        }
      } else if (h.fly && b === s.ball) h.fly(s, random);
      else if (aloft(b)) flyAir(s, b, random, h);
      else flyGround(s, b, random, h);
      if (s.phase !== 'play' || s.over) return;
    }
    h.after?.(s, random);
  };

  const bot = <K extends SportSkill = PlaySkill>(c: PlayBotOptions<S, K> = {}) => {
    const skill = {} as Record<Strength, Partial<K>>;
    for (const k of ['easy', 'medium', 'hard'] as Strength[])
      skill[k] = { ...PLAY_SKILL[k], ...c.skill?.[k] } as unknown as Partial<K>;
    const hand = (s: S, h: SportHand<K>): PlayHand<K> => {
      const x = h as unknown as PlayHand<K>;
      if ((h as Partial<PlayHand<K>>).hold) return x;
      const t = s.seats[h.seat];
      x.hold = (on, press = false, b) => holdPad(t, on, press, b);
      x.time = () => {
        const m = s.kit.meters?.[h.seat];
        if (!meter || !m) return h.go(h.me.x, h.me.y, 0, 'main');
        return m.rise > 0 ? x.hold(meter.holds(m, s.luck[0], x.skill.err)) : x.hold(true, true);
      };
      return x;
    };
    return base.bot<K>({
      skill,
      canShoot:
        c.canShoot || o.canFire
          ? (s, h, q) =>
              (o.canFire?.(s, h.seat) ?? true) && (!c.canShoot || c.canShoot(s, hand(s, h), q))
          : undefined,
      worth:
        c.worth || o.mates || o.freeze !== undefined
          ? (s, h, i, d) =>
              frozen(s, i) || (o.mates && !o.mates(s, s.seats[h.seat].on, i))
                ? -1e6
                : c.worth
                  ? c.worth(s, hand(s, h), i, d)
                  : 0
          : undefined,
      drive: c.drive && ((s, h) => c.drive!(s, hand(s, h))),
      follow(s, h) {
        if (c.follow) return c.follow(s, hand(s, h));
        const b = s.ball;
        if (b.flight === 'rebound') return [b.lx, b.ly];
        return [f.at(1 - h.side, f.line + 200 * u), f.mid + s.luck[0] * 80 * u];
      },
      shoot(s, h0) {
        const h = hand(s, h0);
        if (c.shoot) return c.shoot(s, h);
        const m = s.kit.meters?.[h.seat];
        if (!meter || !m || instant(s, h.seat)) return h.go(h.me.x, h.me.y, 0, 'main');
        const set = meter.steady(m);
        const on = s.seats[h.seat].on;
        if (
          pressure(s, on) < (set > 0 ? 0.35 : 0.2) &&
          set < (h.smart ? h.skill.plant : h.skill.plant / 2)
        )
          return h.stay();
        return h.time();
      },
      first(s, h0) {
        const h = hand(s, h0);
        const own = c.first?.(s, h);
        if (own) return own;
        const t = s.seats[h.seat];
        const p = h.me;
        const b = s.ball;
        const [miss, , urge] = s.luck;
        const m = s.kit.meters?.[h.seat];
        if (b.has === t.on) {
          if (m && m.rise > 0) return h.time();
          const g = f.goal(h.side);
          const d = gap(p, g);
          const may = o.canFire?.(s, h.seat) ?? true;
          if (!may) return null;
          if (close > 0 && d < close && b.age > steps(0.07)) return h.time();
          if (hold && s.kit.hold && hold.seconds(s.kit.hold) < 2 && b.age > steps(0.1))
            return h.time();
          // Having planted, follow through.
          if (
            meter &&
            m &&
            m.still > 0 &&
            d < h.skill.range + 40 * u &&
            b.age > h.skill.think &&
            (!c.canShoot || c.canShoot(s, h, false))
          ) {
            const set = meter.steady(m);
            return pressure(s, t.on) < 0.35 && set < (h.smart ? h.skill.plant : h.skill.plant / 2)
              ? h.stay()
              : h.time();
          }
          return null;
        }
        if (b.flight === 'pass' && b.recv === t.on) {
          const shootNow =
            close > 0 &&
            b.age === steps(0.05) &&
            gap(p, f.goal(h.side)) < close + 30 * u &&
            urge < h.skill.smart * 0.6;
          return h.go(p.x, p.y, 0, shootNow ? 'main' : undefined);
        }
        if (o.spots && s.seats.length > 2 && attacking(s, h.side)) {
          const at = spread(s, t.on);
          if (at) return h.go(at[0], at[1]);
        }
        if (b.flight === 'rebound') {
          if (base.nearest(s, h.side, { x: b.lx, y: b.ly }, (i) => seatOf(s, i) >= 0) !== t.on)
            return null;
          const go =
            jumpFor > 0 &&
            b.due === Math.round(jumpFor * 0.6) &&
            gap(p, { x: b.lx, y: b.ly }) < 80 * u &&
            urge < h.skill.smart;
          return h.go(b.lx, b.ly, h.skill.speed, go ? 'main' : undefined);
        }
        if (b.has >= 0 && sideOf(b.has) !== h.side) {
          const q = s.p[b.has];
          const d = gap(p, q);
          const a = action(s, h.seat);
          if (
            a === 'block' &&
            meter &&
            d < 100 * u &&
            urge < h.skill.block &&
            rising(s, b.has) === Math.max(1, Math.round(meter.peak * 0.57 + miss * 8))
          )
            return h.go(q.x, q.y, h.skill.chase, 'main');
          if (
            a === 'tackle' &&
            d < tReach &&
            p.rest === 0 &&
            b.safe === 0 &&
            h.every(0.5) &&
            ((urge + b.age / 97) % 1 < h.skill.check || b.age > steps(5))
          )
            return h.go(q.x, q.y, h.skill.speed, 'main');
        }
        return null;
      },
    });
  };

  return {
    ...base,
    net: mouth,
    meter,
    holdClock: hold,
    arcs: sky,
    keepers,
    jumpFor,
    close,
    several,
    start(c, random) {
      const s = base.start(c, random) as unknown as S;
      s.ball = withZ(s.ball);
      const side = c.first ?? 0;
      const zeros = () => s.p.map(() => 0);
      const kit: PlayKit = { full: Math.max(0, s.clock), turns: [0, 0], used: 0 };
      s.kit = kit;
      if (!o.balls) kit.turns[side] = 1;
      if (meter) kit.meters = s.seats.map(() => meter.start());
      if (hold) kit.hold = hold.start(side);
      if (jumpFor) kit.air = zeros();
      if (o.freeze !== undefined) kit.ice = zeros();
      if (dribO) {
        kit.drive = [...zeros(), ...zeros()];
        if (aside) kit.hand = s.p.map(() => 1);
      }
      fresh(s, side);
      if (o.balls) place(s);
      else carryBall(s, s.ball);
      return s;
    },
    restart,
    tick,
    score,
    bot,
    glide: (more = []) =>
      base.glide([
        ...(airO ? ['ball.z'] : []),
        ...(several ? ['kit.more.*.x', 'kit.more.*.y', ...(airO ? ['kit.more.*.z'] : [])] : []),
        ...(keepers ? ['kit.k.*.x', 'kit.k.*.y'] : []),
        ...more,
      ]),
    attacking,
    newBall,
    take,
    pass: (s, to, pad, b = s.ball) => passTo(s, to, pad, b as PlayBall),
    send(s, x, y, v, flight, b = s.ball) {
      if (b.has >= 0) calm(s, b.has);
      base.send(s, x, y, v, flight, b);
      ground(b as PlayBall);
    },
    drop(s, b = s.ball) {
      if (b.has >= 0) calm(s, b.has);
      base.drop(s, b);
      (b as PlayBall).due = (b as PlayBall).span = 0;
    },
    hold: (s, b = s.ball) => carryBall(s, b as PlayBall),
    pickMate,
    help: (s, i) => help(s, i),
    balls,
    held,
    focus,
    award: (s, side, points = 1, call = 'goal') => scoreOn(clock, s, side, points, call),
    freeze,
    thaw,
    frozen,
    meterOf: (s, seat) => s.kit.meters?.[seat],
    zone,
    instant: (s, seat) => instant(s, seat),
    pressure,
    dribble,
    tackle,
    action,
    face,
    loft,
    lob,
    rebound,
    swat,
    landing,
    left: (b) => (b.span > 0 ? b.due / b.span : 0),
    meetAt,
    jump,
    lift,
    catcher,
    strike,
    nextUp,
    giveTo,
    spread,
    run,
  };
}
