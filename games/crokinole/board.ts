// Crokinole on a round board. Quarters 0 to 3 run clockwise from the bottom.
// Even discs belong to side 0 and odd ones to side 1.
import {
  arena,
  checkShot,
  type Point,
  type Post,
  type Random,
  type Replays,
  type Result,
  type Roll,
  refuse,
  remember,
  replays,
  type Shot,
  type ShotPlay,
  type Spots,
  toShot,
  type Zone,
} from 'zolvery';

export const SIZE = 1000;
export const C = SIZE / 2;
export const MID: Point = [C, C];
export const R = 27;
/** Radii of the inner ring, the middle ring, the starting line, and the edge. */
export const INNER = 165;
export const MIDDLE = 300;
export const LINE = 440;
export const EDGE = 480;
/** How near the center a disc must pass to drop in. */
export const HOLE = 16;
export const POST = 9;
/** Discs each side shoots in a round, alone and in doubles. */
export const EACH = 6;
export const EACH_PAIR = 8;
/** Rounds after which the leader wins, whatever the target. */
export const MOST_ROUNDS = 8;
/** The farthest along the starting line a disc may start, either way. */
export const SPAN = 100;

export const dist = (a: Point, b: Point) => {
  const dx = a[0] - b[0];
  const dy = a[1] - b[1];
  return Math.sqrt(dx * dx + dy * dy);
};
export const fromMid = (p: Point) => dist(p, MID);

// Eight posts on the inner ring, leaving a gap straight ahead of each player.
const A = 0.3826834323650898;
const B = 0.9238795325112867;
export const POSTS: Point[] = [];
for (const sx of [1, -1])
  for (const sy of [1, -1]) {
    POSTS.push([C + sx * A * INNER, C + sy * B * INNER]);
    POSTS.push([C + sx * B * INNER, C + sy * A * INNER]);
  }

/** Unit directions around the circle, found by halving arcs. */
function around(): Point[] {
  let ring: Point[] = [
    [1, 0],
    [0, 1],
    [-1, 0],
    [0, -1],
  ];
  for (let k = 0; k < 4; k++) {
    const next: Point[] = [];
    ring.forEach((a, i) => {
      const b = ring[(i + 1) % ring.length];
      const x = a[0] + b[0];
      const y = a[1] + b[1];
      const l = Math.sqrt(x * x + y * y);
      next.push(a, [x / l, y / l]);
    });
    ring = next;
  }
  return ring;
}

const rim = (d: Point, r: number): Point => [C + d[0] * r, C + d[1] * r];

/** The ditch around the board, in short pieces so that each is cheap to test. */
function ditch(): Zone[] {
  const ring = around();
  const out: Zone[] = [];
  for (let i = 0; i < ring.length; i += 4) {
    const outline: Point[] = [];
    for (let k = 0; k <= 4; k++) outline.push(rim(ring[(i + k) % ring.length], EDGE));
    for (let k = 4; k >= 0; k--) outline.push(rim(ring[(i + k) % ring.length], EDGE + 400));
    out.push({ outline, out: true });
  }
  return out;
}

export const BOARD = arena({
  width: SIZE,
  height: SIZE,
  radius: R,
  reach: 1900,
  glide: 3.6,
  bounce: 0.9,
  edges: 'none',
  posts: POSTS.map((at): Post => ({ at, r: POST, bounce: 0.7 })),
  holes: [{ at: MID, r: HOLE, limit: 0.13 }],
  zones: ditch(),
});

/** How far past the center a shot for twenty would run. */
export const INTO = 50;
/** The slowest and fastest pace of a disc, in percent. */
export const SLOW = 75;
export const FAST = 130;

/** What one disc of a round brings. Both sides get the same discs in the same order. */
export interface Deal {
  /** How far the disc slides for a given pull, in percent. */
  pace: number;
  /** Where along the line the disc is offered, well inside the gap between posts. */
  at: number;
  /** How far to one side of the center the aim starts. */
  off: number;
}

