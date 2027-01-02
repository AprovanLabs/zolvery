import {
  clampTo,
  drawLuck,
  gapBetween as gap,
  gapToLine,
  type Pad,
  type PlayHooks,
  type PlayState,
  type Point,
  type Random,
  type Runner,
  roundTo,
  type Seat,
  type SportSide,
  type SportSpot,
  type SquadStart,
  sportPlay,
  squadLeaders,
} from 'zolvery';

export const W = 1080;
export const H = 580;
export const CX = W / 2;
export const MID = H / 2;
/** Depth of each scoring area behind a try line. */
export const LINE = 90;
/** Distance from a side's own end to the line it scores over. */
export const TRY = W - LINE;
export const SIZE = 20;
export const R = 11;
export const RUN = 235;
export const RATE = 60;
const DT = 1 / RATE;
const PASS = 640;
/** Tackles a side gets before handing the ball over. */
export const TACKLES = 4;
/** Seconds a side may keep the ball. */
export const DRIVE = 25;
/** How far defenders drop back after a tackle. */
export const RETREAT = 170;
/** How near the try line the carrier can dive over it. */
export const DIVE = 95;
/** Steps before the next sidestep. */
export const REST = 180;
export const GOAL = 3;
/** Runners on each side. */
export const SIDE = 3;
const TOUCH = SIZE * 2 + 7;
const LUNGE = SIZE * 2 + 18;
const EDGE = 45;

export const secondsFor = (goal: number) => (goal <= 2 ? 90 : goal <= 3 ? 120 : 180);

export interface State extends PlayState {
  /** Tackles made on the side with the ball. */
  tackles: number;
  /** Steps left while play is set again after a tackle or a turnover. */
  set: number;
  /** How far up the field the defense must stay while play is set. */
  gate: number;
  /** Where the latest tackle was made. */
  mark: SportSpot;
  /** Whether the ball is being rolled back after a tackle. */
  roll: boolean;
  /** Steps the passer held the ball before the latest pass. */
  held: number;
  /** The furthest up the field a pass in flight may go. */
  top: number;
  /** The way across the field the latest pass went. */
  flow: number;
  /** Whether the carrier is diving for the line. */
  dive: boolean;
  /** The runner the latest call is about. */
  who: number;
}

export const sport = sportPlay<State>({
  court: { width: W, height: H, line: LINE },
  size: SIDE,
  rate: RATE,
  radius: SIZE,
  speed: RUN,
  grip: 0.28,
  ball: { r: R, ahead: 22 },
  pass: { speed: PASS, lead: 0.6, steer: true },
  dash: { speed: 520, time: 0.2, rest: REST / RATE, tired: 0.5 },
  steal: false,
  hold: DRIVE,
  mates: (s, from, to): boolean => behind(s, to, from),
  canFire: (s) => s.set === 0,
  safe: { take: 0.25, start: 0.8 },
  switching: { auto: false },
  ready: 0.7,
  pause: 1.6,
  overtime: 45,
  lineup: (_, att) =>
    att
      ? [
          [430, 0],
          [395, 160],
          [375, -160],
        ]
      : [
          [CX - 70, 0],
          [CX - 70, -160],
          [CX - 70, 160],
        ],
});
export const { way, at, depth } = sport.court;

/** Distance left to the try line `side` attacks. */
export const toLine = (side: SportSide, p: SportSpot) => TRY - depth(side, p.x);
/** The runner with the ball or about to catch it. */
export const leader = (s: State) => (s.ball.has >= 0 ? s.ball.has : s.ball.recv);

function say(s: State, call: string, side: SportSide, who: number, seconds = 0.9) {
  sport.clock.say(s, call, side, seconds);
  s.who = who;
}

// Possession

function fresh(s: State) {
  s.tackles = 0;
  s.set = 0;
  s.roll = false;
  s.dive = false;
  s.flow = 0;
}

/** Whether runner `i` stands level with or behind the carrier. */
export function behind(s: State, i: number, from = s.ball.has): boolean {
  if (from < 0 || i === from || i < 0 || i >= s.p.length) return false;
  const side = sport.sideOf(from);
  return sport.sideOf(i) === side && !s.p[i].out && (s.p[i].x - s.p[from].x) * way(side) <= 8;
}

