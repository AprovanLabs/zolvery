import {
  clampTo,
  type FreeState,
  freeForAll,
  gapBetween as gap,
  gapToLine,
  type Pad,
  type Pickups,
  type Point,
  pickupField,
  type Random,
  type ReturnThrow,
  returnFlight,
  roundTo,
  type SportSpot,
} from 'zolvery';
import { ARENAS, CX, clear, field, type Ground, ground, H, MID, SIZE, shove, W } from './arenas';

export const RATE = 60;
export const RUN = 270;
export const DASH = 11;
export const DASH_SPEED = 620;
/** How near a dashing player's path must pass a rival to bonk them. */
export const ZIP = 32;
/** Furthest a rival may be for a dash to reach them. */
export const ZIP_FAR = Math.round((DASH * DASH_SPEED) / RATE) + 16;
/** Steps the streak of a dash lingers once it ends. */
export const STREAK = 12;
/** Steps before a player can dash again. */
export const REST = 120;
/** Steps a catch takes off that wait. */
export const CAUGHT = 60;
export const RANGE = 400;
export const THROW = 600;
/** How near a spinner's middle must come to a player's. */
export const HIT = 24;
/** Furthest a rival may be for a throw to aim at them. */
export const REACH = 480;
/** How near a rival must be to swat them. */
export const SWAT = 82;
/** Steps a swat stays out, and steps to recover from one that missed. */
export const SWING = 16;
export const WHIFF = 18;
/** Steps ahead that an incoming spinner turns Throw into Swat. */
export const GUARD = 15;
/** Steps of wind-up before a throw leaves the hand. */
export const WIND = 9;
/** Steps after a catch in which a throw flies faster. */
export const QUICK = 24;
/** Throws a power-up lasts. */
export const USES = 3;
export const BURST_R = 115;
/** Steps a burst winds up, and steps its puff lingers. */
export const FUSE = 24;
export const AFTER = 20;
/** Steps before the brambles creep in, and steps they take to close. */
export const CALM = 16 * RATE;
export const CREEP = 12 * RATE;
/** Steps a player lasts in the brambles. */
export const PRICK = 60;
export const NOTE = 54;

/** Points that win and seconds on the clock, by the length chosen. */
export const LENGTHS: Record<string, [number, number]> = {
  short: [6, 100],
  usual: [10, 150],
  long: [14, 210],
};
const lengthOf = (length: string) =>
  length === 'short' || length === 'long' ? LENGTHS[length] : LENGTHS.usual;

export const TRIO = 0;
export const GIANT = 1;
export const SEEKER = 2;
export const BURST = 3;
export const BUBBLE = 4;
export const POWERS = ['Trio', 'Giant', 'Seeker', 'Burst', 'Bubble'];

/** Things that just happened, for sounds and notes. */
export const EV = {
  none: 0,
  throw: 1,
  quick: 2,
  catch: 3,
  recall: 4,
  swat: 5,
  block: 6,
  clash: 7,
  hedge: 8,
  bonk: 9,
  pop: 10,
  gift: 11,
  burst: 12,
  zip: 13,
  bump: 14,
};

export interface Spinner extends ReturnThrow {
  /** Whose it is. */
  o: number;
  /** The power-up it flies with, or -1. */
  k: number;
  /** The rival it was aimed at, or -1. */
  at: number;
  /** Chance for computer players, drawn at the throw. */
  l: number;
}

export interface Hand {
  /** The power-up held, or -1, and the throws it has left. */
  k: number;
  u: number;
  /** 1 while a bubble holds. */
  b: number;
  /** Steps left of a swat, then below 0 while recovering. */
  w: number;
  /** Steps left of a wind-up. */
  a: number;
  /** Steps left for a quick throw. */
  q: number;
  /** Steps spent in the brambles. */
  z: number;
  /** Steps since this player was bonked, up to 99. */
  d: number;
  /** What this player did on this step. */
  e: number;
  /** Steps since this player caught their spinner, up to 200. */
  c: number;
  /** Chance for computer players, drawn at each catch. */
  l: number;
  /** The streak of the latest dash: where it began, where it ended, and steps left to show it. */
  m?: [number, number, number, number, number];
  /** The way a dash went through this player, when one bonked them. */
  g?: [number, number];
}