export type Foul = 'miss' | 'short';

export interface Tally {
  /** Points each side had on the board and in the hole. */
  totals: number[];
  side: number;
  points: number;
}

export interface Play extends ShotPlay {
  body: number;
  quarter: number;
  /** Scores before this shot. */
  scores: number[];
  /** Discs each seat had left before this shot. */
  left: number[];
  /** Twenties each side had sunk this round before this shot. */
  sunk: number[];
  /** The discs this shot sank for twenty. */
  twenties: number[];
  /** Discs taken off after the shot. */
  cleared: number[];
  foul?: Foul;
  /** The round's tally, on its last shot. */
  tally?: Tally;
}

export interface State {
  seats: number;
  spots: Spots;
  /** Points of each side. */
  scores: number[];
  /** Discs each seat has left this round. */
  left: number[];
  /** Twenties each side has sunk this round. */
  sunk: number[];
  /** The quarter shooting now. */
  quarter: number;
  /** This round's discs, in the order each side shoots them. */
  deal: Deal[];
  round: number;
  goal: number;
  over: boolean;
  replays: Replays<Play>;
}

export interface Flick extends Shot {
  /** Where along the starting line the disc starts, from -100 to 100. */
  at?: number;
}

/** The side a disc belongs to. */
export const sideOf = (i: number) => i % 2;

// Who shoots from each quarter, by number of seats.
const SEATING: number[][] = [[], [], [0, -1, 1, -1], [0, 1, 0, 2], [0, 1, 2, 3]];

/** The seat that shoots from a quarter. With three players, the first plays both quarters of a side. */
export function seatAt(seats: number, quarter: number): number {
  return SEATING[seats][quarter];
}
export const teamOf = (seats: number, seat: number) => (seats === 3 ? (seat ? 1 : 0) : seat % 2);
/** The quarter a seat sits at. */
export const homeOf = (seats: number, seat: number) => SEATING[seats].indexOf(seat);
export const turnOf = (s: State) => seatAt(s.seats, s.quarter);
/** The side that shoots from a quarter. */
export const sideAt = (seats: number, quarter: number) => teamOf(seats, seatAt(seats, quarter));

export function nextDisc(s: State) {
  const side = sideAt(s.seats, s.quarter);
  let gone = 0;
  for (let i = 0; i < s.seats; i++)
    if (teamOf(s.seats, i) === side) gone += share(s.seats, i) - s.left[i];
  return gone * 2 + side;
}

const perSide = (seats: number) => (seats > 2 ? EACH_PAIR : EACH);
/** Discs a seat shoots in each round. */
export const share = (seats: number, seat: number) =>
  seats === 2 || (seats === 3 && seat === 0) ? perSide(seats) : perSide(seats) / 2;
const fresh = (seats: number) => Array.from({ length: seats }, (_, i) => share(seats, i));

/** Discs a side has left. */
export function sideLeft(s: State, side: number) {
  let n = 0;
  for (let i = 0; i < s.seats; i++) if (teamOf(s.seats, i) === side) n += s.left[i];
  return n;
}
const step = (seats: number) => (seats === 2 ? 2 : 1);
export const after = (seats: number, quarter: number) => (quarter + step(seats)) % 4;

/** Turns an offset from the center by `n` quarter turns clockwise. */
export function spin(p: Point, n: number): Point {
  const [x, y] = p;
  switch (((n % 4) + 4) % 4) {
    case 1:
      return [-y + 0, x];
    case 2:
      return [-x + 0, -y + 0];
    case 3:
      return [y, -x + 0];
    default:
      return [x, y];
  }
}
/** A place given as if `quarter` were at the bottom. */
export function fromQuarter(quarter: number, p: Point): Point {
  const [x, y] = spin(p, quarter);
  return [C + x, C + y];
}

