// Turns where players keep some dice and roll the rest again, and short
// matches of rounds scored with penalties, lives, or points.
import type { Move, Random, Result, ScoreBoard, Seat } from '../api';
import { refuse } from '../core';
import type {
  MiniA11y,
  MiniContext,
  MiniIcon,
  MiniMove,
  MiniPart,
  MiniSet,
  MiniTarget,
} from '../mini/types';
import type { Summary } from '../summary';
import { diceThrows, type Faces, type Odds, rollDice } from './dice';
import { isSeat, seatOrder } from './roles';

// Reading dice

/** How many dice show each face: `faceCounts([2, 2, 5])[2]` is 2. */
export function faceCounts(dice: readonly number[], faces = 6): number[] {
  const out: number[] = [];
  for (let f = 0; f <= faces; f++) out.push(0);
  for (const d of dice) out[d] = (out[d] ?? 0) + 1;
  return out;
}

/**
 * Every different way to keep between `least` and `most` of these dice, as
 * lists of indexes. Dice showing the same face count as one choice.
 */
export function keepSets(dice: readonly number[], least = 0, most = dice.length): number[][] {
  const groups: number[][] = [];
  const faces = [...new Set(dice)].sort((a, b) => a - b);
  for (const f of faces) groups.push(dice.flatMap((d, i) => (d === f ? [i] : [])));
  const out: number[][] = [];
  const walk = (g: number, now: number[]) => {
    if (g === groups.length) {
      if (now.length >= least) out.push(now.slice().sort((a, b) => a - b));
      return;
    }
    for (let n = 0; n <= groups[g].length && now.length + n <= most; n++)
      walk(g + 1, now.concat(groups[g].slice(0, n)));
  };
  walk(0, []);
  return out;
}

/**
 * What a hand of dice may become when `kept` stay and `count` more are rolled,
 * scored by `worth`, lowest first. For bots weighing whether to roll again.
 * Keep `count` to 4 or fewer.
 */
export function rerollOdds(
  kept: readonly number[],
  count: number,
  worth: (dice: number[]) => number,
  faces: Faces = 6,
): Odds<number>[] {
  const found = new Map<number, number>();
  for (const t of diceThrows(count, faces)) {
    const v = worth(kept.concat(t.value));
    found.set(v, (found.get(v) ?? 0) + t.p);
  }
  return [...found].sort((a, b) => a[0] - b[0]).map(([value, p]) => ({ value, p }));
}

// Rerolling

/** One turn of rolling dice, keeping some, and rolling the rest. Keep it in state. */
export interface Reroll {
  /** How many dice the turn uses. */
  count: number;
  /** Every die. Empty before the first roll. */
  dice: number[];
  /** Whether each die is kept. */
  kept: boolean[];
  /** Whether kept dice stay kept for the rest of the turn. */
  lock: boolean;
  /** Fewest dice to keep before rolling again. */
  least: number;
  /** Rolls made this turn. */
  rolls: number;
  /** Most rolls this turn. */
  limit: number;
  /** Rolls made in the whole match, so views can tumble each one. */
  throws: number;
  /** With `lock`, how many dice at the front stayed put on the last roll. */
  still?: number;
}

export interface RerollRules {
  /** How many dice. Defaults to 5. */
  dice?: number;
  /** Most rolls in a turn. Defaults to 3, or one per die with `lock`. */
  rolls?: number;
  faces?: Faces;
  /**
   * Kept dice stay kept and gather at the front. By default players choose
   * afresh on every roll and dice stay in place.
   */
  lock?: boolean;
  /** Fewest dice to keep before each further roll. Defaults to 1 with `lock`, else 0. */
  least?: number;
  /** Sorts the dice rolled each time, highest first. */
  sort?: boolean;
  /** Why these dice may not be kept, such as "Every die you keep must score". */
  check?: (dice: number[], turn: Reroll) => string | null | undefined | false;
}

/** Indexes of the dice a player may still choose. */
export const openDice = (t: Reroll): number[] =>
  t.dice.flatMap((_, i) => (t.lock && t.kept[i] ? [] : [i]));

/** The faces of the kept dice. */
export const keptDice = (t: Reroll): number[] => t.dice.filter((_, i) => t.kept[i]);