export interface State extends FreeState {
  /** The arena in play, and the one chosen or -1 for a mix. */
  map: number;
  pick: number;
  /** Steps the match clock started with. */
  full: number;
  h: Hand[];
  /** One spinner per player, then spares for Trio. */
  f: Spinner[];
  gifts: Pickups;
  /** Bursts: x, y, owner, and steps left, below 0 once it has gone off. */
  boom: [number, number, number, number][];
  /** The latest note: [player, event, steps left, detail]. */
  note: [number, number, number, number];
}

export const OVERTIME = 40;

export const sport = freeForAll<State>({
  court: field,
  rate: RATE,
  radius: SIZE,
  speed: RUN,
  grip: 0.3,
  dash: { speed: DASH_SPEED, time: DASH / RATE, rest: REST / RATE },
  ready: 1,
  pause: 1.8,
  overtime: OVERTIME,
});

export const flight = returnFlight({
  rate: RATE,
  speed: THROW,
  range: RANGE,
  slow: 0.4,
  hang: 0.2,
  back: 560,
  gather: 0.35,
  turn: 0.12,
  catch: 32,
});

export const gifts = pickupField({
  kinds: POWERS.length,
  rate: RATE,
  most: 2,
  first: 1.5,
  every: 4,
  reach: 40,
});

const roll = (r: Random) => Math.floor(r.next() * 1000);
/** A number from 0 to 1 that stays put for one `luck` and `salt`. */
export const chance = (luck: number, salt: number) =>
  ((((luck * 7919 + salt * 104729) % 9973) * 31) % 1000) / 1000;

const newHand = (r: Random): Hand => ({
  k: -1,
  u: 0,
  b: 0,
  w: 0,
  a: 0,
  q: 0,
  z: 0,
  d: 99,
  e: 0,
  c: 0,
  l: roll(r),
});
const newSpinner = (o: number, at: SportSpot): Spinner => ({
  ...flight.make(at),
  o,
  k: -1,
  at: -1,
  l: 0,
});

export const groundOf = (s: State): Ground => ground(s.map);
export const armed = (s: State, i: number) => s.f[i].leg === 0;
export const hitOf = (b: Spinner) => (b.k === GIANT ? HIT + 20 : HIT);

function lineUp(s: State, r: Random) {
  if (s.round > 0 && s.pick < 0) s.map = (s.map + 1 + r.int(0, ARENAS.length - 2)) % ARENAS.length;
  const g = groundOf(s);
  const n = s.p.length;
  // Everyone moves along one place each round.
  const spots = s.p.map((_, i) => g.starts[(i + s.round) % n]);
  sport.lineUp(s, spots);
  s.h = s.p.map(() => newHand(r));
  s.f.forEach((b, i) => {
    flight.hold(b, s.p[i] ?? s.p[0]);
    b.k = b.at = -1;
    if (i >= n) b.o = -1;
  });
  gifts.reset(s.gifts);
  s.boom = [];
  s.note = [-1, 0, 0, 0];
}

export function start(length: string, arena: string, seats: number, r: Random): State {
  const pick = ARENAS.findIndex((a) => a.id === arena);
  const [goal, seconds] = lengthOf(length);
  const base = sport.start({ goal, seconds, seats }, r);
  const s: State = {
    ...base,
    map: pick >= 0 ? pick : r.int(0, ARENAS.length - 1),
    pick,
    full: base.clock,
    h: [],
    f: [],
    gifts: gifts.start(),
    boom: [],
    note: [-1, 0, 0, 0],
  };
  for (let i = 0; i < seats + 4; i++) s.f.push(newSpinner(i < seats ? i : -1, s.p[0]));
  lineUp(s, r);
  return s;
}

/** How far in from the edges the brambles reach, across and down. */
export function creep(s: State): Point {
  const k = clampTo((s.rt - CALM) / CREEP, 0, 1);
  return [k * (CX - 70), k * (MID - 70)];
}