// The slope of the farthest start, which keeps a disc inside its quarter.
const WIDEST = 0.84;
const tenth = (v: number) => Math.round(v * 10) / 10;

/** Where a disc starts at `at` along the starting line of `quarter`. */
export function spotAt(quarter: number, at: number): Point {
  const u = (at / SPAN) * WIDEST;
  const k = LINE / Math.sqrt(1 + u * u);
  const p = fromQuarter(quarter, [u * k, k]);
  return [tenth(p[0]), tenth(p[1])];
}

/** The start nearest `p` on the line of `quarter`. */
export function atNear(quarter: number, p: Point): number {
  const [x, y] = spin([p[0] - C, p[1] - C], -quarter);
  return Math.max(-SPAN, Math.min(SPAN, Math.round((x / Math.max(1, y) / WIDEST) * SPAN)));
}

/** Discs for a round, spread over the whole span of paces. Without chance every disc is plain. */
function deal(seats: number, random?: Random): Deal[] {
  const n = perSide(seats);
  if (!random) return Array.from({ length: n }, () => ({ pace: 100, at: 0, off: 0 }));
  const width = (FAST - SLOW) / n;
  const left = random.shuffle(Array.from({ length: n }, (_, i) => i));
  const out: Deal[] = [];
  let prev = -9;
  while (left.length) {
    // Neighboring discs differ enough to need a fresh look.
    const i = Math.max(
      0,
      left.findIndex((k) => Math.abs(k - prev) > 1),
    );
    prev = left.splice(i, 1)[0];
    out.push({
      pace: Math.round(SLOW + width * (prev + 0.15 + 0.7 * random.next())),
      at: random.int(-6, 6),
      off: (random.next() < 0.5 ? -1 : 1) * random.int(32, 40),
    });
  }
  return out;
}

/** The disc to be shot now. */
export const dealt = (s: State): Deal => s.deal[nextDisc(s) >> 1];
/** The pace of the next shot. It varies only while no opposing disc is on the board. */
export const paceOf = (s: State) =>
  foes(s.spots, sideAt(s.seats, s.quarter)).length ? 100 : dealt(s).pace;

/** The pull, from 1 to 1000, that carries a disc of this pace `d`. */
export const pullFor = (d: number, pace: number) => BOARD.powerFor((d * 100) / pace);
/** How far a disc of this pace slides for a pull. */
export const reachOf = (power: number, pace: number) => (BOARD.distanceFor(power) * pace) / 100;
/** The shot as the board plays it. */
export const paced = (shot: Shot, pace: number): Shot =>
  pace === 100 ? shot : toShot(shot.x, shot.y, BOARD.powerFor(reachOf(shot.power, pace)) / 1000);

export function start(goal: number, seats = 2, random?: Random): State {
  return {
    seats,
    spots: Array(perSide(seats) * 2).fill(null),
    scores: [0, 0],
    left: fresh(seats),
    sunk: [0, 0],
    quarter: 0,
    deal: deal(seats, random),
    round: 1,
    goal,
    over: false,
    replays: replays(),
  };
}

/** What a disc resting at `p` is worth. Touching a line counts for the outer ring. */
export function worth(p: Point): number {
  const far = fromMid(p) + R;
  if (far < INNER) return 15;
  if (far < MIDDLE) return 10;
  if (far < LINE) return 5;
  return 0;
}

export function totals(spots: readonly (Point | null)[], sunk: readonly number[]): number[] {
  const out = [sunk[0] * 20, sunk[1] * 20];
  for (let i = 0; i < spots.length; i++) {
    const p = spots[i];
    if (p) out[sideOf(i)] += worth(p);
  }
  return out;
}

export function tally(spots: readonly (Point | null)[], sunk: readonly number[]): Tally {
  const t = totals(spots, sunk);
  return { totals: t, side: t[1] > t[0] ? 1 : 0, points: Math.abs(t[0] - t[1]) };
}

