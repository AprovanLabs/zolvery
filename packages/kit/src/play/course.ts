// A race track several players share, each following a route of their own.
import type { Random, Seat, Strength } from '../api';
import { refuse } from '../core';
import { type TeamSplit, teamOf } from '../runtime/teams';
import { type Odds, type Race, type RaceRules, raceTurns, stepAlong } from './dice';
import { bestOf, type PlanOptions, planTurn, search, WIN } from './search';

/** Where a piece stands while it waits in its base. */
export const COURSE_BASE = -1;
/** Where a captured piece stands when captures take pieces out of play. */
export const COURSE_OUT = -2;

export interface CourseRules {
  /**
   * The squares each owner's pieces visit, in order. A square is any whole
   * number from 0 up, and routes meet wherever they share one. One list
   * serves every owner alike when `owners` is given.
   */
  routes: readonly (readonly number[])[] | readonly number[];
  /** How many owners share a single route. */
  owners?: number;
  /** Pieces each owner has. */
  each: number;
  /**
   * How many squares at the end of each route form a home lane. Pieces there
   * are safe from capture and may stand together.
   */
  lane?: number;
  /** Squares where nobody is captured and any pieces may stand together. */
  safe?: readonly number[];
  /** Where pieces begin and return when captured. Defaults to `COURSE_BASE`. 0 is the first square. */
  start?: number;
  /**
   * The counts that bring a piece out of its base onto the first square.
   * Without it any count does, and the first square counts as one step.
   */
  enter?: readonly number[];
  /** Steps a count really moves, where some counts stand for special faces. Defaults to the count. */
  stride?(by: number): number;
  /**
   * How a piece gets home, one step past its last square. `exact` needs the
   * count left, `any` takes a larger one, and `bounce` turns back by the
   * excess. Defaults to `exact`.
   */
  finish?: 'exact' | 'any' | 'bounce';
  /** Leaves out home: past the last square a piece goes on from this step of its route. */
  loop?: number;
  /**
   * The step of each route where a gate stands. While an owner's gate is shut
   * their pieces go round the steps before it.
   */
  gate?: number;
  /**
   * What an owner's pieces do on one square. `none` keeps one piece to a
   * square, `share` lets several stand there and move singly, `join` moves
   * them together from then on, and `either` offers both. Defaults to `none`.
   */
  stack?: 'none' | 'share' | 'join' | 'either';
  /** Most of one owner's pieces on a square. */
  most?: number;
  /**
   * What landing on rivals does. `all` captures every one, `one` captures a
   * single piece, `size` captures them only when the mover has at least as
   * many, and `none` lets rivals share. Defaults to `all`.
   */
  capture?: 'all' | 'one' | 'size' | 'none';
  /** Captured pieces leave play for good. */
  out?: boolean;
  /**
   * A stack of this many of one rival's pieces blocks the way. Nobody on
   * another side passes it or lands on it, unless `breaks` allows.
   */
  block?: number;
  /** A mover with at least as many pieces as a block captures it. */
  breaks?: boolean;
  /** Owners on one team never capture or block each other and may share squares. */
  teams?: TeamSplit;
  /**
   * Further steps a piece leaps to after landing on step `at`, such as a
   * shortcut. It captures wherever it stops. A leap that can't land is left out.
   */
  leap?(owner: number, at: number): readonly number[] | null | undefined;
  /** Squares a leap from step `from` to step `to` crosses. Rivals there are captured too. */
  sweep?(owner: number, from: number, to: number): readonly number[] | null | undefined;
}

/** What holds only for now. */
export interface CourseNow {
  /** For each owner, whether their gate is shut. */
  shut?: readonly boolean[];
  /** Whether `piece` may move `by` steps. Pieces it tells apart are offered separately. */
  may?(piece: number, by: number): boolean;
}

/** One legal move. `from`, `land`, and `to` count steps along the owner's route. */
export interface CourseMove {
  piece: number;
  owner: number;
  by: number;
  from: number;
  /** Where the count ends, before any leap. */
  land: number;
  to: number;
  /** Pieces moved together. */
  size: number;
  /** Pieces captured. */
  hit: number[];
  /** The owner's pieces already waiting where it stops. */
  joins: number;
}