/** How much open grass lies ahead of runner `i`. */
export function room(s: State, i: number) {
  const p = s.p[i];
  const side = sport.sideOf(i);
  const w = way(side);
  let most = Math.min(320, toLine(side, p) + 60);
  for (const j of sport.members(1 - side)) {
    const q = s.p[j];
    const ahead = (q.x - p.x) * w;
    if (ahead < -30) continue;
    const across = Math.abs(q.y - p.y);
    // A defender wide of the runner has further to come.
    const cost = Math.max(0, ahead) * 0.75 + across * 1.25 + (q.stun ? 80 : 0);
    if (cost < most) most = cost;
  }
  return most;
}

/** The teammate the carrier would pass to, or -1. */
export function choose(s: State, push: Point = [0, 0], point?: Point, was = -1) {
  const b = s.ball;
  if (b.has < 0) return -1;
  const p = s.p[b.has];
  const side = sport.sideOf(b.has);
  let best = -1;
  let top = -Infinity;
  for (const i of sport.members(side)) {
    if (!behind(s, i)) continue;
    const q = s.p[i];
    const d = gap(p, q) || 1;
    const clear = sport.lane(s, side, p, q);
    let v = Math.min(260, room(s, i)) * 0.8 - d * 0.45 - Math.max(0, d - 300) * 0.8;
    v += Math.min(80, clear) - (clear < 30 ? 250 : 0);
    v += (q.x - p.x) * way(side) * 0.3;
    // Keep the ball moving along the line.
    if (s.flow && (q.y - p.y) * s.flow > 0) v += 60;
    if (s.seats[sport.seatOf(s, i)]?.ask) v += 500;
    if (point) v -= gap({ x: point[0], y: point[1] }, q) * 2;
    else if (Math.abs(push[1]) > 0.3) v += ((q.y - p.y) / d) * push[1] * 320;
    if (i === was) v += 35;
    if (v > top) {
      top = v;
      best = i;
    }
  }
  return best;
}

function aimFor(s: State) {
  const k = sport.seatOf(s, s.ball.has);
  if (k >= 0) s.seats[k].to = choose(s, [0, 0], undefined, s.seats[k].to);
}

function take(s: State, i: number, random: Random) {
  sport.stun(s.p[i], 0);
  sport.take(s, i, random);
  s.dive = false;
  aimFor(s);
}

function lineUp(s: State) {
  fresh(s);
  s.mark = { x: s.ball.x, y: s.ball.y };
  aimFor(s);
}

export function start(goal: number, random: Random, seats = 2, squad?: SquadStart): State {
  const s: State = {
    ...sport.start({ goal, seconds: secondsFor(goal), sides: seats, squad }, random),
    tackles: 0,
    set: 0,
    gate: 0,
    mark: { x: CX, y: MID },
    roll: false,
    held: 0,
    top: 0,
    flow: 0,
    dive: false,
    who: -1,
  };
  lineUp(s);
  return s;
}

/** Holds the defense back from `from` while play is set again. */
function setPlay(s: State, side: SportSide, from: SportSpot, seconds: number) {
  s.mark = { x: Math.round(from.x), y: Math.round(from.y) };
  s.gate = Math.round(Math.min(TRY - 10, depth(side, from.x) + RETREAT));
  s.set = sport.steps(seconds);
}

/** Gives the ball to the other side where play stopped. */
function turnOver(s: State, side: SportSide, i: number, call: string, random: Random) {
  const b = s.ball;
  // Seats sharing a side take turns starting with the ball.
  if (squadLeaders(s, side).length > 1) i = sport.nextUp(s, side);
  const from = { x: b.has >= 0 ? s.p[b.has].x : b.x, y: b.has >= 0 ? s.p[b.has].y : b.y };
  fresh(s);
  // Keep the restart out of the scoring areas.
  const p = s.p[i];
  p.x = at(side, clampTo(depth(side, from.x) + 60, 460, TRY - 280));
  p.y = clampTo(from.y, 80, H - 80);
  p.vx = p.vy = 0;
  sport.giveTo(s, side, random, 0, i);
  aimFor(s);
  setPlay(s, side, p, 0.9);
  say(s, call, side, i, 1.3);
}