export function inBrambles(s: State, p: SportSpot, room = 0) {
  if (s.rt <= CALM - (room ? 90 : 0)) return false;
  const [x, y] = creep(s);
  return p.x < x + room || p.x > W - x - room || p.y < y + room || p.y > H - y - room;
}

/** Steps until spinner `b` reaches `p`, or -1 when it misses by more than `room`. */
export function arrival(b: Spinner, p: SportSpot, room = hitOf(b) + 8) {
  if (!b.leg) return -1;
  const v2 = b.vx * b.vx + b.vy * b.vy;
  const dx = p.x - b.x;
  const dy = p.y - b.y;
  const hit = hitOf(b);
  if (dx * dx + dy * dy < (hit + 14) * (hit + 14)) return 0;
  if (v2 < 2500) return -1;
  const t = (dx * b.vx + dy * b.vy) / v2;
  if (t < 0) return -1;
  const ex = dx - b.vx * t;
  const ey = dy - b.vy * t;
  const e2 = ex * ex + ey * ey;
  if (e2 > room * room) return -1;
  const back = Math.sqrt(Math.max(0, hit * hit - e2) / v2);
  return Math.max(0, (t - back) * RATE);
}

/** The rival spinner that reaches player `i` soonest. */
export function threat(s: State, i: number, more = 8) {
  let ball: Spinner | null = null;
  let soon = Infinity;
  for (const b of s.f) {
    if (!live(b) || b.o === i) continue;
    const n = arrival(b, s.p[i], hitOf(b) + more);
    if (n >= 0 && n < soon) {
      soon = n;
      ball = b;
    }
  }
  return ball ? { ball, soon } : null;
}

/** Whether player `i` has a shot at rival `j`. */
export function sees(s: State, i: number, j: number) {
  return s.h[i].k === GIANT || clear(groundOf(s), s.p[i], s.p[j], 8);
}

export const closeBy = (s: State, i: number) =>
  sport.nearest(
    s,
    i,
    s.p[i],
    (j) => gap(s.p[i], s.p[j]) < SWAT && clear(groundOf(s), s.p[i], s.p[j], 0),
  );

/** A rival dashing at player `i`, or -1. */
export function incoming(s: State, i: number) {
  const p = s.p[i];
  for (const n of sport.foes(s, i)) {
    const o = s.p[n];
    if (o.dash <= 0) continue;
    const e = gap(p, o) || 1;
    const v = Math.sqrt(o.vx * o.vx + o.vy * o.vy) || 1;
    if (e < ZIP_FAR + 20 && ((p.x - o.x) * o.vx + (p.y - o.y) * o.vy) / (e * v) > 0.8) return n;
  }
  return -1;
}

/** The rival a dash by player `i` along `push` would go for, or -1. */
export function dashTarget(s: State, i: number, push: Point) {
  const p = s.p[i];
  let [dx, dy] = push;
  let m = Math.sqrt(dx * dx + dy * dy);
  if (m < 0.2) {
    dx = p.fx;
    dy = p.fy;
    m = 1;
  }
  let best = -1;
  let top = 0.9;
  for (const j of sport.foes(s, i)) {
    const q = s.p[j];
    const d = gap(p, q) || 1;
    if (d > ZIP_FAR) continue;
    const c = ((q.x - p.x) * dx + (q.y - p.y) * dy) / (d * m);
    if (c > top && clear(groundOf(s), p, q, 0)) {
      top = c;
      best = j;
    }
  }
  return best;
}

/** What the main button does for player `i` now. */
export function action(s: State, i: number): 'Throw' | 'Swat' | 'Recall' {
  if (s.p[i].out) return 'Throw';
  if (!armed(s, i)) return 'Recall';
  if (s.h[i].a > 0) return 'Throw';
  if (closeBy(s, i) >= 0) return 'Swat';
  if (incoming(s, i) >= 0) return 'Swat';
  const t = threat(s, i, 16);
  return t && t.soon <= GUARD && t.ball.k !== GIANT ? 'Swat' : 'Throw';
}

function tell(s: State, i: number, e: number, detail = 0) {
  s.note = [i, e, NOTE, detail];
}

function did(s: State, i: number, e: number) {
  // The weightiest thing done in a step is the one heard.
  if (e > s.h[i].e) s.h[i].e = e;
}

