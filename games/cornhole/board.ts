// Cornhole. Bags 0 to 3 belong to seat 0 and 4 to 7 to seat 1. On the board,
// y runs from the raised back edge at 0 to the front edge at L.
import {
  arena,
  checkShot,
  type Point,
  type Replays,
  refuse,
  remember,
  replays,
  type Shot,
  type ShotPlay,
  type Spots,
  toShot,
} from 'zolvery';
import { type Arc, type Tossed, tosser } from './toss';

export const W = 260;
export const L = 480;
export const R = 29;
export const HOLE: Point = [W / 2, 105];
/** The hole as drawn. */
export const MOUTH = 34;
export const EACH = 4;
const MOST_ROUNDS = 10;
/** Where bags leave the hand. */
export const HAND: Point = [W / 2, L + 560];

const BOARD = arena({
  width: W,
  height: L,
  radius: R,
  reach: 700,
  glide: 1.2,
  bounce: 0.5,
  edges: 'open',
  holes: [
    { at: HOLE, r: 26, limit: 0.17 },
    { at: HOLE, r: 12, limit: 0.21 },
  ],
});
export const TOSSER = tosser(BOARD, 1500);

export type Style = 'slide' | 'lob';

/** How far a throw of each style carries from the hand to where it would stop. */
const STYLES: Record<Style, { arc: Arc; near: number; far: number; grow: number; most: number }> = {
  slide: {
    arc: { time: 0.75, lift: 90, slide: 70, shove: 160, follow: 0.5, catch: 0 },
    near: 560 + 20,
    far: 560 + 680,
    grow: 0.3,
    most: 560 + 200,
  },
  lob: {
    arc: { time: 1, lift: 90, slide: 24, shove: 100, follow: 0.2, catch: 27 },
    near: 560 - 30,
    far: 560 + 550,
    grow: 0,
    most: 9999,
  },
};

export interface Throw extends Shot {
  /** A high throw that clears bags in the way and barely slides. */
  lob?: boolean;
}

export const styleOf = (t: Throw): Style => (t.lob ? 'lob' : 'slide');

const carryOf = (t: Throw) => {
  const s = STYLES[styleOf(t)];
  return s.near + ((s.far - s.near) * t.power) / 1000;
};

/** The arc of a throw. Harder slides run on farther. */
export function arcOf(t: Throw): Arc {
  const s = STYLES[styleOf(t)];
  const carry = carryOf(t);
  const slide = Math.max(s.arc.slide + (carry - s.near) * s.grow, carry - s.most);
  return { ...s.arc, slide, shove: Math.max(slide, s.arc.shove) };
}

function along(t: Throw, d: number): Point {
  const len = Math.sqrt(t.x * t.x + t.y * t.y) || 1;
  return [HAND[0] + (t.x / len) * d, HAND[1] + (t.y / len) * d];
}

/** Where a throw comes down. */
export const landing = (t: Throw): Point => along(t, carryOf(t) - arcOf(t).slide);

/** How far past its mark a throw of each style would run on. */
const LEAD: Record<Style, number> = { slide: 30, lob: 12 };

/** The mark a throw is aimed at: about where it stops, and the hole's middle for a sure one. */
export const markOf = (t: Throw): Point => along(t, carryOf(t) - LEAD[styleOf(t)]);

/** The throw aimed at mark `p`. */
export function aimAt(p: Point, style: Style): Throw {
  const dx = p[0] - HAND[0];
  const dy = p[1] - HAND[1];
  const d = Math.sqrt(dx * dx + dy * dy) || 1;
  const k = (d + LEAD[style]) / d;
  return throwTo([HAND[0] + dx * k, HAND[1] + dy * k], style);
}

/** The throw that would come to rest at `p` on an empty board. */
export function throwTo(p: Point, style: Style): Throw {
  const s = STYLES[style];
  const dx = p[0] - HAND[0];
  const dy = p[1] - HAND[1];
  const d = Math.sqrt(dx * dx + dy * dy);
  const shot: Throw = toShot(dx, dy, (d - s.near) / (s.far - s.near));
  if (style === 'lob') shot.lob = true;
  return shot;
}

/** The lob that comes down at `p`. */
export function lobAt(p: Point): Throw {
  const dx = p[0] - HAND[0];
  const dy = p[1] - HAND[1];
  const d = Math.sqrt(dx * dx + dy * dy) || 1;
  const k = (d + STYLES.lob.arc.slide) / d;
  return throwTo([HAND[0] + dx * k, HAND[1] + dy * k], 'lob');
}

export const fly = (spots: readonly (Point | null)[], body: number, t: Throw, record = false) =>
  TOSSER.toss(spots, body, HAND, landing(t), arcOf(t), record);

export const owner = (i: number) => (i < EACH ? 0 : 1);

export interface Tally {
  /** Each seat's points this round before cancelling. */
  totals: number[];
  seat: number;
  points: number;
}

/** How a throw came out, for telling. */
export type News = 'air' | 'in' | 'on' | 'short' | 'long' | 'wide' | 'off';