export interface RaceCourse {
  readonly owners: number;
  readonly each: number;
  readonly routes: readonly (readonly number[])[];
  /** Where pieces begin. */
  readonly start: number;
  /** Whether pieces go round without a home. */
  readonly loops: boolean;
  /** Pairs of squares joined only by going round a loop or before a gate. */
  readonly joins: readonly (readonly [number, number])[];
  /** Whether stacks move together. */
  readonly stacks: boolean;
  /** Every piece at the start. Piece `i` belongs to owner `floor(i / each)`. */
  opening(): number[];
  owner(piece: number): number;
  side(owner: number): number;
  /** The step that is home for `owner`. */
  end(owner: number): number;
  /** The square under `piece`, or -1 off the track. */
  square(at: readonly number[], piece: number): number;
  /** The square at step `step` of an owner's route, or -1. */
  squareAt(owner: number, step: number): number;
  isSafe(square: number): boolean;
  inLane(owner: number, step: number): boolean;
  /** Pieces standing on `square`. */
  on(at: readonly number[], square: number): number[];
  /** Pieces of each square that holds any. */
  board(at: readonly number[]): Map<number, number[]>;
  /** How many of an owner's pieces wait at the start, are home, or are still in play. */
  waiting(at: readonly number[], owner: number): number;
  home(at: readonly number[], owner: number): number;
  alive(at: readonly number[], owner: number): number;
  /** Steps an owner's pieces have covered in all. */
  progress(at: readonly number[], owner: number): number;
  /** The side whose pieces are all home, or -1. */
  winner(at: readonly number[]): number;
  /** Whether a rival block stands on `square` against `owner`. */
  blocked(at: readonly number[], square: number, owner: number): boolean;
  /**
   * Every distinct move for `who`, one owner or several, with one count or a
   * choice of counts. Alike pieces on one square give a single move.
   */
  moves(
    at: readonly number[],
    who: number | readonly number[],
    by: number | readonly number[],
    now?: CourseNow,
  ): CourseMove[];
  /** The move `piece` makes with `by`, or null. `whole` moves its stack together. */
  try(
    at: readonly number[],
    piece: number,
    by: number,
    whole?: boolean,
    now?: CourseNow,
  ): CourseMove | null;
  /** Finds the move a player asked for among `moves`, or refuses. `whole` tells a stack from one piece of it. */
  find(moves: readonly CourseMove[], piece: unknown, by?: unknown, whole?: unknown): CourseMove;
  /** Makes a move in place. */
  apply(at: number[], move: CourseMove): void;
  /** The pieces after a move, leaving `at` alone. */
  after(at: readonly number[], move: CourseMove): number[];
  /** The squares a move passes, from where it began. Steps off the track are left out. */
  path(move: CourseMove, now?: CourseNow): number[];
  /**
   * The chance that each piece is captured by one throw of each rival.
   * `odds` gives the counts a throw offers. Rivals in `skip` are left out.
   */
  threats(
    at: readonly number[],
    odds: readonly Odds<number>[],
    now?: CourseNow,
    skip?: (owner: number) => boolean,
  ): number[];
}

const NONE: readonly number[] = [];

/**
 * A track for a race between several players, with a route each, bases, home
 * lanes, safe squares, captures, and stacks. Keep the list from `opening()`
 * in state. Create the course once for each table size.
 */
