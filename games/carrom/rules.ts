// The board and its rules. Body 0 is the striker and body 1 the queen. Seat
// 0's discs follow, then seat 1's. Seat 0 flicks from the bottom edge.
import {
  arena,
  checkShot,
  type Hole,
  type Point,
  type Random,
  type Replays,
  type Roll,
  refuse,
  remember,
  replays,
  type Shot,
  type ShotPlay,
  type Spots,
} from 'zolvery';

export const SIZE = 700;
export const MID = SIZE / 2;
export const R = 23;
/** How far each pocket's center sits from the edges, and its reach. */
export const INSET = 33;
export const MOUTH = 28;
/** Distance of each baseline from its edge. */
export const DEPTH = 120;
/** Ends of a baseline. */
export const LO = 150;
export const HI = SIZE - 150;
export const EACH = 6;
export const QUEEN = 1;
/** Flicks each player gets in a match. */
export const MOST = 20;
/** Trick shots in a solo round, and tries at each. */
export const TRICKS = 5;
export const TRIES = 3;
export const TOP = TRICKS * TRIES;

export const POCKETS: Hole[] = [
  [INSET, INSET],
  [SIZE - INSET, INSET],
  [INSET, SIZE - INSET],
  [SIZE - INSET, SIZE - INSET],
].map((at) => ({ at: at as Point, r: MOUTH }));

/** Share of speed kept off the walls. */
export const CUSHION = 0.8;

export const TABLE = arena({
  width: SIZE,
  height: SIZE,
  radius: R,
  reach: 2600,
  glide: 4.5,
  bounce: 0.94,
  cushion: CUSHION,
  holes: POCKETS,
});

export type QueenNews = 'cover' | 'kept' | 'back';

export interface Play extends ShotPlay {
  /** Discs that dropped and stayed down. */
  sunk: number[];
  foul: boolean;
  again: boolean;
  queen?: QueenNews;
  /** Discs put back on the board. */
  back: number[];
  /** True when a last disc went back because the queen was still out. */
  early?: boolean;
  /** Who held the queen before this flick. */
  held: number | null;
  /** Flicks the shooter has left after this one. */
  spare?: number;
  /** In a solo round: which trick and try this was, and the points before it. */
  solo?: { at: number; tries: number; points: number };
}

export interface Trick {
  kind: 'straight' | 'cut' | 'gap' | 'pair' | 'bank';
  spots: Spots;
}

export interface Solo {
  tricks: Trick[];
  at: number;
  /** Tries used on this trick. */
  tries: number;
  points: number;
}

export interface State {
  spots: Spots;
  turn: number;
  /** Who covered the queen. */
  queen: number | null;
  /** Whether the player to move must cover the queen now. */
  cover: boolean;
  shots: number[];
  fouls: number[];
  solo: Solo | null;
  winner: number | null;
  why: string;
  over: boolean;
  replays: Replays<Play>;
}

export interface Flick extends Shot {
  /** Where along the baseline the striker starts. */
  at?: number;
}

export const owner = (n: number) => (n < 2 ? -1 : n < 2 + EACH ? 0 : 1);
export const first = (seat: number) => 2 + seat * EACH;
export const lineY = (seat: number) => (seat === 0 ? SIZE - DEPTH : DEPTH);
export const dist = (a: Point, b: Point) =>
  Math.sqrt((a[0] - b[0]) * (a[0] - b[0]) + (a[1] - b[1]) * (a[1] - b[1]));

export function left(spots: readonly (Point | null)[], seat: number) {
  let n = 0;
  for (let i = first(seat); i < first(seat) + EACH; i++) if (spots[i]) n++;
  return n;
}
export const sunk = (spots: readonly (Point | null)[], seat: number) => EACH - left(spots, seat);

export const fits = (spots: readonly (Point | null)[], seat: number, x: number) =>
  Number.isInteger(x) && x >= LO && x <= HI && TABLE.free(spots, [x, lineY(seat)], 0);

/** The free place on a baseline nearest `x`, looking `way` first when given. */
export function nearest(spots: readonly (Point | null)[], seat: number, x: number, way = 0) {
  const from = Math.round(Math.max(LO, Math.min(HI, x)));
  if (way) for (let v = from; v >= LO && v <= HI; v += way) if (fits(spots, seat, v)) return v;
  for (let d = 0; d <= HI - LO; d++) {
    if (fits(spots, seat, from + d)) return from + d;
    if (d && fits(spots, seat, from - d)) return from - d;
  }
  return from;
}