function aimFor(s: State, i: number, pad: Pad, push: Point) {
  const t = s.seats[i];
  const ok = (j: number) => sees(s, i, j);
  const point: Point | undefined = pad.pointing ? [pad.x, pad.y] : undefined;
  // A mouse leads the way it points, so lean on distance there.
  t.to = sport.aim(s, i, {
    push: point ? [push[0] * 0.5, push[1] * 0.5] : push,
    was: t.to,
    far: REACH,
    ok,
  });
}

function launch(s: State, i: number, r: Random) {
  const p = s.p[i];
  const h = s.h[i];
  const to = s.seats[i].to;
  const quick = h.q > 0;
  const speed = (quick ? 1.25 : 1) * (h.k === GIANT ? 0.85 : 1);
  let dx = p.fx;
  let dy = p.fy;
  let range = 1;
  if (to >= 0) {
    const q = s.p[to];
    const d = gap(p, q) || 1;
    let spot: SportSpot = sport.lead(p, q, d / flight.time(d, speed), 0.5);
    if (h.k !== GIANT && !clear(groundOf(s), p, spot, 8)) spot = q;
    dx = spot.x - p.x;
    dy = spot.y - p.y;
    // Fly a little past the target, so the way back crosses them too.
    range = clampTo((d + 90) / RANGE, 0.6, 1.2);
  }
  const m = Math.sqrt(dx * dx + dy * dy) || 1;
  dx /= m;
  dy /= m;
  p.fx = dx;
  p.fy = dy;
  p.hit = 0;
  const b = s.f[i];
  const l = roll(r);
  const send = (f: Spinner, ux: number, uy: number) => {
    flight.launch(f, p, ux, uy, { range, speed });
    f.o = i;
    f.k = h.k;
    f.at = to;
    f.l = l;
  };
  send(b, dx, dy);
  if (h.k === TRIO) {
    for (const side of [-1, 1]) {
      const f = s.f.find((x, n) => n >= s.p.length && x.leg === 0);
      if (!f) break;
      const c = 0.94;
      const sn = 0.342 * side;
      send(f, dx * c - dy * sn, dx * sn + dy * c);
    }
  }
  h.q = 0;
  if (h.k >= 0 && --h.u <= 0) {
    h.k = -1;
    h.u = 0;
  }
  s.seats[i].to = -1;
  did(s, i, quick ? EV.quick : EV.throw);
}

type Hits = [victim: number, by: number, zip?: [number, number]][];

function swat(s: State, i: number, hits: Hits) {
  const p = s.p[i];
  s.h[i].w = SWING;
  p.hit = 0;
  did(s, i, EV.swat);
  const j = closeBy(s, i);
  if (j >= 0) {
    const q = s.p[j];
    const d = gap(p, q) || 1;
    p.fx = (q.x - p.x) / d;
    p.fy = (q.y - p.y) / d;
  }
  sweep(s, i, hits);
}

/** Everything a swat under way reaches. */
function sweep(s: State, i: number, hits: Hits) {
  const p = s.p[i];
  const h = s.h[i];
  let landed = false;
  for (const b of s.f) {
    if (!b.leg || b.o === i || b.k === GIANT) continue;
    if (gap(p, b) > SWAT) continue;
    if (!live(b)) continue;
    knockAway(s, b);
    landed = true;
    did(s, i, EV.block);
    tell(s, i, EV.block);
  }
  // A dash under way does the bonking itself.
  for (const j of p.dash > 0 ? [] : sport.foes(s, i)) {
    const q = s.p[j];
    if (gap(p, q) > SWAT + 6 || q.dash > 0 || !clear(groundOf(s), p, q, 0)) continue;
    hits.push([j, i]);
    landed = true;
  }
  if (landed) {
    h.w = 0;
    p.cool = 10;
  }
}

/** Sends a spinner home harmless. */
function knockAway(s: State, b: Spinner) {
  const home = s.p[b.o];
  if (b.leg === 3) b.leg = 2;
  flight.recall(b, home);
  b.vx = -b.vx * 0.6;
  b.vy = -b.vy * 0.6;
  b.k = -2;
}