export function raceCourse(rules: CourseRules): RaceCourse {
  const shared = typeof rules.routes[0] === 'number';
  const routes: readonly (readonly number[])[] = shared
    ? Array.from({ length: rules.owners ?? 2 }, () => rules.routes as readonly number[])
    : (rules.routes as readonly (readonly number[])[]);
  const owners = routes.length;
  const each = rules.each;
  const total = owners * each;
  const start = rules.start ?? COURSE_BASE;
  const back = rules.out ? COURSE_OUT : start;
  const finish = rules.finish ?? 'exact';
  const stack = rules.stack ?? 'none';
  const capture = rules.capture ?? 'all';
  const most = rules.most ?? Number.POSITIVE_INFINITY;
  const block = rules.block ?? Number.POSITIVE_INFINITY;
  const loop = rules.loop ?? -1;
  const gate = rules.gate ?? 0;
  const lane = rules.lane ?? 0;

  const ownerOf: number[] = [];
  for (let i = 0; i < total; i++) ownerOf.push(Math.floor(i / each));
  const sideOf = routes.map((_, o) => (rules.teams === undefined ? o : teamOf(o, rules.teams)));
  const safe = new Set<number>(rules.safe ?? []);
  const lanes = new Set<number>();
  if (lane)
    for (const r of routes) for (let k = r.length - lane; k < r.length; k++) lanes.add(r[k]);
  const isSafe = (sq: number) => safe.has(sq) || lanes.has(sq);
  let top = 0;
  for (const r of routes) for (const q of r) if (q > top) top = q;
  const safeAt = new Uint8Array(top + 1);
  for (let q = 0; q <= top; q++) safeAt[q] = isSafe(q) ? 1 : 0;
  const end = (o: number) => routes[o].length;
  const inLane = (o: number, step: number) => lane > 0 && step >= end(o) - lane && step < end(o);
  const squareAt = (o: number, step: number) => (step >= 0 && step < end(o) ? routes[o][step] : -1);
  const square = (at: readonly number[], i: number) => squareAt(ownerOf[i], at[i]);

  /** The step after `step`, or -1 past the end. */
  const next = (o: number, step: number, shut: boolean) => {
    const n = step + 1;
    if (shut && gate && n >= gate) return 0;
    if (n < end(o)) return n;
    return loop >= 0 ? loop : -1;
  };

  /** The steps a count passes, the last being where it lands. Null when it can't be played. */
  const walk = (o: number, from: number, count: number, shut: boolean): number[] | null => {
    const by = rules.stride ? rules.stride(count) : count;
    if (!(by > 0)) return null;
    if (from === COURSE_BASE && rules.enter) return rules.enter.includes(count) ? [0] : null;
    const steps: number[] = [];
    const last = end(o);
    if (loop < 0 && !(shut && gate)) {
      let to = stepAlong(from, by, last, finish === 'exact');
      if (to < 0) return null;
      if (finish === 'bounce' && from + by > last) {
        for (let k = from + 1; k <= last; k++) steps.push(k);
        to = Math.max(0, 2 * last - from - by);
        for (let k = last - 1; k >= to; k--) steps.push(k);
        return steps;
      }
      for (let k = from + 1; k <= to; k++) steps.push(k);
      return steps;
    }
    let s = from;
    for (let k = 0; k < by; k++) {
      s = next(o, s, shut);
      steps.push(s);
    }
    return steps;
  };

  /** How many of the largest single rival stack stand on `sq`. */
  const wall = (at: readonly number[], sq: number, o: number) => {
    if (block > each || safeAt[sq]) return 0;
    let top = 0;
    for (let r = 0; r < owners; r++) {
      if (sideOf[r] === sideOf[o]) continue;
      let n = 0;
      for (let i = r * each; i < (r + 1) * each; i++) if (squareAt(r, at[i]) === sq) n++;
      if (n > top) top = n;
    }
    return top >= block ? top : 0;
  };

  /** Adds the rivals captured on `sq` to `hit`. Returns friends of `o` there, or -1 when it can't land. */
  const land = (
    at: readonly number[],
    o: number,
    sq: number,
    size: number,
    from: number,
    hit: number[],
  ): number => {
    let friends = 0;
    const rivals: number[] = [];
    for (let i = 0; i < total; i++) {
      const r = ownerOf[i];
      if (squareAt(r, at[i]) !== sq) continue;
      if (r === o) {
        if (at[i] !== from) friends++;
      } else if (sideOf[r] !== sideOf[o] && !hit.includes(i)) rivals.push(i);
    }
    if (safeAt[sq]) return friends;
    if (friends && (stack === 'none' || friends + size > most)) return -1;
    if (!rivals.length || capture === 'none') return friends;
    const w = wall(at, sq, o);
    if (w && (!rules.breaks || size < w)) return -1;
    if (capture === 'size' && size < rivals.length) return -1;
    if (capture === 'one') hit.push(rivals[0]);
    else for (const i of rivals) hit.push(i);
    return friends;
  };

  const sizeOf = (at: readonly number[], i: number, whole: boolean | undefined) => {
    const from = at[i];
    const o = ownerOf[i];
    if (from === COURSE_BASE || from === start || stack === 'none' || stack === 'share') return 1;
    if (stack === 'either' && !whole) return 1;
    if (safeAt[squareAt(o, from)]) return 1;
    let n = 0;
    for (let j = o * each; j < (o + 1) * each; j++) if (at[j] === from) n++;
    return n;
  };

  const attempt = (
    at: readonly number[],
    i: number,
    by: number,
    whole: boolean | undefined,
    now: CourseNow | undefined,
  ): CourseMove | null => {
    const o = ownerOf[i];
    if (o === undefined) return null;
    const from = at[i];
    if (from === COURSE_OUT || (loop < 0 && from >= end(o))) return null;
    if (now?.may && !now.may(i, by)) return null;
    const steps = walk(o, from, by, !!now?.shut?.[o]);
    if (!steps) return null;
    const size = sizeOf(at, i, whole);
    if (block <= each)
      for (let k = 0; k < steps.length - 1; k++)
        if (steps[k] < end(o) && wall(at, routes[o][steps[k]], o)) return null;
    const landed = steps[steps.length - 1];
    const hit: number[] = [];
    let to = landed;
    let joins = 0;
    if (to < end(o)) {
      joins = land(at, o, routes[o][to], size, from, hit);
      if (joins < 0) return null;
      const leaps = rules.leap ? (rules.leap(o, to) ?? NONE) : NONE;
      for (const l of leaps) {
        const more = hit.slice();
        if (l < end(o)) {
          const f = land(at, o, routes[o][l], size, from, more);
          if (f < 0) break;
          joins = f;
        } else joins = 0;
        for (const sq of rules.sweep?.(o, to, l) ?? NONE)
          for (let j = 0; j < total; j++)
            if (sideOf[ownerOf[j]] !== sideOf[o] && square(at, j) === sq && !more.includes(j))
              more.push(j);
        hit.length = 0;
        for (const j of more) hit.push(j);
        to = l;
      }
    }
    return { piece: i, owner: o, by, from, land: landed, to, size, hit, joins };
  };

  const count = (at: readonly number[], o: number, test: (s: number) => boolean) => {
    let n = 0;
    for (let i = o * each; i < (o + 1) * each; i++) if (test(at[i])) n++;
    return n;
  };
  const home = (at: readonly number[], o: number) =>
    loop >= 0 ? 0 : count(at, o, (s) => s >= end(o));

  const moves: RaceCourse['moves'] = (at, who, by, now) => {
    const out: CourseMove[] = [];
    const counts = typeof by === 'number' ? [by] : by;
    const list = typeof who === 'number' ? [who] : who;
    for (const o of list) {
      for (let i = o * each; i < (o + 1) * each; i++) {
        const from = at[i];
        if (from === COURSE_OUT) continue;
        for (let c = 0; c < counts.length; c++) {
          const n = counts[c];
          if (counts.indexOf(n) < c) continue;
          let twin = false;
          for (let j = o * each; j < i && !twin; j++)
            twin = at[j] === from && (!now?.may || now.may(j, n));
          if (twin) continue;
          const m = attempt(at, i, n, false, now);
          if (m) out.push(m);
          if (stack === 'either' && sizeOf(at, i, true) > 1) {
            const w = attempt(at, i, n, true, now);
            if (w) out.push(w);
          }
        }
      }
    }
    return out;
  };

  const apply = (at: number[], m: CourseMove) => {
    for (const j of m.hit) at[j] = back;
    at[m.piece] = m.to;
    let left = m.size - 1;
    for (let j = m.owner * each; left > 0 && j < (m.owner + 1) * each; j++)
      if (j !== m.piece && at[j] === m.from) {
        at[j] = m.to;
        left--;
      }
  };

  const on = (at: readonly number[], sq: number) => {
    const out: number[] = [];
    if (sq >= 0) for (let i = 0; i < total; i++) if (square(at, i) === sq) out.push(i);
    return out;
  };

  return {
    owners,
    each,
    routes,
    start,
    loops: loop >= 0,
    stacks: stack === 'join' || stack === 'either',
    joins: routes.flatMap((r): [number, number][] => [
      ...(loop >= 0 ? [[r[r.length - 1], r[loop]] as [number, number]] : []),
      ...(gate ? [[r[gate - 1], r[0]] as [number, number]] : []),
    ]),
    opening: () => new Array<number>(total).fill(start),
    owner: (i) => ownerOf[i] ?? -1,
    side: (o) => sideOf[o],
    end,
    square,
    squareAt,
    isSafe,
    inLane,
    on,
    board(at) {
      const b = new Map<number, number[]>();
      for (let i = 0; i < total; i++) {
        const sq = square(at, i);
        if (sq < 0) continue;
        const here = b.get(sq);
        if (here) here.push(i);
        else b.set(sq, [i]);
      }
      return b;
    },
    waiting: (at, o) => count(at, o, (s) => s === start),
    home,
    alive: (at, o) => count(at, o, (s) => s !== COURSE_OUT),
    progress(at, o) {
      let n = 0;
      for (let i = o * each; i < (o + 1) * each; i++) if (at[i] > start) n += at[i] - start;
      return n;
    },
    winner(at) {
      if (loop >= 0) return -1;
      for (let o = 0; o < owners; o++) {
        if (home(at, o) < each) continue;
        let all = true;
        for (let r = 0; r < owners && all; r++)
          if (sideOf[r] === sideOf[o] && home(at, r) < each) all = false;
        if (all) return sideOf[o];
      }
      return -1;
    },
    blocked: (at, sq, o) => wall(at, sq, o) > 0,
    moves,
    try: (at, i, by, whole, now) => attempt(at, i, by, whole, now),
    find(list, piece, by, whole) {
      if (!Number.isInteger(piece)) refuse('Pick one of your pieces');
      for (const m of list) {
        if (m.piece !== piece || (by !== undefined && m.by !== by)) continue;
        if (whole !== undefined && stack === 'either' && m.size > 1 !== !!whole) continue;
        return m;
      }
      return refuse("That piece can't move there");
    },
    apply,
    after(at, m) {
      const copy = at.slice();
      apply(copy, m);
      return copy;
    },
    path(m, now) {
      const o = m.owner;
      const out: number[] = [];
      const add = (s: number) => {
        if (s >= 0 && s < end(o)) out.push(routes[o][s]);
      };
      add(m.from);
      for (const s of walk(o, m.from, m.by, !!now?.shut?.[o]) ?? []) add(s);
      if (m.to !== m.land)
        for (const l of rules.leap?.(o, m.land) ?? NONE) {
          add(l);
          if (l === m.to) break;
        }
      return out;
    },
    threats(at, odds, now, skip) {
      const out = new Array<number>(total).fill(0);
      if (capture === 'none') return out;
      const held = new Uint8Array(top + 1);
      let any = false;
      for (let i = 0; i < total; i++) {
        const sq = square(at, i);
        if (sq >= 0 && (!safeAt[sq] || rules.sweep)) {
          held[sq] = 1;
          any = true;
        }
      }
      if (!any) return out;
      const p = new Array<number>(total).fill(0);
      const stamp = new Array<number>(total).fill(-1);
      let mark = 0;
      for (let o = 0; o < owners; o++) {
        if (skip?.(o)) continue;
        const shut = !!now?.shut?.[o];
        let found = false;
        for (const { value, p: chance } of odds) {
          mark++;
          for (let i = o * each; i < (o + 1) * each; i++) {
            const from = at[i];
            if (from === COURSE_OUT || (loop < 0 && from >= end(o))) continue;
            let twin = false;
            for (let j = o * each; j < i && !twin; j++)
              twin = at[j] === from && (!now?.may || now.may(j, value));
            if (twin) continue;
            // Most counts end on an empty square, so look there first.
            if (!rules.leap) {
              const steps = walk(o, from, value, shut);
              if (!steps) continue;
              const to = steps[steps.length - 1];
              if (to >= end(o) || !held[routes[o][to]]) continue;
            }
            const m = attempt(at, i, value, stack === 'either', now);
            if (!m) continue;
            for (const j of m.hit)
              if (stamp[j] !== mark) {
                stamp[j] = mark;
                p[j] += chance;
                found = true;
              }
          }
        }
        if (found)
          for (let j = 0; j < total; j++)
            if (p[j]) {
              out[j] = 1 - (1 - out[j]) * (1 - Math.min(1, p[j]));
              p[j] = 0;
            }
      }
      return out;
    },
  };
}