export function foes(spots: readonly (Point | null)[], side: number) {
  const out: number[] = [];
  for (let i = 0; i < spots.length; i++) if (spots[i] && sideOf(i) !== side) out.push(i);
  return out;
}

export interface Judged {
  spots: Spots;
  twenties: number[];
  cleared: number[];
  foul?: Foul;
}

/** Applies the rules to a shot played out from `from`. */
export function judge(from: readonly (Point | null)[], body: number, r: Roll): Judged {
  const side = sideOf(body);
  const moved = new Set<number>([body]);
  let hit = false;
  for (const h of r.hits) {
    if (h.other < 0) continue;
    moved.add(h.body);
    moved.add(h.other);
    if (sideOf(h.body) !== side || sideOf(h.other) !== side) hit = true;
  }
  const open = !from.some((p, i) => p && sideOf(i) !== side);
  let twenties = r.drops.filter((d) => d.hole >= 0).map((d) => d.body);
  let foul: Foul | undefined;
  if (!open) {
    if (!hit) foul = 'miss';
  } else if (!twenties.length && !r.spots.some((p) => p && fromMid(p) - R <= INNER)) foul = 'short';
  const cleared: number[] = [];
  if (foul) twenties = [];
  const spots = r.spots.map((p, i) => {
    if (!p) return null;
    if ((foul && moved.has(i)) || !worth(p)) {
      cleared.push(i);
      return null;
    }
    return p;
  });
  const out: Judged = { spots, twenties, cleared };
  if (foul) out.foul = foul;
  return out;
}

export function flick(s: State, args: unknown, random?: Random) {
  const { x, y, power } = checkShot(args);
  const at = (args as Flick).at ?? 0;
  if (!Number.isInteger(at) || at < -SPAN || at > SPAN) refuse('Start on your line');
  const seat = turnOf(s);
  const body = nextDisc(s);
  const shot = paced({ x, y, power }, paceOf(s));
  const from = s.spots.slice();
  from[body] = spotAt(s.quarter, at);
  const j = judge(from, body, BOARD.roll(from, body, shot));
  const play: Play = {
    seat,
    from,
    shot,
    body,
    quarter: s.quarter,
    scores: s.scores.slice(),
    left: s.left.slice(),
    sunk: s.sunk.slice(),
    twenties: j.twenties,
    cleared: j.cleared,
  };
  if (j.foul) play.foul = j.foul;
  s.spots = j.spots;
  for (const i of j.twenties) s.sunk[sideOf(i)]++;
  s.left[seat]--;
  s.quarter = after(s.seats, s.quarter);
  if (s.left.every((n) => !n)) {
    const t = tally(s.spots, s.sunk);
    play.tally = t;
    s.scores[t.side] += t.points;
    const [a, b] = s.scores;
    if (s.scores[t.side] >= s.goal || (s.round >= MOST_ROUNDS && a !== b)) s.over = true;
    else if (s.round >= MOST_ROUNDS + 2) s.over = true;
    else {
      // The opening shot moves on around the board.
      s.quarter = (s.round * step(s.seats)) % 4;
      s.round++;
      s.spots = s.spots.map(() => null);
      s.left = fresh(s.seats);
      s.deal = deal(s.seats, random);
      s.sunk = [0, 0];
    }
  }
  remember(s.replays, play, 6);
}

/** The seats on a side. */
export const members = (seats: number, side: number) =>
  Array.from({ length: seats }, (_, i) => i).filter((i) => teamOf(seats, i) === side);

export function outcome(s: State): Result | null {
  if (!s.over) return null;
  const [a, b] = s.scores;
  if (a === b) return { winners: [] };
  const winners = members(s.seats, a > b ? 0 : 1);
  if (winners.length === 1) return { winners };
  return { winners, label: `Winning team, ${Math.max(a, b)} to ${Math.min(a, b)}` };
}