/** Rolls left this turn. */
export const rollsLeft = (t: Reroll): number =>
  t.lock && t.dice.length && openDice(t).length <= t.least ? 0 : Math.max(0, t.limit - t.rolls);

/**
 * Runs a turn of keeping dice and rolling the rest. Create it once at the top
 * of the file. `keep` arguments are lists of indexes into `dice`. Every
 * function changes the turn in place.
 */
export function rerollTurn(rules: RerollRules = {}) {
  const count = rules.dice ?? 5;
  const lock = !!rules.lock;
  const least = rules.least ?? (lock ? 1 : 0);
  const limit = rules.rolls ?? (lock ? count : 3);
  const faces = rules.faces ?? 6;

  const read = (t: Reroll, keep: unknown): number[] => {
    if (!t.dice.length) refuse('Roll first');
    const given = keep ?? [];
    if (!Array.isArray(given) || given.length > t.dice.length) refuse('Choose dice to keep');
    const out: number[] = [];
    for (const i of given as unknown[]) {
      if (!Number.isInteger(i) || (i as number) < 0 || (i as number) >= t.dice.length)
        refuse('There is no such die');
      const at = i as number;
      if (out.includes(at)) refuse('Choose each die once');
      if (t.lock && t.kept[at]) refuse('That die is already kept');
      out.push(at);
    }
    if (out.length < t.least)
      refuse(t.least === 1 ? 'Keep at least one die' : `Keep at least ${t.least} dice`);
    const why = rules.check?.(
      out.map((i) => t.dice[i]),
      t,
    );
    if (why) refuse(why);
    return out.sort((a, b) => a - b);
  };

  const hold = (t: Reroll, picked: number[]): number[] => {
    const chosen = picked.map((i) => t.dice[i]);
    if (t.lock) {
      const before = keptDice(t).concat(chosen);
      const rest = t.dice.filter((_, i) => !t.kept[i] && !picked.includes(i));
      t.dice = before.concat(rest);
      t.kept = t.dice.map((_, i) => i < before.length);
    } else t.kept = t.dice.map((_, i) => picked.includes(i));
    return chosen;
  };

  const start = (rolls = limit): Reroll => ({
    count,
    dice: [],
    kept: [],
    lock,
    least,
    rolls: 0,
    limit: rolls,
    throws: 0,
  });

  return {
    /** A turn before its first roll. `rolls` replaces the usual limit. */
    start,
    /** Clears the turn for the next player. `still` stays, so the last dice can tumble. */
    reset(t: Reroll, rolls = limit) {
      Object.assign(t, start(rolls), { throws: t.throws });
    },
    /**
     * Keeps the dice at `keep` and rolls the rest. The first roll keeps none.
     * Returns the faces kept this time. `drawn` supplies the new faces, one
     * per place, in place of `random`.
     */
    roll(t: Reroll, keep: unknown, random: Random, drawn?: readonly number[]): number[] {
      let chosen: number[] = [];
      if (!t.dice.length) {
        if (keep != null && (!Array.isArray(keep) || keep.length))
          refuse('Roll before keeping dice');
        if (t.limit < 1) refuse('No rolls left');
        t.dice = Array<number>(t.count).fill(0);
        t.kept = t.dice.map(() => false);
        if (t.lock) t.still = 0;
      } else {
        if (t.rolls >= t.limit) refuse('No rolls left');
        const picked = read(t, keep);
        const held = picked.length + (t.lock ? keptDice(t).length : 0);
        if (held >= t.dice.length) refuse('Leave at least one die to roll');
        chosen = hold(t, picked);
        if (t.lock) t.still = held;
      }
      const fresh = drawn ?? rollDice(random, t.count, faces);
      const open = t.dice.flatMap((_, i) => (t.kept[i] ? [] : [i]));
      const now = open.map((i) => fresh[i]);
      if (rules.sort) now.sort((a, b) => b - a);
      open.forEach((i, k) => {
        t.dice[i] = now[k];
      });
      t.rolls++;
      t.throws++;
      return chosen;
    },
    /** Keeps the dice at `keep` without rolling, as when ending a turn. Returns their faces. */
    keep: (t: Reroll, keep: unknown): number[] => hold(t, read(t, keep)),
    /** Every different choice of dice to keep now, for bots. */
    choices(t: Reroll, most?: number): number[][] {
      const open = openDice(t);
      const free = open.map((i) => t.dice[i]);
      return keepSets(free, t.least, most ?? free.length)
        .filter(
          (set) =>
            !rules.check?.(
              set.map((i) => free[i]),
              t,
            ),
        )
        .map((set) => set.map((i) => open[i]));
    },
  };
}