/**
 * The cells around the edge of a grid, `inset` cells in. Starts at the top
 * left and runs clockwise unless `back` is set.
 */
export function courseRing(rows: number, cols = rows, inset = 0, back = false): number[] {
  const [t, l, b, r] = [inset, inset, rows - 1 - inset, cols - 1 - inset];
  const out: number[] = [];
  const add = (y: number, x: number) => out.push(y * cols + x);
  if (t === b && l === r) return [t * cols + l];
  for (let x = l; x < r; x++) add(t, x);
  for (let y = t; y < b; y++) add(y, r);
  for (let x = r; x > l; x--) add(b, x);
  for (let y = b; y > t; y--) add(y, l);
  return back ? [out[0], ...out.slice(1).reverse()] : out;
}

/** A route that follows `ring` for `length` squares from index `from`, then takes `lane`. */
export function courseLap(
  ring: readonly number[],
  from: number,
  length = ring.length,
  lane: readonly number[] = [],
): number[] {
  const out: number[] = [];
  for (let k = 0; k < length; k++) out.push(ring[(from + k) % ring.length]);
  return out.concat(lane);
}

/**
 * Which of `places` around a board each of `seats` players takes. Two sit
 * opposite each other on a board for four.
 */
export function courseSeats(seats: number, places = 4): number[] {
  return Array.from({ length: seats }, (_, s) =>
    places % seats === 0 ? (s * places) / seats : s % places,
  );
}

