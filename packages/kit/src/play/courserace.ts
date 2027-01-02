// A whole race on a course: throws, moves, extra turns, and the computer's choice.
import type {
  BotContext,
  MoveContext,
  Random,
  Result,
  ScoreBoard,
  Seat,
  Setting,
  Strength,
} from '../api';
import { refuse } from '../core';
import {
  type CourseMove,
  type CourseNow,
  chooseRaceMove,
  courseTurns,
  type RaceCourse,
  raceLead,
} from './course';
import { type Odds, type Race, raceStart, sumDice } from './dice';
import { WIN } from './search';

/** The latest move of a race, as kept in state. */
export interface CourseLast extends CourseMove {
  /** The seat that made it. */
  seat: Seat;
  /** The owner of the first piece captured, or -1. */
  victim: number;
  /** The squares captured pieces stood on. */
  struck: number[];
  /** Whether this turn has earned another throw. */
  again: boolean;
}

/** The state a `courseRace` keeps. Extend it with whatever else the game needs. */
export interface CourseState extends Race {
  seats: number;
  /** Where each piece stands. */
  at: number[];
  /** Which dice of the throw are played, when dice are played one by one. */
  spent: boolean[];
  /** Whether this turn has earned another throw. */
  bonus: boolean;
  last: CourseLast | null;
  /** Moves made so far. */
  plies: number;
}

/** What a `move` carries: the piece, the count, and 1 when several pieces move together. */
export type CourseArgs = [piece: number, by: number, whole: number];

export const courseArgs = (m: CourseMove): CourseArgs => [m.piece, m.by, m.size > 1 ? 1 : 0];

/** Counts a weekly win for each winner of a race at a table of two or more people. */
export const RACE_WINS: ScoreBoard<any> = {
  title: 'Most wins',
  period: 'week',
  keep: 'sum',
  forfeits: true,
  when: (_, f) => f.humans >= 2 && f.won,
  score: () => 1,
};

export interface CourseRaceRules<S extends CourseState> {
  course(s: S): RaceCourse;
  roll(random: Random, s: S): number[];
  /** The count a throw gives. Defaults to the sum of the dice. */
  count?(dice: readonly number[]): number;
  /** Plays each die by itself. `sum` also lets one piece move the total of two dice in one go. */
  split?: boolean | 'sum';
  /** The owners `seat` moves. Defaults to the owner numbered as the seat. */
  who?(s: S, seat: Seat): number | readonly number[];
  now?(s: S): CourseNow | undefined;
  /** Narrows or adds to the moves on offer. */
  moves?(s: S, moves: CourseMove[], counts: readonly number[]): CourseMove[];
  /** Makes a move in place. Defaults to the course's `apply`. */
  apply?(s: S, m: CourseMove): void;
  /** Runs after each move, while `s.dice` still holds the throw. Return true to earn another throw. */
  played?(s: S, m: CourseLast): boolean | undefined;
  /** The side that has won, or -1. Defaults to the course's `winner`. */
  winner?(s: S): number;
  /** After this many moves the side furthest along wins. Defaults to 600. */
  limit?: number;
  /** The result when `side` wins, or -1 for a draw. Defaults to every seat on that side. */
  result?(s: S, side: number): Result;
  bot: CourseBot<S>;
}

export interface CourseBot<S extends CourseState> {
  /** The counts one throw offers, with their chances. */
  odds: readonly Odds<number>[];
  /** What each piece on the track is worth beyond the steps it has covered. Defaults to 4. */
  entry?: number;
  /** Extra worth of a piece at home. Defaults to 4. */
  finish?: number;
  /** How much the risk of capture counts. Defaults to 1. */
  risk?: number;
  /** Worth of moving next. Defaults to 3. */
  tempo?: number;
  /** Adds to the worth of one piece. */
  piece?(s: S, piece: number, worth: number): number;
  /** Adds to the worth of each side. */
  extra?(s: S, worth: number[]): void;
  /** Replaces the whole judgment of each side. */
  worth?(s: S, careful: boolean): number[];
  /** Names whatever else tells positions apart when planning a turn of several moves. */
  key?(s: S): string;
  /** Whether hard bots look ahead through the next throw. Defaults to on for up to 12 counts. */
  ahead?: boolean;
  /** How far an easy bot strays. Defaults to 12. */
  noise?: number;
  /** How far a medium bot strays. Defaults to a share of `noise`. */
  slip?: number;
  /** Most positions a hard bot visits. Defaults to 160. */
  nodes?: number;
}