const empty = (): Spots => Array<Point | null>(2 + 2 * EACH).fill(null);
const round = (v: number) => Math.round(v * 10) / 10;

// Unit directions around the center, without trigonometry.
const RING: Point[] = [
  [0, 1],
  [0.866, 0.5],
  [0.866, -0.5],
  [0, -1],
  [-0.866, -0.5],
  [-0.866, 0.5],
];
const OUTER: Point[] = [
  [0.5, 0.866],
  [1, 0],
  [0.5, -0.866],
  [-0.5, -0.866],
  [-1, 0],
  [-0.5, 0.866],
];

function rack(random: Random): Spots {
  const spots = empty();
  const gap = 2 * R + 1;
  const flip = random.int(0, 1) ? -1 : 1;
  const put = (n: number, d: Point, k: number) => {
    spots[n] = [
      round(MID + d[0] * flip * k + (random.next() - 0.5) * 0.6),
      round(MID + d[1] * k + (random.next() - 0.5) * 0.6),
    ];
  };
  spots[0] = [MID, lineY(0)];
  spots[QUEEN] = [MID, MID];
  const used = [0, 0];
  const next = (seat: number) => first(seat) + used[seat]++;
  // Three of each in the inner ring and three more in a looser ring outside,
  // which an even-weighted striker can open up.
  RING.forEach((d, i) => {
    put(next(i % 2), d, gap * 1.15);
  });
  OUTER.forEach((d, i) => {
    put(next(i % 2), d, gap * 2.5);
  });
  return spots;
}

export function start(random: Random, tricks?: Trick[]): State {
  return {
    spots: tricks ? tricks[0].spots.slice() : rack(random),
    turn: 0,
    queen: null,
    cover: false,
    shots: [0, 0],
    fouls: [0, 0],
    solo: tricks ? { tricks, at: 0, tries: 0, points: 0 } : null,
    winner: null,
    why: '',
    over: false,
    replays: replays(),
  };
}

export function blank(): Spots {
  const spots = empty();
  spots[0] = [MID, lineY(0)];
  return spots;
}

export interface Outcome {
  spots: Spots;
  sunk: number[];
  back: number[];
  foul: boolean;
  again: boolean;
  early: boolean;
  news: QueenNews | null;
  queen: number | null;
  cover: boolean;
  winner: number | null;
}

/** What a flick does to the board. `s` is left alone. */
export function judge(s: State, roll: Roll): Outcome {
  const seat = s.turn;
  const spots = roll.spots.slice();
  spots[0] = null;
  const dropped = roll.drops.map((d) => d.body).filter((n) => n > 0);
  const foul = roll.drops.some((d) => d.body === 0);
  const o: Outcome = {
    spots,
    sunk: [],
    back: [],
    foul,
    again: false,
    early: false,
    news: null,
    queen: s.queen,
    cover: false,
    winner: null,
  };
  const mine = dropped.filter((n) => owner(n) === seat);
  const fell = dropped.includes(QUEEN);
  const loose = fell || s.cover;
  o.sunk = dropped.filter((n) => n !== QUEEN);

  if (foul) {
    o.back = mine.slice();
    o.sunk = o.sunk.filter((n) => owner(n) !== seat);
    for (let n = first(seat); n < first(seat) + EACH; n++)
      if (!s.spots[n]) {
        o.back.push(n);
        break;
      }
    if (loose) {
      o.back.push(QUEEN);
      o.news = 'back';
    }
  } else {
    o.again = mine.length > 0;
    if (loose) {
      if (mine.length) {
        o.queen = seat;
        o.news = 'kept';
      } else if (fell && s.shots[seat] + 1 < MOST) {
        o.cover = true;
        o.again = true;
        o.news = 'cover';
      } else {
        o.back.push(QUEEN);
        o.news = 'back';
      }
    }
  }

  const down = (n: number) => !spots[n] && !o.back.includes(n);
  for (const side of [seat, 1 - seat]) {
    let clear = true;
    for (let n = first(side); n < first(side) + EACH; n++) if (!down(n)) clear = false;
    if (!clear) continue;
    if (o.queen !== null) {
      if (o.winner === null) o.winner = side;
      continue;
    }
    // Nobody finishes before the queen is covered.
    const last = o.sunk.filter((n) => owner(n) === side).pop()!;
    o.sunk = o.sunk.filter((n) => n !== last);
    o.back.push(last);
    o.early = true;
    if (side === seat) o.again = o.sunk.some((n) => owner(n) === seat);
  }

  // The queen takes the center first.
  o.back.sort((a, b) => a - b);
  for (const n of o.back) spots[n] = TABLE.place(spots, [MID, MID], n);
  return o;
}