export interface RaceBot<S, M> {
  moves(state: S): M[];
  /** Returns the next state and leaves `state` alone. */
  apply(state: S, move: M): S;
  /** How good `state` is for the side choosing. */
  score(state: S): number;
  over?(state: S): boolean;
  /** The side to move in `state`. */
  turn?(state: S): number;
  /** The side choosing. */
  side?: number;
  /** Outcomes of the next throw, or null while a move is due. Hard bots look through them. */
  chance?(state: S): { state: S; p: number }[] | null;
  /** True when the same side moves again in `state` with what is left of this throw. */
  more?(state: S): boolean;
  /** Names a position, so the same moves in another order are tried once. */
  key?(state: S): string;
  /** How far an easy bot's judgment strays. */
  noise?: number;
  /** How far a medium bot's judgment strays. Defaults to a share of `noise`. */
  slip?: number;
  /** Most positions a hard bot visits. Defaults to 300. */
  nodes?: number;
  strength: Strength;
  random: Random;
}

/**
 * Chooses a move in a race. Easy and medium bots weigh each move with some
 * error. Hard bots plan the rest of a turn of several moves, or look ahead
 * through the throws that may follow.
 */
export function chooseRaceMove<S, M>(root: S, o: RaceBot<S, M>): M | undefined {
  const all = o.moves(root);
  if (all.length <= 1) return all[0];
  const { strength, random } = o;
  const nodes = o.nodes ?? 300;
  if (o.more && strength !== 'easy') {
    const stray = strength === 'medium' ? (o.slip ?? (o.noise ?? 10) / 2) : 0;
    const plan: PlanOptions<S, M> = {
      moves: (s) => (s === root || (o.more!(s) && !o.over?.(s)) ? o.moves(s) : []),
      apply: o.apply,
      score: (s) => {
        if (s === root) return Number.NEGATIVE_INFINITY;
        // A turn left half played only ranks lines.
        const v = o.score(s) + (stray ? random.next() * stray : 0);
        return o.more!(s) && !o.over?.(s) && o.moves(s).length ? v - 4 * WIN : v;
      },
      nodes: strength === 'hard' ? nodes : nodes / 4,
      depth: 4,
      width: strength === 'hard' ? 5 : 3,
      key: o.key,
      random,
    };
    return planTurn(root, plan).moves[0] ?? all[0];
  }
  if (strength === 'hard' && o.chance) {
    const found = search<S, M>(root, {
      moves: o.moves,
      apply: o.apply,
      score: o.score,
      over: o.over,
      turn: o.turn as ((s: S) => Seat) | undefined,
      seat: o.side,
      chance: o.chance,
      nodes,
      depth: 2,
      width: 4,
      random,
    });
    return found.move ?? all[0];
  }
  const noise =
    strength === 'easy'
      ? (o.noise ?? 10)
      : strength === 'medium'
        ? (o.slip ?? (o.noise ?? 10) / 4)
        : 0;
  return bestOf(all, (m) => o.score(o.apply(root, m)) + random.next() * noise, random);
}