/** Whether a spinner in flight can bonk. */
export const live = (b: Spinner) => b.leg > 0 && b.k !== -2;

function startDash(s: State, i: number, push: Point) {
  const p = s.p[i];
  if (p.rest > 0 || p.out) return;
  const j = dashTarget(s, i, push);
  let [dx, dy] = push;
  if (j >= 0) {
    const to = sport.lead(p, s.p[j], DASH_SPEED, 0.5);
    dx = to.x - p.x;
    dy = to.y - p.y;
  }
  if (!sport.dash(p, dx, dy)) return;
  const h = s.h[i];
  if (h.w < 0) h.w = 0;
  p.fx = p.vx / DASH_SPEED;
  p.fy = p.vy / DASH_SPEED;
  const x = Math.round(p.x);
  const y = Math.round(p.y);
  h.m = [x, y, x, y, DASH + STREAK];
}

/** Stops a dash and sends the player back from rival `j`. */
function bounce(s: State, i: number, j: number) {
  const p = s.p[i];
  const q = s.p[j];
  const d = gap(p, q) || 1;
  p.dash = 0;
  p.vx = ((p.x - q.x) / d) * 600;
  p.vy = ((p.y - q.y) / d) * 600;
  const m = s.h[i].m;
  if (m) s.h[i].m = [m[0], m[1], Math.round(p.x), Math.round(p.y), STREAK];
  did(s, i, EV.bump);
}

/** Rivals a dash runs through on its way from `from`. */
function zip(s: State, i: number, from: SportSpot, hits: Hits) {
  const p = s.p[i];
  const v = Math.sqrt(p.vx * p.vx + p.vy * p.vy) || 1;
  const ux = p.vx / v;
  const uy = p.vy / v;
  const tip = { x: p.x + ux * 12, y: p.y + uy * 12 };
  for (const j of sport.foes(s, i)) {
    const q = s.p[j];
    if ((q.x - from.x) * ux + (q.y - from.y) * uy < 0) continue;
    if (gapToLine(q, from, tip) > ZIP || !clear(groundOf(s), p, q, 0)) continue;
    const o = s.h[j];
    if (q.dash > 0) {
      bounce(s, i, j);
      bounce(s, j, i);
      tell(s, i, EV.bump);
      return;
    }
    if (o.w > 0) {
      bounce(s, i, j);
      o.w = 0;
      q.cool = 10;
      s.h[i].w = -WHIFF;
      did(s, j, EV.block);
      tell(s, j, EV.block);
      return;
    }
    if (hits.some((x) => x[0] === j)) continue;
    hits.push([j, i, [roundTo(ux), roundTo(uy)]]);
    if (o.b) {
      bounce(s, i, j);
      return;
    }
    did(s, i, EV.zip);
    // Carry on through, clear of the burst.
    p.dash = Math.max(p.dash, 5);
    const m = s.h[i].m;
    if (m) m[4] = p.dash + STREAK;
  }
}

function act(s: State, i: number, pad: Pad, r: Random, hits: Hits) {
  const p = s.p[i];
  const h = s.h[i];
  if (p.out) return;
  if (h.q > 0 && h.a === 0) h.q--;
  if (h.c < 200) h.c++;
  if (h.w > 0) {
    sweep(s, i, hits);
    if (h.w > 0 && --h.w === 0) h.w = -WHIFF;
  } else if (h.w < 0) h.w++;

  const push = sport.push(s, i, pad);
  const facing = [p.fx, p.fy];
  const from = { x: p.x, y: p.y };
  if (sport.dashing(p)) {
    // The last step of a dash still counts as dashing for what it meets.
    p.dash++;
    zip(s, i, from, hits);
    if (p.dash > 0 && --p.dash === 0 && h.m) {
      h.m[2] = Math.round(p.x);
      h.m[3] = Math.round(p.y);
    }
  } else sport.move(p, push[0], push[1], h.w < 0 ? RUN * 0.6 : RUN);

  if (h.a > 0) {
    const t = s.seats[i];
    if (t.to >= 0 && (s.p[t.to].out || !sees(s, i, t.to))) aimFor(s, i, pad, push);
    if (t.to < 0) [p.fx, p.fy] = facing;
    if (--h.a === 0) launch(s, i, r);
  } else if (armed(s, i)) {
    aimFor(s, i, pad, push);
    if (pad.pressed && h.w === 0 && p.cool === 0) {
      if (action(s, i) === 'Swat') swat(s, i, hits);
      else {
        h.a = h.q > 0 ? 4 : WIND;
        const m = Math.sqrt(push[0] * push[0] + push[1] * push[1]);
        if (m > 0.2) {
          p.fx = push[0] / m;
          p.fy = push[1] / m;
        }
      }
    }
  } else if (pad.pressed) {
    let any = false;
    for (const b of s.f)
      if (b.o === i && (b.leg === 2 || (b.leg === 1 && b.n >= 6))) {
        any = flight.recall(b, p, 1.45) || any;
        fuse(s, b);
      }
    if (any) did(s, i, EV.recall);
  }
}