function pass(s: State, to: number, pad?: Pad) {
  const b = s.ball;
  const from = b.has;
  const p = s.p[from];
  const side = b.side;
  p.dash = 0;
  s.dive = false;
  // A pass flicked on at once draws nobody.
  s.held = Math.min(99, b.age);
  // A defender drawn in close is wrong-footed by the pass.
  const drawn = s.set === 0 && b.age >= 10 ? threat(s, from, 140) : -1;
  if (drawn >= 0 && gapToLine(s.p[drawn], p, s.p[to]) > 30) sport.stun(s.p[drawn], 0.45);
  sport.pass(s, to, pad);
  s.top = roundTo(depth(side, p.x));
  s.flow = s.p[to].y > p.y ? 1 : -1;
  b.x = p.x;
  b.y = p.y;
  const spot = sport.lead(p, s.p[to], PASS);
  spot.x = at(side, Math.min(s.top, depth(side, spot.x)));
  const d = gap(b, spot) || 1;
  b.vx = roundTo(((spot.x - b.x) / d) * PASS);
  b.vy = roundTo(((spot.y - b.y) / d) * PASS);
}

function tackle(s: State, by: number, random: Random) {
  const b = s.ball;
  const from = b.has;
  const c = s.p[from];
  const side = b.side;
  s.tackles++;
  s.p[by].dash = 0;
  s.p[by].hit = 0;
  if (s.tackles >= TACKLES) return turnOver(s, 1 - side, by, 'over', random);

  // The nearest teammate picks the ball up behind the mark.
  const mark = { x: c.x, y: c.y };
  const spot = { x: at(side, Math.max(SIZE, depth(side, c.x) - 35)), y: c.y };
  const to = sport.nearest(s, side, spot, (i) => i !== from);
  s.dive = false;
  sport.pass(s, to);
  sport.stun(c, 0.6);
  for (const t of s.seats) t.queued = false;
  b.x = spot.x;
  b.y = spot.y;
  b.vx = b.vy = 0;
  s.roll = true;
  s.flow = 0;
  s.top = depth(side, spot.x);
  s.luck = drawLuck(random);
  setPlay(s, side, mark, 0.75);
  say(s, s.tackles === TACKLES - 1 ? 'last' : 'tackle', 1 - side, from, 0.8);
}

// Moves

/** The defender nearest in front of the carrier, or -1. */
export function threat(s: State, i: number, within = 200) {
  const p = s.p[i];
  const side = sport.sideOf(i);
  let best = -1;
  let near = within;
  for (const j of sport.members(1 - side)) {
    const q = s.p[j];
    if (q.stun || (q.x - p.x) * way(side) < -25) continue;
    const d = gap(p, q);
    if (d < near) {
      near = d;
      best = j;
    }
  }
  return best;
}

/** Which way across the field a sidestep should go. */
export function stepWay(s: State, i: number, lean = 0) {
  const p = s.p[i];
  if (p.y < 110) return 1;
  if (p.y > H - 110) return -1;
  if (Math.abs(lean) > 0.3) return Math.sign(lean);
  const side = sport.sideOf(i);
  let best = p.y < MID ? 1 : -1;
  let top = -Infinity;
  for (const k of [-1, 1]) {
    const spot = { x: p.x + way(side) * 60, y: p.y + k * 100 };
    const v =
      sport.space(s, side, spot) + sport.lane(s, side, spot, { x: at(side, TRY), y: spot.y });
    if (v > top) {
      top = v;
      best = k;
    }
  }
  return best;
}

export const canDive = (s: State) => s.ball.has >= 0 && toLine(s.ball.side, s.p[s.ball.has]) < DIVE;

/** Sidesteps, or dives for the line. */
function burst(s: State, dx: number, dy: number) {
  const b = s.ball;
  const i = b.has;
  const p = s.p[i];
  const side = b.side;
  const w = way(side);
  if (p.dash > 0 || s.set > 0) return;
  if (canDive(s)) {
    p.rest = 0;
    sport.dash(p, w, clampTo(dy, -0.5, 0.5) * 0.6);
    p.dash = 16;
    s.dive = true;
    return;
  }
  const k = stepWay(s, i, dy);
  const fwd = dx * w < -0.5 ? -0.2 : 0.45;
  if (!sport.dash(p, w * fwd, k)) return;
  p.fx = roundTo(w * 0.6);
  p.fy = roundTo(k * 0.8);
  b.safe = Math.max(b.safe, p.dash + 4);
  // The whole side waits for the next one.
  for (const m of sport.members(side)) s.p[m].rest = p.rest;
  // A defender caught close, or already lunging, is left behind.
  const j = sport.nearest(s, 1 - side, p, (n) => !s.p[n].stun);
  if (j < 0) return;
  const q = s.p[j];
  const d = gap(p, q);
  if (d < 100 || (q.dash > 0 && d < 160)) {
    sport.stun(q, q.dash > 0 ? 0.7 : 0.5);
    say(s, 'beat', side, i);
  }
}