/**
 * One number for how `side` stands: its own worth less that of its rivals,
 * the strongest rival counting most. `worth` is each side's.
 */
export function raceLead(worth: readonly number[], side: number): number {
  let best = Number.NEGATIVE_INFINITY;
  let sum = 0;
  for (let s = 0; s < worth.length; s++) {
    if (s === side) continue;
    sum += worth[s];
    if (worth[s] > best) best = worth[s];
  }
  return worth[side] - (0.6 * best + (0.4 * sum) / Math.max(1, worth.length - 1));
}

/**
 * `raceTurns` for a game whose number of seats varies. Call the result with
 * the state to get the turns for that table.
 */
export function courseTurns<S extends Race>(
  seats: (state: S) => number,
  rules: Omit<RaceRules<S>, 'seats'>,
) {
  const made: ReturnType<typeof raceTurns<S>>[] = [];
  return (state: S) => {
    const n = seats(state);
    made[n] ??= raceTurns<S>({ ...rules, seats: n });
    return made[n];
  };
}

/** Keeps one value per key, such as a course for each table size. */
export function courseFor<T>(make: (seats: number, each: number) => T) {
  const made = new Map<string, T>();
  return (seats: number, each = 0): T => {
    const key = `${seats}:${each}`;
    let v = made.get(key);
    if (v === undefined) {
      v = make(seats, each);
      made.set(key, v);
    }
    return v;
  };
}