function fuse(s: State, b: Spinner) {
  if (b.k !== BURST) return;
  s.boom.push([Math.round(b.x), Math.round(b.y), b.o, FUSE]);
  b.k = -1;
}

function fly(s: State, n: number, r: Random, hits: Hits) {
  const b = s.f[n];
  if (!b.leg) return;
  const p = s.p[b.o];
  const spare = n >= s.p.length;
  const from = { x: b.x, y: b.y };
  const g = groundOf(s);
  const target = b.k === SEEKER && b.at >= 0 && !s.p[b.at].out ? s.p[b.at] : null;
  const was = b.leg;
  let end = flight.step(b, p, target, 0.07);

  if (was === 1) {
    const spot = { x: b.x, y: b.y };
    field.fence(spot, 10);
    const edge = spot.x !== b.x || spot.y !== b.y;
    const hedge = b.k !== GIANT && shove(g, spot, 8);
    if (edge || hedge) {
      b.x = roundTo(spot.x, 1);
      b.y = roundTo(spot.y, 1);
      flight.recall(b, p);
      b.vx = roundTo(-b.vx * 0.5, 0);
      b.vy = roundTo(-b.vy * 0.5, 0);
      end = 'turned';
      did(s, b.o, EV.hedge);
    }
  }
  if (end === 'turned') fuse(s, b);
  if (b.leg === 3 && b.n > 150) {
    flight.hold(b, p);
    end = 'caught';
  }

  if (end !== 'caught' && live(b)) {
    for (let j = 0; j < s.p.length; j++) {
      const q = s.p[j];
      if (j === b.o || q.out || q.dash > 0) continue;
      if (gapToLine(q, from, b) > hitOf(b)) continue;
      if (s.h[j].w > 0 && b.k !== GIANT) {
        knockAway(s, b);
        s.h[j].w = 0;
        q.cool = 10;
        did(s, j, EV.block);
        tell(s, j, EV.block);
        break;
      }
      hits.push([j, b.o]);
      if (b.k === GIANT) continue;
      if (spare) {
        flight.hold(b, p);
        b.o = -1;
        return;
      }
      knockAway(s, b);
      break;
    }
  }

  if (end === 'caught') {
    b.k = b.at = -1;
    if (spare) {
      b.o = -1;
      return;
    }
    const h = s.h[b.o];
    h.q = QUICK;
    h.c = 0;
    h.l = roll(r);
    p.rest = Math.max(0, p.rest - CAUGHT);
    did(s, b.o, EV.catch);
  }
}

function clash(s: State) {
  for (let a = 0; a < s.f.length; a++) {
    const x = s.f[a];
    if (!live(x)) continue;
    for (let c = a + 1; c < s.f.length; c++) {
      const y = s.f[c];
      if (!live(y) || y.o === x.o || gap(x, y) > (hitOf(x) + hitOf(y)) * 0.36) continue;
      if (x.k === GIANT && y.k === GIANT) continue;
      if (x.k !== GIANT) knockAway(s, x);
      if (y.k !== GIANT) knockAway(s, y);
      did(s, x.o, EV.clash);
      did(s, y.o, EV.clash);
      if (!live(x)) break;
    }
  }
}