export interface CourseRace<S extends CourseState> {
  /** A fresh state with the first throw made. Give `at` to place pieces yourself. */
  start(seats: number, rest: Omit<S, keyof CourseState> & { at?: number[] }, random: Random): S;
  course(s: S): RaceCourse;
  now(s: S): CourseNow | undefined;
  /** The count a throw gives. */
  count(dice: readonly number[]): number;
  /** Whether dice are played one by one. */
  readonly split: boolean;
  /** The counts left to play. */
  counts(s: S): number[];
  /** Every move open now. */
  moves(s: S): CourseMove[];
  /** The owners `seat` moves. */
  who(s: S, seat: Seat): readonly number[];
  /** The side `seat` plays for. */
  side(s: S, seat: Seat): number;
  /** The first seat that plays for `owner`. */
  seat(s: S, owner: number): Seat;
  /** Pieces home, or still in play on a course that loops, for each seat's side. */
  scores(s: S): number[];
  /** Makes a move in place, then passes the turn or throws again. */
  play(s: S, m: CourseMove, random: Random): void;
  /** Passes the turn on, or throws again, once nothing is left to play. */
  settle(s: S, random: Random): void;
  /** The side that won, -1 for a draw at the limit, or null while play goes on. */
  outcome(s: S): number | null;
  choose(s: S, strength: Strength, random: Random): CourseMove | undefined;
  /** Whether the latest move earned the throw now waiting. */
  again(s: S): boolean;
  /** `turn`, `moves`, `end`, `bot`, and `boards` to spread into `defineGame`. */
  game: {
    turn(s: S): Seat;
    moves: {
      roll(s: S, args: any, ctx: MoveContext): void;
      move(s: S, args: CourseArgs, ctx: MoveContext): void;
    };
    end(s: S): Result | null;
    bot(s: S, ctx: BotContext): ['roll'] | ['move', CourseArgs];
    boards: { wins: ScoreBoard<any> };
  };
}

/** A copy of plain data, for trying moves out. */
function copy<T>(v: T): T {
  if (Array.isArray(v)) return v.map(copy) as T;
  if (v && typeof v === 'object') {
    const out: Record<string, unknown> = {};
    for (const k in v) out[k] = copy((v as Record<string, unknown>)[k]);
    return out as T;
  }
  return v;
}

/**
 * Runs a race on a `raceCourse`. Throws happen by themselves and pass when
 * nothing can move. Spread `game` into `defineGame` and draw it with `CourseBoard`.
 */