type Spot = readonly [x: number, y: number];

/** Where a course is drawn. Cells are numbered as squares, then bases, then homes. */
export interface CourseLayout {
  width: number;
  height: number;
  at: readonly Spot[];
  /** How many cells are squares. */
  squares: number;
  /** The cell of each owner's base. */
  bases: readonly number[];
  /** The cell of each owner's home. */
  homes: readonly number[];
  /** Moves a point given to `courseLayout` to where it is drawn now. */
  place(x: number, y: number): [number, number];
}

/**
 * Lays a course out for `CourseBoard` and `miniCourse`. `squares[i]` is where
 * square `i` sits, one unit from its neighbors. Bases and homes are given per
 * owner, and several owners may share one spot. A number in place of a spot
 * uses that square, which should lie on no route. The whole is shifted to
 * leave `margin` around it.
 */
export function courseLayout(
  squares: readonly Spot[],
  o: {
    bases?: readonly (Spot | number)[];
    homes?: readonly (Spot | number)[];
    margin?: number;
  } = {},
): CourseLayout {
  const at: Spot[] = squares.slice();
  const extra = (list: readonly (Spot | number)[] | undefined) =>
    (list ?? []).map((p) => {
      if (typeof p === 'number') return p;
      for (let i = squares.length; i < at.length; i++)
        if (at[i][0] === p[0] && at[i][1] === p[1]) return i;
      at.push(p);
      return at.length - 1;
    });
  const bases = extra(o.bases);
  const homes = extra(o.homes);
  const m = o.margin ?? 0.75;
  const xs = at.map((p) => p[0]);
  const ys = at.map((p) => p[1]);
  const [x0, y0] = [Math.min(...xs) - m, Math.min(...ys) - m];
  const round = (n: number) => Math.round(n * 1000) / 1000;
  const place = (x: number, y: number): [number, number] => [round(x - x0), round(y - y0)];
  return {
    width: round(Math.max(...xs) + m - x0),
    height: round(Math.max(...ys) + m - y0),
    at: at.map(([x, y]) => place(x, y)),
    squares: squares.length,
    bases,
    homes,
    place,
  };
}

