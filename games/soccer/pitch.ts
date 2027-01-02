import {
  clampTo,
  gapBetween as gap,
  type PlayHooks,
  type PlayState,
  type Random,
  type SportSide,
  type SportSpot,
  type SquadStart,
  sportPlay,
} from 'zolvery';

export const W = 1040;
export const H = 600;
export const CX = W / 2;
export const MID = H / 2;
/** Distance of each goal line from the end. The end walls run along it. */
export const LINE = 50;
export const DEEP = 44;
/** Half the width of a goal. */
export const MOUTH = 92;
export const R = 11;
export const SIZE = 21;
/** Depth and half width of the box in front of each goal. */
export const BOX = 210;
export const BOX_HALF = 175;
/** Inside this distance from goal one press finishes. */
export const CLOSE = 135;
/** Beyond this a shot is a long one. */
export const FAR = 380;
const RUN = 265;
const PASS = 780;

export const GOAL = 5;
export const ATTACK = 20;
export const secondsFor = (goal: number) => (goal <= 3 ? 90 : goal <= GOAL ? 150 : 200);

export type State = PlayState;

/** Whether `p` stands in the box `side` attacks. */
export function inBox(side: SportSide, p: SportSpot) {
  const d = side ? p.x : W - p.x;
  return d < LINE + BOX && Math.abs(p.y - MID) < BOX_HALF;
}

export const sport = sportPlay<State>({
  court: {
    width: W,
    height: H,
    line: LINE,
    tight: true,
    blocks: [
      { from: 0, to: LINE + SIZE, half: H },
      { from: 0, to: LINE + 62, half: MOUTH + SIZE },
    ],
  },
  size: 3,
  squad: { extra: 'Each side also has a computer keeper.' },
  radius: SIZE,
  speed: RUN,
  carry: 0.95,
  grip: 0.26,
  ball: { r: R, ahead: 32, drag: 1.1 },
  pass: { speed: PASS, lead: 0.6, far: 560 },
  quick: 50 / 60,
  reach: { cut: 21 },
  dash: { speed: RUN * 1.6, time: 14 / 60, rest: 2.5 },
  safe: { take: 40 / 60, start: 1.5 },
  switching: { margin: 120 },
  ready: 0.8,
  pause: 1.5,
  overtime: 45,
  meter: { close: CLOSE, range: [CLOSE, FAR + 40] },
  instant(s, seat, queued): boolean {
    const t = s.seats[seat];
    const p = s.p[t.on];
    if (queued && s.ball.fed && inBox(t.side, p)) return true;
    return gap(p, sport.court.goal(t.side)) < CLOSE;
  },
  dribble: { aside: 8 },
  tackle: { help: 0.3 },
  air: { high: [40, 80], reach: [36, 52], block: 32, hang: 0.85, bounce: 0.45 },
  hold: { seconds: ATTACK, again: 10 },
  keepers: {
    mouth: MOUTH,
    deep: DEEP,
    flush: true,
    reach: 40,
    out: 36,
    speed: 170,
    dive: 340,
    lag: [0.03, 0.18],
    clear: 0.3,
    inset: 26,
    shot: 800,
    fast: 1050,
  },
  spots: {
    from: 0.42,
    at: [
      [LINE + 270, 0],
      [LINE + 190, -185],
      [LINE + 190, 185],
      [LINE + 95, -150],
      [LINE + 95, 150],
    ],
  },
  lineup: (_, attacking) =>
    attacking
      ? [
          [CX - 40, 0],
          [CX - 130, -170],
          [CX - 130, 170],
        ]
      : [
          [CX - 190, 0],
          [CX - 230, -165],
          [CX - 230, 165],
        ],
  shape: { wide: 175, ahead: [160, 60], range: [240, W - LINE - 110], sag: 0.25, most: 600 },
});
export const { way, at, depth } = sport.court;
export const toGoal = (side: SportSide, p: SportSpot) => gap(p, sport.court.goal(side));
export const isShot = (s: State) =>
  s.ball.flight === 'shot' || s.ball.flight === 'quick' || s.ball.flight === 'volley';

const say = (s: State, call: string, side: SportSide) => sport.clock.say(s, call, side, 0.9);

/** How well a shot from `far` tends to go, from 0 to 1. */
export function odds(far: number) {
  if (far < CLOSE) return 0.8;
  return clampTo(0.7 - (far - CLOSE) * 0.0018, 0.05, 0.7);
}