export function courseRace<S extends CourseState>(r: CourseRaceRules<S>): CourseRace<S> {
  const count = r.count ?? sumDice;
  const limit = r.limit ?? 600;
  const now = (s: S) => r.now?.(s);
  const who = (s: S, seat: Seat): readonly number[] => {
    const w = r.who ? r.who(s, seat) : seat;
    return typeof w === 'number' ? [w] : w;
  };
  const side = (s: S, seat: Seat) => r.course(s).side(who(s, seat)[0]);
  const seatOf = (s: S, owner: number) => {
    if (!r.who) return owner;
    for (let k = 0; k < s.seats; k++) if (who(s, k)[0] === owner) return k;
    for (let k = 0; k < s.seats; k++) if (who(s, k).includes(owner)) return k;
    return owner % s.seats;
  };

  // Throws imagined by a bot hold their count as the only die.
  const imagined = new WeakSet<object>();
  const counts = (s: S) => {
    if (!s.dice.length) return [];
    if (imagined.has(s.dice)) return s.dice;
    if (!r.split) return [count(s.dice)];
    const l = s.dice.filter((_, i) => !s.spent[i]);
    return r.split === 'sum' && l.length === 2 && l[0] !== l[1] ? [...l, l[0] + l[1]] : l;
  };
  const moves = (s: S) => {
    const c = counts(s);
    if (!c.length) return [];
    const list = r.course(s).moves(s.at, who(s, s.turn), c, now(s));
    return r.moves ? r.moves(s, list, c) : list;
  };
  const turns = courseTurns<S>((s) => s.seats, {
    roll: r.roll,
    canMove: (s) => {
      s.spent = [];
      s.bonus = false;
      return moves(s).length > 0;
    },
    auto: true,
  });

  const outcome = (s: S): number | null => {
    const c = r.course(s);
    const w = r.winner ? r.winner(s) : c.winner(s.at);
    if (w >= 0) return w;
    if (s.plies < limit) return null;
    const far: number[] = [];
    for (let o = 0; o < c.owners; o++)
      far[c.side(o)] = (far[c.side(o)] ?? 0) + (c.loops ? c.alive(s.at, o) : c.progress(s.at, o));
    const top = Math.max(...far);
    return far.indexOf(top) === far.lastIndexOf(top) ? top : -1;
  };

  /** Makes the move and returns whether the turn goes on with dice left. */
  const make = (s: S, m: CourseMove): boolean => {
    const c = r.course(s);
    const struck: number[] = [];
    for (const j of m.hit) {
      const sq = c.square(s.at, j);
      if (!struck.includes(sq)) struck.push(sq);
    }
    const last: CourseLast = {
      ...m,
      seat: s.turn,
      victim: m.hit.length ? c.owner(m.hit[0]) : -1,
      struck,
      again: false,
    };
    if (r.apply) r.apply(s, m);
    else c.apply(s.at, m);
    s.plies++;
    s.last = last;
    if (r.played?.(s, last)) s.bonus = true;
    last.again = s.bonus;
    if (!r.split) return false;
    const i = s.dice.findIndex((d, k) => d === m.by && !s.spent[k]);
    s.spent = s.dice.map((_, k) => i < 0 || k === i || !!s.spent[k]);
    return moves(s).length > 0;
  };

  const settle = (s: S, random: Random) => {
    const again = s.bonus;
    s.spent = [];
    s.bonus = false;
    if (outcome(s) !== null) {
      s.dice = [];
      s.passed = [];
    } else turns(s).done(s, random, again);
  };
  const play = (s: S, m: CourseMove, random: Random) => {
    if (make(s, m) && outcome(s) === null) return;
    settle(s, random);
  };

  const b = r.bot;
  const worthOf = (s: S, careful: boolean, scale = 1): number[] => {
    if (b.worth) return b.worth(s, careful);
    const c = r.course(s);
    const out: number[] = [];
    for (let o = 0; o < c.owners; o++) out[c.side(o)] = 0;
    const risk = careful && b.risk !== 0 ? c.threats(s.at, b.odds, now(s)) : null;
    const entry = b.entry ?? 4;
    for (let i = 0; i < s.at.length; i++) {
      const o = c.owner(i);
      const step = s.at[i];
      let v = 0;
      if (step > c.start) {
        v = entry + step - c.start;
        if (!c.loops && step >= c.end(o)) v += b.finish ?? 4;
        else if (risk) v -= v * risk[i] * (b.risk ?? 1) * scale;
      }
      if (b.piece) v += b.piece(s, i, v);
      out[c.side(o)] += v;
    }
    b.extra?.(s, out);
    return out;
  };

  const choose = (s: S, strength: Strength, random: Random) => {
    const me = side(s, s.turn);
    const careful = strength !== 'easy';
    const root: S = { ...s, passed: [], thrown: null };
    const after = (x: S, m: CourseMove): S => {
      const n = copy(x);
      if (imagined.has(x.dice)) imagined.add(n.dice);
      if (!make(n, m)) {
        n.dice = [];
        n.spent = [];
        if (!n.bonus) n.turn = (n.turn + 1) % n.seats;
        n.bonus = false;
      }
      return n;
    };
    const score = (x: S) => {
      const w = outcome(x);
      if (w !== null) return w < 0 ? 0 : w === me ? WIN : -WIN;
      // After a reply has been played out, less of the risk is still to come.
      const worth = worthOf(x, careful, x.plies > s.plies + 1 && !r.split ? 0.6 : 1);
      if (!x.dice.length) worth[side(x, x.turn)] += b.tempo ?? 3;
      return raceLead(worth, me);
    };
    const ahead = !r.split && (b.ahead ?? b.odds.length <= 12);
    return chooseRaceMove<S, CourseMove>(root, {
      moves,
      apply: after,
      score,
      over: (x) => outcome(x) !== null,
      turn: (x) => side(x, x.turn),
      side: me,
      more: r.split ? (x) => x.dice.length > 0 : undefined,
      key: (x) => `${x.at.join()}|${x.spent.join()}|${x.turn}|${b.key?.(x) ?? ''}`,
      chance: ahead
        ? (x) =>
            x.dice.length
              ? null
              : b.odds.map(({ value, p }) => {
                  const dice = [value];
                  imagined.add(dice);
                  return { p, state: { ...x, dice, spent: [], bonus: false } };
                })
        : undefined,
      noise: b.noise ?? 12,
      slip: b.slip,
      nodes: b.nodes ?? 160,
      strength,
      random,
    });
  };

  return {
    start(seats, rest, random) {
      const s = {
        ...raceStart(),
        seats,
        at: [],
        spent: [],
        bonus: false,
        last: null,
        plies: 0,
        ...rest,
      } as unknown as S;
      if (!s.at.length) s.at = r.course(s).opening();
      turns(s).start(s, random);
      return s;
    },
    course: r.course,
    now,
    count,
    split: !!r.split,
    counts,
    moves,
    who,
    side,
    seat: seatOf,
    scores(s) {
      const c = r.course(s);
      return Array.from({ length: s.seats }, (_, k) => {
        let n = 0;
        for (let o = 0; o < c.owners; o++)
          if (c.side(o) === side(s, k)) n += c.loops ? c.alive(s.at, o) : c.home(s.at, o);
        return n;
      });
    },
    play,
    settle,
    outcome,
    choose,
    again: (s) =>
      !!s.last && s.last.again && s.last.seat === s.turn && !s.passed.length && !s.spent.length,
    game: {
      turn: (s) => s.turn,
      moves: {
        roll(s, _, { random }) {
          turns(s).roll(s, random);
        },
        move(s, args, { random }) {
          turns(s).ready(s);
          if (!Array.isArray(args) || !Number.isInteger(args[1])) refuse('Pick one of your pieces');
          play(s, r.course(s).find(moves(s), args[0], args[1], !!args[2]), random);
        },
      },
      end(s) {
        const w = outcome(s);
        if (w === null) return null;
        if (r.result) return r.result(s, w);
        const winners: Seat[] = [];
        if (w >= 0) for (let k = 0; k < s.seats; k++) if (side(s, k) === w) winners.push(k);
        return { winners };
      },
      bot(s, { strength, random }) {
        const m = choose(s, strength, random);
        return m ? ['move', courseArgs(m)] : ['roll'];
      },
      boards: { wins: RACE_WINS },
    },
  };
}