export interface Play extends ShotPlay {
  shot: Throw;
  body: number;
  scores: number[];
  left: number[];
  sunk: number[];
  down: Spots;
  news: News;
  /** Other bags knocked in and off. */
  pushed: number[];
  knocked: number[];
  tally?: Tally;
}

export interface State {
  spots: Spots;
  /** Where missed and knocked-off bags lie on the grass. */
  down: Spots;
  /** Bags each seat has in the hole this round. */
  sunk: number[];
  scores: number[];
  left: number[];
  turn: number;
  /** Who threw first this round. */
  first: number;
  round: number;
  goal: number;
  over: boolean;
  replays: Replays<Play>;
}

export const nextBag = (s: State) => s.turn * EACH + EACH - s.left[s.turn];

export function start(goal: number): State {
  return {
    spots: Array(EACH * 2).fill(null),
    down: Array(EACH * 2).fill(null),
    sunk: [0, 0],
    scores: [0, 0],
    left: [EACH, EACH],
    turn: 0,
    first: 0,
    round: 1,
    goal,
    over: false,
    replays: replays(),
  };
}

/** Three for each bag in the hole, one for each on the board. Only the difference scores. */
export function tally(spots: readonly (Point | null)[], sunk: readonly number[]): Tally {
  const totals = [sunk[0] * 3, sunk[1] * 3];
  spots.forEach((p, i) => {
    if (p) totals[owner(i)]++;
  });
  const d = totals[0] - totals[1];
  return { totals, seat: d < 0 ? 1 : 0, points: Math.abs(d) };
}

function newsOf(r: Tossed, body: number): News {
  if (r.touch === 'hole') return 'air';
  if (r.spots[body]) return 'on';
  const d = r.drops.find((x) => x.body === body)!;
  if (d.hole >= 0) return 'in';
  if (r.touch === 'ground') {
    const [x, y] = r.flight.at;
    if (y >= L) return 'short';
    return y <= 0 && x > -R && x < W + R ? 'long' : 'wide';
  }
  return d.at[1] <= 1 && r.first < 0 ? 'long' : 'off';
}

/** Where a bag that left play comes to lie on the grass. */
export function grassAt(r: Tossed, body: number): Point {
  const d = r.drops.find((x) => x.body === body)!;
  let [x, y] = d.at;
  const out = R + 14;
  if (r.touch === 'ground') {
    x += r.flight.dir[0] * 30;
    y += r.flight.dir[1] * 30;
  } else if (y <= 1) y = -out - 110;
  else if (y >= L - 1) y = L + out;
  else x = x <= 1 ? -out - 12 : W + out + 12;
  // Nothing lies under the board.
  if (x > -R && x < W + R && y > -R && y < L + R) {
    if (y > L / 2) y = L + out;
    else y = -out - 110;
  }
  x = Math.max(-75, Math.min(W + 75, x));
  y = Math.max(-170, Math.min(L + 200, y));
  return [Math.round(x), Math.round(y)];
}

/** Rounds after which the leader wins. */
export const mostRounds = (goal: number) => (goal > 11 ? 18 : MOST_ROUNDS);

export function toss(s: State, args: unknown) {
  const { x, y, power } = checkShot(args);
  const lob = (args as Throw).lob;
  if (lob !== undefined && typeof lob !== 'boolean') refuse('Choose a slide or a lob');
  if (y >= 0 || Math.abs(x) > -y * 0.6) refuse('Throw toward the board');
  const shot: Throw = lob ? { x, y, power, lob } : { x, y, power };
  const seat = s.turn;
  const body = nextBag(s);
  const r = fly(s.spots, body, shot);
  const play: Play = {
    seat,
    from: s.spots.slice(),
    shot,
    body,
    scores: s.scores.slice(),
    left: s.left.slice(),
    sunk: s.sunk.slice(),
    down: s.down.slice(),
    news: newsOf(r, body),
    pushed: [],
    knocked: [],
  };
  for (const d of r.drops) {
    if (d.hole >= 0) s.sunk[owner(d.body)]++;
    else s.down[d.body] = grassAt(r, d.body);
    if (d.body !== body) (d.hole >= 0 ? play.pushed : play.knocked).push(d.body);
  }
  s.spots = r.spots;
  s.left[seat]--;
  s.turn = 1 - seat;
  if (!s.left[0] && !s.left[1]) {
    const t = tally(s.spots, s.sunk);
    play.tally = t;
    s.scores[t.seat] += t.points;
    const most = mostRounds(s.goal);
    if (s.scores[t.seat] >= s.goal || (s.round >= most && s.scores[0] !== s.scores[1]))
      s.over = true;
    else if (s.round >= most + 3) s.over = true;
    else {
      s.round++;
      s.spots = s.spots.map(() => null);
      s.down = s.down.map(() => null);
      s.sunk = [0, 0];
      s.left = [EACH, EACH];
      // Whoever scored throws first. After a wash the same player does.
      if (t.points) s.first = t.seat;
      s.turn = s.first;
    }
  }
  remember(s.replays, play, 8);
}

export function winners(s: State) {
  const [a, b] = s.scores;
  return a === b ? [0, 1] : [a > b ? 0 : 1];
}