/** Distance from `seat`'s best-placed disc to a pocket. */
function closest(spots: Spots, seat: number) {
  let best = Infinity;
  for (let n = first(seat); n < first(seat) + EACH; n++) {
    const p = spots[n];
    if (p) for (const h of POCKETS) best = Math.min(best, dist(p, h.at));
  }
  return best;
}

/** Settles a match that ran out of flicks. */
export function tiebreak(s: State): { winner: number; why: string } {
  const a = sunk(s.spots, 0);
  const b = sunk(s.spots, 1);
  if (a !== b) return { winner: a > b ? 0 : 1, why: 'More discs pocketed' };
  if (s.queen !== null) return { winner: s.queen, why: 'Tie broken by the queen' };
  if (s.fouls[0] !== s.fouls[1])
    return { winner: s.fouls[0] < s.fouls[1] ? 0 : 1, why: 'Tie broken by fewer fouls' };
  const near = closest(s.spots, 0) < closest(s.spots, 1) ? 0 : 1;
  return { winner: near, why: 'Tie broken by the disc nearest a pocket' };
}

export function readFlick(s: State, args: unknown): { shot: Shot; from: Spots } {
  const { x, y, power } = checkShot(args);
  const at = (args as Flick).at ?? s.spots[0]![0];
  if (!Number.isInteger(at) || at < LO || at > HI) refuse('Start the striker on your baseline');
  if (!fits(s.spots, s.turn, at)) refuse('That spot is taken');
  const from = s.spots.slice();
  from[0] = [at, lineY(s.turn)];
  return { shot: { x, y, power }, from };
}

function trick(s: State, solo: Solo, from: Spots, shot: Shot, roll: Roll) {
  const foul = roll.drops.some((d) => d.body === 0);
  const made = !foul && !roll.spots[first(0)];
  const points = made ? TRIES - solo.tries : 0;
  remember(
    s.replays,
    {
      seat: 0,
      from,
      shot,
      sunk: made ? [first(0)] : [],
      foul,
      again: true,
      back: [],
      held: null,
      solo: { at: solo.at, tries: solo.tries, points: solo.points },
    },
    4,
  );
  solo.tries++;
  solo.points += points;
  s.shots[0]++;
  if (foul) s.fouls[0]++;
  if (made || solo.tries >= TRIES) {
    if (solo.at + 1 >= solo.tricks.length) {
      s.over = true;
      s.spots = roll.spots;
      return;
    }
    solo.at++;
    solo.tries = 0;
    s.spots = solo.tricks[solo.at].spots.slice();
  }
}

export function flick(s: State, args: unknown) {
  const { shot, from } = readFlick(s, args);
  const roll = TABLE.roll(from, 0, shot);
  if (s.solo) {
    trick(s, s.solo, from, shot, roll);
    return;
  }
  const seat = s.turn;
  const other = 1 - seat;
  const o = judge(s, roll);
  const play: Play = {
    seat,
    from,
    shot,
    sunk: o.sunk,
    foul: o.foul,
    again: o.again,
    back: o.back,
    held: s.queen,
    spare: MOST - s.shots[seat] - 1,
  };
  if (o.news) play.queen = o.news;
  if (o.early) play.early = true;
  remember(s.replays, play, 10);

  s.spots = o.spots;
  s.queen = o.queen;
  s.cover = o.cover;
  s.shots[seat]++;
  if (o.foul) s.fouls[seat]++;

  if (o.winner !== null) {
    s.over = true;
    s.winner = o.winner;
    s.why = 'All discs pocketed';
    return;
  }
  const can = s.shots[seat] < MOST;
  const theirs = s.shots[other] < MOST;
  if (!can && !theirs) {
    const t = tiebreak(s);
    s.over = true;
    s.winner = t.winner;
    s.why = t.why;
    return;
  }
  s.turn = (o.again && can) || !theirs ? seat : other;
  const x = nearest(s.spots, s.turn, s.turn === seat ? from[0]![0] : MID);
  const y = lineY(s.turn);
  if (!fits(s.spots, s.turn, x)) {
    // A crowded baseline: move whatever blocks its middle toward the center.
    s.spots[0] = [x, y];
    for (let n = 1; n < s.spots.length; n++) {
      const p = s.spots[n];
      if (p && dist(p, [x, y]) < 2 * R) s.spots[n] = TABLE.place(s.spots, [MID, MID], n);
    }
  }
  s.spots[0] = [x, y];
}