/** Words for the things in a race. */
export interface CourseWords {
  /** One piece and several. Defaults to `piece` and `pieces`. */
  one?: string;
  many?: string;
  /** Where pieces wait. Defaults to `base`. */
  base?: string;
  /** The verb for bringing a piece out. Defaults to `Enter`. */
  enter?: string;
  /** What a square is called. Defaults to `square`. */
  square?: string;
  /** Names a count, as for a special face. */
  face?(by: number): string;
}

/** `a piece` or `3 pieces`, in the words of a race. */
export function courseMany(n: number, w: CourseWords = {}, exact = false): string {
  const one = w.one ?? 'piece';
  return n === 1 ? `${exact ? '1' : 'a'} ${one}` : `${n} ${w.many ?? `${one}s`}`;
}

/**
 * A setting for how many pieces each player has. Read it with `courseCount`.
 * Give a description in place of `usual` to offer `Auto` first, for a count
 * that depends on how many play.
 */
export function courseCountSetting(
  label: string,
  counts: readonly number[],
  usual: number | string,
): Setting {
  const options = counts.map((n) => ({ value: String(n), label: String(n) }));
  if (typeof usual === 'string')
    return {
      type: 'choice',
      label,
      description: usual,
      options: [{ value: 'auto', label: 'Auto' }, ...options],
      default: 'auto',
    };
  return { type: 'choice', label, options, default: String(usual) };
}

/** The count chosen in a `courseCountSetting`, or `usual` when it isn't one of `counts`. */
export const courseCount = (value: unknown, counts: readonly number[], usual: number): number =>
  counts.includes(Number(value)) ? Number(value) : usual;