const HOOKS: PlayHooks<State> = {
  pass(s, seat, pad) {
    const t = s.seats[seat];
    const to = s.p[t.to];
    if (!to) return true;
    const from = s.p[t.on];
    const d = gap(from, to);
    // Crosses and long balls travel through the air.
    const cross = inBox(t.side, to) && Math.abs(from.y - MID) > 130 && d > 160;
    if (!cross && d < 430) return false;
    const spot = sport.lead(s.ball, to, 640, 0.5);
    sport.court.keep(spot, SIZE, t.side);
    sport.lob(s, t.to, { at: spot, pad, time: Math.max(0.6, d / 560), from: 10, z: 24 });
    return true;
  },
  fire(s, seat, release, _, random, queued) {
    const t = s.seats[seat];
    const p = s.p[t.on];
    const far = toGoal(t.side, p);
    const c = sport.pressure(s, t.on);
    const fresh = sport.quick(s);
    const m = sport.meterOf(s, seat)!;
    if (!release) {
      m.rel = 2;
      if (queued && s.ball.fed) {
        sport.strike(s, random, {
          quality: clampTo(0.9 - c * 0.5, 0.3, 1),
          quick: true,
          flight: 'volley',
          z: 30,
        });
        return;
      }
      const quality = clampTo(0.8 - c * 0.5 + (fresh ? 0.15 : 0), 0.15, 1);
      sport.strike(s, random, { quality, quick: false, flight: 'shot', z: 10 });
      return;
    }
    const long = clampTo((far - FAR + 60) / 300, 0, 0.6);
    const quality = clampTo(
      0.2 + release.quality * 0.85 - c * 0.25 - long + (fresh ? 0.1 : 0),
      0,
      1,
    );
    const aim = s.kit.aim ?? MID;
    // A perfect strike bends in toward the post.
    const bend = release.perfect && far > 180 ? (aim < MID ? 1 : -1) * way(t.side) * 10 : 0;
    sport.strike(s, random, {
      quality,
      quick: release.perfect,
      flight: release.perfect ? 'quick' : 'shot',
      z: release.timing > 0 ? 40 : 18,
      curve: bend || undefined,
    });
    if (release.perfect) s.kit.k![1 - t.side].lag += sport.steps(0.05);
  },
  touch(s, i, b) {
    if (b.flight === 'pass' && b.by >= 0 && b.side !== sport.sideOf(i))
      say(s, 'steal', sport.sideOf(i));
  },
  cut(s, i, _, tripped) {
    if (tripped) say(s, 'trip', sport.sideOf(i));
  },
  goal(s, g) {
    const b = s.ball;
    const f = b.flight;
    // The net catches the ball.
    b.x = at(g, LINE - DEEP + R + 8);
    b.y = clampTo(b.y, MID - MOUTH + R + 6, MID + MOUTH - R - 6);
    b.vx = b.vy = b.z = b.vz = 0;
    sport.score(s, 1 - g, 1, f === 'volley' || f === 'quick' ? f : 'goal');
    return true;
  },
  saved(s, g, kind, random) {
    if (kind !== 'rebound') return false;
    const b = s.ball;
    const out = 140 + random.next() * 110;
    const lean = clampTo((b.vy / 300) * 0.9 + (random.next() - 0.5) * 0.8, -1.2, 1.2);
    b.z = 30;
    sport.rebound(s, { x: at(g, LINE + out), y: MID + lean * 150 }, random, { z: 30 });
    say(s, 'save', g);
    return true;
  },
  help(s, i) {
    const b = s.ball;
    if (!isShot(s) || b.by === i) return false;
    // Wait for a rebound while a shot travels.
    const side = sport.sideOf(i);
    const g = sport.court.goal(b.side);
    const back = b.side === side ? 170 : 140;
    const off = ((i % 3) - 1) * 110;
    sport.toward(s.p[i], g.x - way(b.side) * back, MID + off, RUN * 0.85);
    return true;
  },
  flown(s, random) {
    const b = s.ball;
    // A ball nobody reaches for a while goes back to a keeper.
    if (!b.flight && b.age > sport.steps(6)) {
      const g = sport.court.half(b.x);
      sport.giveTo(s, g, random, 0.8);
    }
  },
};

export function start(goal: number, random: Random, seats = 2, squad?: SquadStart): State {
  return sport.start({ goal, seconds: secondsFor(goal), sides: seats, squad }, random);
}

export const step = (s: State, inputs: readonly unknown[], random: Random) =>
  sport.tick(s, inputs, random, HOOKS);