function run(s: State, dx: number, dy: number) {
  const p = s.p[s.ball.has];
  if (sport.dashing(p)) return;
  s.dive = false;
  if (s.set > 0) return sport.move(p, 0, 0, 0, 0.3);
  const w = way(s.ball.side);
  // Running backward is slower.
  // Catching a well-timed pass at speed gives a short burst.
  const burstK = s.ball.fed && s.held >= 10 && s.ball.age < 40 ? 1.12 : 1;
  sport.move(p, dx, dy, RUN * (dx * w < -0.3 ? 0.75 : 0.97 * burstK));
}

// Team shape

const byY = (s: State) => (m: number, n: number) => s.p[m].y - s.p[n].y || m - n;

/** Where runner `i` supports the attack: spread across the field and behind the ball. */
export function support(s: State, i: number): Point {
  const side = sport.sideOf(i);
  const leadI = leader(s);
  const lead = s.roll ? { x: s.ball.x, y: s.ball.y, vx: 0 } : s.p[leadI];
  const others = sport
    .members(side)
    .filter((j) => j !== leadI)
    .sort(byY(s));
  const k = others.indexOf(i);
  // Split the width on both sides of the carrier among the others.
  const mates = others.length;
  const above = clampTo(Math.round(((lead.y - EDGE) / (H - 2 * EDGE)) * mates), 0, mates);
  const up = k < above;
  const n = up ? above : mates - above;
  const slot = up ? above - k : k - above + 1;
  const span = up ? lead.y - EDGE : H - EDGE - lead.y;
  const off = Math.min(165, Math.max(70, span / n)) * slot;
  const y = clampTo(lead.y + (up ? -off : off), EDGE, H - EDGE);
  const back = 30 + Math.abs(y - lead.y) * 0.16;
  const d = depth(side, lead.x) + Math.max(0, lead.vx * way(side)) * 0.3 - back;
  return [at(side, clampTo(d, SIZE + 5, TRY - 15)), y];
}

/** How well placed defender `j` is to stop the carrier. Lower is better. */
function cost(s: State, j: number, c: SportSpot) {
  const q = s.p[j];
  const behindIt = (c.x - q.x) * way(s.ball.side);
  return gap(q, c) + (behindIt > 10 ? 80 + behindIt : 0) + (q.stun ? 120 : 0);
}

/** The defender best placed to make the tackle. */
export function closer(s: State) {
  const c = s.p[leader(s)];
  let best = -1;
  let low = Infinity;
  for (const j of sport.members(1 - s.ball.side)) {
    const v = cost(s, j, c);
    if (v < low) {
      low = v;
      best = j;
    }
  }
  return best;
}

/** Defenders take a moment to read a pass. */
export const reading = (s: State) => s.ball.has < 0 || (s.ball.fed && s.ball.age < 12);