function bonk(s: State, i: number, by: number, way?: [number, number]) {
  sport.knock(s, i, by);
  const h = s.h[i];
  delete h.m;
  h.d = 0;
  h.w = h.q = h.z = h.a = 0;
  h.k = -1;
  h.u = 0;
  h.e = EV.bonk;
  s.f.forEach((b, n) => {
    if (b.o !== i) return;
    flight.hold(b, s.p[i]);
    b.k = b.at = -1;
    if (n >= s.p.length) b.o = -1;
  });
  if (way) h.g = way;
  tell(s, i, way ? EV.zip : EV.bonk, by);
}

function land(s: State, hits: Hits) {
  const done: number[] = [];
  for (const [i, by, way] of hits) {
    if (done.includes(i) || s.p[i].out) continue;
    done.push(i);
    const h = s.h[i];
    if (h.b && by >= 0) {
      h.b = 0;
      did(s, i, EV.pop);
      tell(s, i, EV.pop);
      continue;
    }
    bonk(s, i, by, way);
  }
}

export function step(s: State, inputs: readonly unknown[], r: Random) {
  const pads = sport.read(s, inputs);
  const phase = sport.tick(s);
  for (const h of s.h) {
    h.e = 0;
    if (h.d < 99) h.d++;
    if (h.m && --h.m[4] <= 0) delete h.m;
  }
  if (s.note[2] > 0 && --s.note[2] === 0) s.note = [-1, 0, 0, 0];
  if (phase === 'restart') return lineUp(s, r);
  if (phase === 'pause') {
    for (const boom of s.boom) boom[3]--;
    s.boom = s.boom.filter((boom) => boom[3] > -AFTER);
  }
  if (phase !== 'play') return;
  if (s.rt === CALM) sport.clock.say(s, 'creep', -1, 1.6);

  const hits: Hits = [];
  // Dashes begun together meet each other.
  pads.forEach((pad, i) => {
    if (pad.alt) startDash(s, i, sport.push(s, i, pad));
  });
  for (let i = 0; i < s.p.length; i++) act(s, i, pads[i], r, hits);
  sport.separate(s);
  const g = groundOf(s);
  for (const p of s.p) if (!p.out) shove(g, p);
  sport.tidy(s);

  for (let n = 0; n < s.f.length; n++) fly(s, n, r, hits);
  clash(s);

  for (const boom of s.boom) {
    if (--boom[3] !== 0) continue;
    const at = { x: boom[0], y: boom[1] };
    did(s, boom[2], EV.burst);
    for (const j of sport.foes(s, boom[2]))
      if (s.p[j].dash === 0 && gap(at, s.p[j]) < BURST_R + 8) hits.push([j, boom[2]]);
  }
  s.boom = s.boom.filter((boom) => boom[3] > -AFTER);

  for (let i = 0; i < s.p.length; i++) {
    const p = s.p[i];
    const h = s.h[i];
    if (p.out) continue;
    if (inBrambles(s, p)) {
      if (++h.z >= PRICK) hits.push([i, -1]);
    } else if (h.z > 0) h.z = Math.max(0, h.z - 2);
  }
  land(s, hits);

  gifts.tick(s.gifts, s.rt > CALM ? g.gifts.filter((q) => !inBrambles(s, q, 60)) : g.gifts, r);
  for (const a of s.gifts.at) if (a.k >= 0 && inBrambles(s, a)) a.k = -1;
  for (let i = 0; i < s.p.length; i++) {
    if (s.p[i].out) continue;
    const n = gifts.near(s.gifts, s.p[i]);
    if (n < 0) continue;
    const k = gifts.take(s.gifts, n);
    const h = s.h[i];
    if (k === BUBBLE) h.b = 1;
    else {
      h.k = k;
      h.u = USES;
    }
    did(s, i, EV.gift);
    tell(s, i, EV.gift, k);
  }

  if (sport.settle(s, s.rt > CALM + CREEP + PRICK * 2)) {
    s.boom = s.boom.filter((b) => b[3] <= 0);
    s.p.forEach((p, i) => {
      const m = s.h[i].m;
      if (p.dash > 0 && m) s.h[i].m = [m[0], m[1], Math.round(p.x), Math.round(p.y), STREAK];
      p.dash = 0;
    });
  }
}