// Rounds

/** `penalties`: fewest wins. `lives`: most left wins. `points`: most wins. */
export type RoundScoring = 'penalties' | 'lives' | 'points';

/** A match of a few rounds. Keep it in state. Nobody is knocked out along the way. */
export interface RoundTally {
  scoring: RoundScoring;
  /** The current round, from 1. */
  round: number;
  /** Most rounds played. */
  rounds: number;
  /** What every seat started with. */
  start: number;
  /** The match ends after a round in which any score reaches this. */
  stop: number | null;
  /** Whether the next seat opens each round. */
  rotate: boolean;
  /** Who opened this round. */
  lead: Seat;
  turn: Seat;
  /** Turns finished this round. */
  taken: number;
  scores: number[];
  /** How each score has changed so far this round. */
  change: number[];
  /** How each score changed in every finished round. */
  past: number[][];
  over: boolean;
}

export interface RoundRules {
  /** Most rounds played. */
  rounds: number;
  /** Defaults to `penalties`. */
  scoring?: RoundScoring;
  /** What each seat starts with. Defaults to 3 for lives and 0 otherwise. */
  start?: number;
  /**
   * Ends the match early, after the round in which a score reaches this.
   * Defaults to 0 for lives. Scores never pass a `stop` below `start`.
   */
  stop?: number | null;
  /** Who opens the first round. */
  lead?: Seat;
  /** The next seat opens each round. Off by default. */
  rotate?: boolean;
}

const zeros = (n: number) => Array<number>(n).fill(0);

/** Starts a match of rounds: `startRounds(seats, { rounds: 5 })`. */
export function startRounds(seats: number, rules: RoundRules): RoundTally {
  const scoring = rules.scoring ?? 'penalties';
  const start = rules.start ?? (scoring === 'lives' ? 3 : 0);
  const lead = rules.lead ?? 0;
  return {
    scoring,
    round: 1,
    rounds: Math.max(1, rules.rounds),
    start,
    stop: rules.stop === undefined ? (scoring === 'lives' ? 0 : null) : rules.stop,
    rotate: !!rules.rotate,
    lead,
    turn: lead,
    taken: 0,
    scores: zeros(seats).fill(start),
    change: zeros(seats),
    past: [],
    over: false,
  };
}

function shift(t: RoundTally, seat: Seat, by: number): number {
  const floor = t.stop !== null && t.stop < t.start ? t.stop : -Infinity;
  const next = Math.max(floor, t.scores[seat] + by);
  const moved = next - t.scores[seat];
  t.scores[seat] = next;
  t.change[seat] += moved;
  return moved;
}

/** Adds penalties, or takes away lives or points. Returns how many counted. */
export const penalize = (t: RoundTally, seat: Seat, n = 1): number =>
  Math.abs(shift(t, seat, t.scoring === 'penalties' ? n : -n));

/** Takes penalties away, or adds lives or points. Returns how many counted. */
export const reward = (t: RoundTally, seat: Seat, n = 1): number =>
  Math.abs(shift(t, seat, t.scoring === 'penalties' ? -n : n));

/** Moves up to `n` from one seat's score to another's, as when handing over tokens. Returns how many moved. */
export function handOver(t: RoundTally, from: Seat, to: Seat, n: number): number {
  const moved = -shift(t, from, -Math.max(0, Math.min(n, t.scores[from])));
  shift(t, to, moved);
  return moved || 0;
}

/** Whether a score has reached `stop`. */
export const reachedStop = (t: RoundTally): boolean => {
  const stop = t.stop;
  if (stop === null) return false;
  return t.scores.some((s) => (stop < t.start ? s <= stop : s >= stop));
};

/** The seat after `seat`, which defaults to the one whose turn it is. */
export const seatAfter = (t: RoundTally, seat: Seat = t.turn): Seat => (seat + 1) % t.scores.length;