/** Where defender `i` stands in the line. */
export function guard(s: State, i: number): Point {
  const side = sport.sideOf(i);
  const att = 1 - side;
  const leadI = leader(s);
  const c = s.p[leadI];
  const p = s.p[i];
  const mine = sport.members(side);
  const mark = sport.assign(s, mine, sport.members(att))[mine.indexOf(i)];
  const q = s.p[mark];
  const front = depth(att, s.roll ? s.mark.x : c.x);

  if (s.set > 0) return [at(att, s.gate + 10), q.y + (MID - q.y) * 0.08];

  const on = closer(s);
  const d = gap(p, c);
  const ahead = depth(att, p.x) - front;
  const lead = clampTo(d / 500, 0.05, 0.4);
  const meet: Point = [c.x + c.vx * lead, c.y + c.vy * lead];
  const left = toLine(att, c);
  if (!reading(s)) {
    if (on === i) {
      // A steered defender nearby is left to make the tackle.
      if (sport.seatOf(s, i) < 0 && left > 260)
        for (const t of s.seats)
          if (t.side === side && !s.p[t.on].stun && cost(s, t.on, c) < cost(s, i, c) + 50)
            return [at(att, Math.min(TRY - 5, front + 80)), c.y + (p.y - c.y) * 0.5];
      if (d < 220 || ahead < 50 || s.ball.age > 60 || left < 240) return meet;
      return [at(att, Math.min(TRY - 5, front + 90)), meet[1]];
    }
    if (d < 80) return meet;
  }
  // Hold a flat line, shading toward the ball. A pass after drawing a
  // defender pushes the line back. One flicked on at once doesn't.
  const give = clampTo((s.held - 5) * 7, 0, 105);
  const line = Math.min(
    TRY - 5,
    ahead > 20 ? Math.min(front + 105, Math.max(front + ahead, front + give)) : front + 105,
  );
  const y = q.y + (c.y - q.y) * 0.25;
  return [at(att, line), clampTo(y, EDGE, H - EDGE)];
}

/** Where a computer carrier runs. */
export function drive(s: State, i: number, lean = 0, smart = true): Point {
  const p = s.p[i];
  const side = sport.sideOf(i);
  const w = way(side);
  let best: Point = [p.x + w * 200, p.y];
  let top = -Infinity;
  const reach = Math.min(smart ? 220 : 150, toLine(side, p) + 30);
  for (const k of [-1.2, -0.6, -0.25, 0, 0.25, 0.6, 1.2]) {
    const n = Math.sqrt(1 + k * k);
    const to = { x: p.x + (w * reach) / n, y: p.y + (k * reach) / n };
    if (to.y < EDGE - 10 || to.y > H - EDGE + 10) continue;
    let clear = 160;
    for (const j of sport.members(1 - side)) {
      const q = s.p[j];
      if ((q.x - p.x) * w < -30) continue;
      clear = Math.min(clear, gapToLine(q, p, to) + (q.stun ? 60 : 0));
    }
    const v = clear * 1.6 - Math.abs(k) * 45 + k * lean * (smart ? 15 : 70);
    if (v > top) {
      top = v;
      best = [to.x, to.y];
    }
  }
  return best;
}

/** What a computer carrier does now: a pass, a burst, or a run. */
export interface Plan {
  to: number;
  burst: boolean;
  x: number;
  y: number;
}

export function plan(s: State, think: number, smart: boolean, dodge: number, share: number): Plan {
  const b = s.ball;
  const i = b.has;
  const p = s.p[i];
  const side = b.side;
  const [lean, , urge] = s.luck;
  const willing = (urge * 7.31) % 1 < share;
  const out: Plan = { to: -1, burst: false, x: p.x, y: p.y };
  if (s.set > 0) return out;
  const j = threat(s, i, 170);
  const d = j < 0 ? 999 : gap(p, s.p[j]);
  const left = toLine(side, p);

  if (left < DIVE - 8 && b.age > 3 && (d < 160 || smart)) {
    out.burst = true;
    return out;
  }
  if (b.age >= think / 2)
    for (const t of s.seats)
      if (t.ask && t.side === side && behind(s, t.on) && sport.lane(s, side, p, s.p[t.on]) > 25) {
        out.to = t.on;
        return out;
      }
  const stepping = p.rest === 0 && urge < dodge && b.age > 8;
  if (!stepping && willing && p.dash === 0 && left > DIVE && b.age >= 10 + think * 0.3) {
    const last = s.tackles === TACKLES - 1;
    if (d < (last ? 125 : 105) || b.age > 150) {
      const to = choose(s);
      if (to >= 0 && sport.lane(s, side, p, s.p[to]) > (smart ? 35 : 25)) {
        out.to = to;
        return out;
      }
    }
  }
  if (stepping && d < 98) {
    out.burst = true;
    out.y = p.y + stepWay(s, i);
    out.x = p.x + way(side) * 40;
    return out;
  }
  [out.x, out.y] = drive(s, i, lean, smart);
  return out;
}

function toward(p: Runner, x: number, y: number, v: number) {
  const dx = x - p.x;
  const dy = y - p.y;
  const d = Math.sqrt(dx * dx + dy * dy);
  if (d < 3) return sport.move(p, 0, 0, 0);
  const k = Math.min(1, d / 30) / d;
  sport.move(p, dx * k, dy * k, v);
}