/** The layout turned clockwise by `quarters` quarter turns. */
export function turnCourse(l: CourseLayout, quarters: number): CourseLayout {
  const q = ((quarters % 4) + 4) % 4;
  if (!q) return l;
  const { width: w, height: h } = l;
  const turn = ([x, y]: Spot): [number, number] =>
    q === 1 ? [h - y, x] : q === 2 ? [w - x, h - y] : [y, w - x];
  return {
    ...l,
    width: q % 2 ? h : w,
    height: q % 2 ? w : h,
    at: l.at.map(turn),
    place: (x, y) => turn(l.place(x, y)),
  };
}

/** The cell that shows step `step` of an owner's route, or -1. */
export function courseCell(c: RaceCourse, l: CourseLayout, owner: number, step: number): number {
  if (step === COURSE_BASE) return l.bases[owner] ?? -1;
  if (step < 0) return -1;
  const sq = c.squareAt(owner, step);
  return sq >= 0 ? sq : (l.homes[owner] ?? -1);
}

/** What cell `i` of a layout holds. */
export const courseWhere = (l: CourseLayout, i: number): 'track' | 'base' | 'home' =>
  l.bases.includes(i) ? 'base' : l.homes.includes(i) ? 'home' : 'track';

/** The cells a move passes through, base and home included. */
export function coursePath(c: RaceCourse, l: CourseLayout, m: CourseMove, now?: CourseNow) {
  const out = c.path(m, now);
  const from = m.from === COURSE_BASE ? courseCell(c, l, m.owner, m.from) : -1;
  const to = !c.loops && m.to >= c.end(m.owner) ? courseCell(c, l, m.owner, m.to) : -1;
  if (from >= 0) out.unshift(from);
  if (to >= 0) out.push(to);
  return out;
}

/** The pieces each cell holds, in the order of the layout. */
export function courseCells(c: RaceCourse, l: CourseLayout, at: readonly number[]): number[][] {
  const out: number[][] = l.at.map(() => []);
  for (let i = 0; i < at.length; i++) {
    const cell = courseCell(c, l, c.owner(i), at[i]);
    if (cell >= 0) out[cell].push(i);
  }
  return out;
}

/** Every pair of squares that follow each other on some route, once each. */
export function courseLinks(c: RaceCourse): [number, number][] {
  const seen = new Set<string>();
  const out: [number, number][] = [];
  const add = (a: number, b: number) => {
    const key = a < b ? `${a},${b}` : `${b},${a}`;
    if (a === b || seen.has(key)) return;
    seen.add(key);
    out.push([a, b]);
  };
  for (const r of c.routes) for (let k = 1; k < r.length; k++) add(r[k - 1], r[k]);
  for (const [a, b] of c.joins) add(a, b);
  return out;
}

/** The quarter turns that bring cell `cell` of a layout to the bottom of the board. */
export function courseFacing(l: CourseLayout, cell: number): number {
  const [x, y] = l.at[cell] ?? [l.width / 2, l.height];
  const dx = x - l.width / 2;
  const dy = y - l.height / 2;
  if (Math.abs(dy) >= Math.abs(dx)) return dy >= 0 ? 0 : 2;
  return dx > 0 ? 1 : 3;
}