/** Every other seat, in order after `seat`. */
export const rivalsOf = (t: RoundTally, seat: Seat = t.turn): Seat[] =>
  seatOrder(t.scores.length, seat).slice(1);

/** Checks a rival chosen in a move and returns that seat. */
export function readRival(t: RoundTally, seat: Seat, value: unknown): Seat {
  if (!isSeat(value, t.scores.length) || value === seat) refuse('Choose another player');
  return value;
}

/** Closes the round and opens the next, led by `lead`. Returns true when the match is over. */
export function closeRound(t: RoundTally, lead?: Seat): boolean {
  if (t.over) return true;
  t.past.push(t.change);
  t.change = zeros(t.scores.length);
  t.taken = 0;
  if (t.round >= t.rounds || reachedStop(t)) {
    t.over = true;
    return true;
  }
  t.round++;
  t.lead = lead ?? (t.rotate ? seatAfter(t, t.lead) : t.lead);
  t.turn = t.lead;
  return false;
}

/**
 * Passes the turn on. After every seat has had one, closes the round and
 * returns true. `lead` then opens the next round.
 */
export function endTurn(t: RoundTally, lead?: Seat): boolean {
  t.taken++;
  if (t.taken >= t.scores.length) {
    closeRound(t, lead);
    return true;
  }
  t.turn = seatAfter(t);
  return false;
}

/** Whether the seat to move takes the round's last turn. */
export const lastTurn = (t: RoundTally): boolean => t.taken === t.scores.length - 1;

/** Whether `seat` has finished its turn this round. */
export const hasPlayed = (t: RoundTally, seat: Seat): boolean => {
  const n = t.scores.length;
  return (seat - t.lead + n) % n < t.taken;
};

/** The seats with the best score, or the worst with `worst`. */
export function roundLeaders(t: RoundTally, worst = false): Seat[] {
  const low = (t.scoring === 'penalties') !== worst;
  const mark = low ? Math.min(...t.scores) : Math.max(...t.scores);
  return t.scores.flatMap((s, i) => (s === mark ? [i] : []));
}

/** The result once the rounds are over, for `end`. */
export function roundsResult(t: RoundTally, label?: string): Result | null {
  if (!t.over) return null;
  const winners = roundLeaders(t);
  return label === undefined ? { winners } : { winners, label };
}

/** Counts a weekly win at tables of two or more people: `boards: { wins: ROUND_WINS }`. */
// Typed loosely so that it doesn't narrow the state `defineGame` infers.
export const ROUND_WINS: ScoreBoard<any> = {
  title: 'Most wins',
  period: 'week',
  keep: 'sum',
  forfeits: true,
  when: (_, f) => f.humans >= 2 && f.won,
  score: () => 1,
};

/** "Round 2 of 5" for a match run by `startRounds`. */
export const roundWords = (t: RoundTally): string =>
  t.stop === null
    ? t.round === t.rounds && t.rounds > 1 && !t.over
      ? 'Last round'
      : `Round ${t.round} of ${t.rounds}`
    : `Round ${t.round}`;

/** What `summary.ts` says about a match of rounds. */
export const roundsSummary = (t: RoundTally, unit?: string): Summary => ({
  scores: t.scores,
  unit: unit ?? t.scoring,
  ...(t.over
    ? {}
    : { note: t.stop === null ? `Round ${t.round} of ${t.rounds}` : `Round ${t.round}` }),
});

// Mini views

/** A mini pick among the dice of a turn. `sets` defaults to every choice that leaves a die to roll. */
export function miniKeep(
  t: Reroll,
  move: string,
  o: {
    submit: MiniTarget;
    sets?: number[][];
    start?: number[];
    a11y?: string | MiniA11y;
    /** Words for one set, given the faces it keeps. */
    each?: (faces: number[], set: number[]) => Omit<MiniSet, 'set'>;
  },
): MiniMove {
  const open = openDice(t);
  const free = open.map((i) => t.dice[i]);
  const sets =
    o.sets ??
    keepSets(free, t.least, free.length - 1)
      .slice(0, 120)
      .map((set) => set.map((i) => open[i]));
  const alike = [...new Set(free)]
    .map((f) => open.filter((i) => t.dice[i] === f))
    .filter((g) => g.length > 1);
  return {
    pick: {
      from: open,
      submit: o.submit,
      move: [move, '$mini'],
      alike,
      start: o.start ?? (t.lock ? [] : open.filter((i) => t.kept[i])),
      ...(o.a11y ? { a11y: o.a11y } : {}),
      sets: sets.map((set) => {
        const faces = set.map((i) => t.dice[i]);
        return { set, ...(o.each?.(faces, set) ?? {}) };
      }),
    },
  };
}