function help(s: State, i: number) {
  const p = s.p[i];
  const b = s.ball;
  const side = sport.sideOf(i);
  if (b.has === i) {
    const m = plan(s, 24, s.luck[1] < 0.75, 0.3, 0.75);
    if (m.to >= 0) return pass(s, m.to);
    if (m.burst) burst(s, 0, Math.sign(m.y - p.y));
    const dx = m.x - p.x;
    const dy = m.y - p.y;
    const d = Math.sqrt(dx * dx + dy * dy);
    return d < 3 ? run(s, 0, 0) : run(s, (dx / d) * 0.92, (dy / d) * 0.92);
  }
  if (b.recv === i) {
    if (s.roll) return toward(p, b.x, b.y, RUN * 1.2);
    return sport.move(p, way(side), 0, RUN * 0.7);
  }
  if (side === b.side) {
    const [x, y] = support(s, i);
    // Hurry back behind the ball.
    const ahead = (p.x - x) * way(side) > 30;
    return toward(p, x, y, RUN * (ahead ? 1.15 : 1.05));
  }
  const [x, y] = guard(s, i);
  if (s.set > 0) return toward(p, x, y, RUN * 1.4);
  const chasing = b.has >= 0 && closer(s) === i;
  const back = (s.p[leader(s)].x - p.x) * way(b.side) > 10;
  toward(p, x, y, RUN * (reading(s) ? 0.55 : back ? 0.85 : chasing ? 0.92 : 0.75));
}

// Controls

/** What the main button does for `seat`. */
export function action(s: State, seat: Seat) {
  const t = s.seats[seat];
  const b = s.ball;
  if (b.has === t.on) return canDive(s) ? 'Dive' : 'Dodge';
  if (b.side === t.side) {
    if (b.recv === t.on) return toLine(t.side, s.p[t.on]) < DIVE ? 'Dive' : 'Dodge';
    return 'Dash';
  }
  return 'Tackle';
}

function lunge(s: State, i: number, dx: number, dy: number) {
  const p = s.p[i];
  if (s.set > 0 || p.rest > 0) return;
  const c = s.p[leader(s)];
  const d = gap(p, c) || 1;
  if (d < 170 || (!dx && !dy)) {
    const lead = Math.min(0.2, d / 600);
    sport.dash(p, c.x + c.vx * lead - p.x, c.y + c.vy * lead - p.y);
  } else sport.dash(p, dx, dy);
}

function fly(s: State, random: Random) {
  const b = s.ball;
  const side = b.side;
  const q = s.p[b.recv];
  const d = gap(b, q) || 1;
  if (s.roll) {
    // The ball waits behind the mark, then comes to hand.
    if (b.age > 18) {
      const v = Math.min(d, 420 * DT);
      b.x = roundTo(b.x + ((q.x - b.x) / d) * v);
      b.y = roundTo(b.y + ((q.y - b.y) / d) * v);
    }
    if ((b.age > 18 && d < 26) || b.age > 70) {
      s.roll = false;
      take(s, b.recv, random);
      b.fed = false;
      b.safe = 20;
    }
    return;
  }
  const v = Math.min(d, PASS * DT);
  const from = { x: b.x, y: b.y };
  b.vx = roundTo(((q.x - b.x) / d) * PASS);
  b.vy = roundTo(((q.y - b.y) / d) * PASS);
  b.x = roundTo(b.x + ((q.x - b.x) / d) * v);
  b.y = roundTo(b.y + ((q.y - b.y) / d) * v);
  if (depth(side, b.x) > s.top) b.x = at(side, s.top);
  if (b.age > 3 && s.set === 0)
    for (const j of sport.members(1 - side)) {
      const f = s.p[j];
      if (f.stun || f.cool > 0) continue;
      if (gapToLine(f, from, b) < (sport.seatOf(s, j) >= 0 ? 24 : 17)) {
        fresh(s);
        take(s, j, random);
        b.safe = 45;
        say(s, 'pick', 1 - side, j, 1.2);
        return;
      }
    }
  if (gap(b, q) < 30 || b.age > 75) {
    take(s, b.recv, random);
    b.safe = clampTo(s.held - 6, 0, b.safe);
  }
}

function score(s: State) {
  const b = s.ball;
  const side = b.side;
  const i = b.has;
  const p = s.p[i];
  s.who = i;
  sport.score(s, side, 1, s.dive ? 'dive' : 'try');
  b.x = roundTo(clampTo(p.x + way(side) * 26, R, W - R));
  b.y = p.y;
  s.dive = false;
  s.set = 0;
  for (const q of s.p) q.dash = 0;
}

function settle(s: State, random: Random) {
  const b = s.ball;
  const side = b.side;
  if (b.has >= 0 && toLine(side, s.p[b.has]) <= 0) return score(s);
  if (b.recv >= 0 && !s.roll) {
    // Receivers stay behind the pass.
    const q = s.p[b.recv];
    if (depth(side, q.x) > s.top) {
      q.x = at(side, s.top);
      if (q.vx * way(side) > 0) q.vx = 0;
    }
  }
  if (s.set > 0) {
    s.set--;
    if (s.roll && s.set < 8) s.set = 8;
    for (const j of sport.members(1 - side)) {
      const q = s.p[j];
      const short = s.gate - depth(side, q.x);
      if (short <= 0) continue;
      q.dash = 0;
      q.x = roundTo(q.x + way(side) * Math.min(short, 420 * DT));
      if (q.vx * way(side) < 0) q.vx = 0;
    }
    return;
  }
  if (b.has < 0 || b.safe > 0) return;
  const c = s.p[b.has];
  for (const j of sport.members(1 - side)) {
    const q = s.p[j];
    if (q.stun || q.cool > 0) continue;
    const reach = q.dash > 0 ? LUNGE : s.dive ? SIZE * 2 : TOUCH;
    if (gap(q, c) < reach) return tackle(s, j, random);
  }
}

const hooks: PlayHooks<State> = {
  busy: (s) => s.dive || (s.ball.flight === 'pass' && !s.roll),
  holding: (s) => s.set === 0,
  expire(s, random) {
    const next = 1 - s.ball.side;
    turnOver(s, next, sport.nearest(s, next, s.ball), 'clock', random);
  },
  restart(s, random) {
    sport.restart(s, 1 - s.last, random);
    lineUp(s);
  },
  near: (s) => s.p[leader(s)],
  target(s, seat, dir, point) {
    const t = s.seats[seat];
    const back = point && (point[0] - s.p[t.on].x) * way(t.side) < 20 ? point : undefined;
    return choose(s, dir, back, t.to);
  },
  pass(s, seat, pad) {
    const t = s.seats[seat];
    if (t.to >= 0) {
      pass(s, t.to, pad);
      return true;
    }
    if (s.set === 0) say(s, 'back', t.side, t.on);
    return false;
  },
  fire(s, seat, _, pad) {
    const [dx, dy] = sport.push(s, seat, pad);
    burst(s, dx, dy);
    run(s, dx, dy);
  },
  carry(s, _, __, [dx, dy]) {
    run(s, dx, dy);
    return true;
  },
  alt(s, seat, _, [dx, dy]) {
    const t = s.seats[seat];
    if (s.ball.side === t.side) {
      t.ask = sport.steps(1.2);
      return true;
    }
    if (!sport.crowded(s, t.side)) return false;
    lunge(s, t.on, dx, dy);
    return true;
  },
  defend(s, seat, _, [dx, dy]) {
    const t = s.seats[seat];
    if (s.ball.side !== t.side) lunge(s, t.on, dx, dy);
    else if (s.set === 0) sport.run(s, t.on, dx || dy ? [dx, dy] : [way(t.side), 0]);
    return true;
  },
  walk(s, seat, _, [dx, dy]) {
    const t = s.seats[seat];
    const b = s.ball;
    if (b.recv !== t.on) return false;
    const p = s.p[t.on];
    if (s.roll) {
      t.queued = false;
      toward(p, b.x, b.y, RUN * 1.3);
      return true;
    }
    // Run on through the catch.
    if (dx || dy) return false;
    sport.move(p, way(t.side), 0, RUN * 0.7);
    return true;
  },
  help(s, i) {
    help(s, i);
    return true;
  },
  moved: settle,
  fly,
};

export function step(s: State, inputs: readonly unknown[], random: Random) {
  sport.tick(s, inputs, random, hooks);
}