/**
 * The dice and rolling moves of a turn run by `rerollTurn`, for a mini view.
 * The first roll plays itself. `submit` is the button that rolls, and the
 * move is `[move, keep]`.
 */
export function miniReroll(
  t: Reroll,
  ctx: Pick<MiniContext, 'myTurn' | 'result'>,
  o: {
    submit: MiniTarget;
    /** Defaults to `roll`. */
    move?: string;
    /** Dice shown faded before the first roll. */
    last?: readonly number[] | null;
    sets?: number[][];
    start?: number[];
    a11y?: string | MiniA11y;
    each?: (faces: number[], set: number[]) => Omit<MiniSet, 'set'>;
    /** False leaves out every move, as while the dice only wait. */
    rolling?: boolean;
    /** The next roll keeps nothing and plays itself. */
    forced?: boolean;
    total?: boolean | number;
  },
): { part: MiniPart; moves: MiniMove[] } {
  const move = o.move ?? 'roll';
  const live = t.dice.length > 0;
  const dice = live ? t.dice : (o.last ?? []).slice();
  const held = t.dice.flatMap((_, i) => (t.kept[i] ? [i] : []));
  const left = rollsLeft(t);
  const moves: MiniMove[] = [];
  const acting = ctx.myTurn && !ctx.result && o.rolling !== false && left > 0;
  const picking = acting && live && !o.forced;
  if (acting && !picking)
    moves.push({ auto: [move, []] as Move, to: o.submit, a11y: 'Roll the dice' });
  if (picking) {
    const open = openDice(t).length;
    moves.push(
      miniKeep(t, move, {
        submit: o.submit,
        sets: o.sets,
        start: o.start,
        a11y: o.a11y ?? { label: 'Keep these dice and roll the rest', icon: 'roll' },
        each:
          o.each ??
          ((faces) => ({
            a11y: {
              label: faces.length
                ? `Keep ${faces.join(', ')} and reroll ${open - faces.length}`
                : `Reroll all ${open} dice`,
              icon: 'roll',
              about: [!t.lock && (left === 1 ? 'your last roll' : `${left} rolls left`)],
            },
          })),
      }),
    );
  }
  return {
    part: {
      a11y: live ? 'Dice' : dice.length ? 'Dice from the last turn' : 'Dice',
      dice: {
        dice,
        most: t.count,
        ...(live && t.lock && !o.forced ? { dim: held } : {}),
        ...(live && (!t.lock || o.forced) && !picking && held.length ? { kept: held } : {}),
        ...(!live && dice.length ? { dim: dice.map((_, i) => i) } : {}),
        ...(o.total !== undefined && live ? { total: o.total } : {}),
      },
    },
    moves,
  };
}

/** Chooses one of the other players in a mini view. The move is `[move, seat]`. */
export function miniRival(
  t: RoundTally,
  ctx: Pick<MiniContext, 'me' | 'myTurn' | 'result'>,
  move: string,
  o: {
    /** What choosing does, such as "Give 6 penalties to". */
    label: string;
    icon?: MiniIcon;
    /** Who chooses. Defaults to the seat to move. */
    seat?: Seat;
  },
): { part: MiniPart; moves: MiniMove[] } {
  const rivals = rivalsOf(t, o.seat ?? t.turn);
  return {
    part: {
      id: 'rivals',
      a11y: 'Other players',
      roster: { players: rivals.map((seat) => ({ seat, tag: String(t.scores[seat]) })) },
    },
    moves:
      ctx.myTurn && !ctx.result
        ? rivals.map((seat) => ({
            to: `rivals:${seat}`,
            move: [move, seat] as Move,
            a11y: {
              label: `${o.label} {${seat}}`,
              icon: o.icon ?? 'choose',
              value: t.scores[seat],
              about: [`has ${t.scores[seat]} ${t.scoring}`],
            },
          }))
        : [],
  };
}
