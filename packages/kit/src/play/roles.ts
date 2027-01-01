// Hidden roles, secret votes, reveals, and table talk for social deduction games.
import type { Random, Result, ScoreBoard, Seat, Setting } from '../api';
import { refuse } from '../core';

// Seats

/** Whether `value` is one of `seats` seats. */
export const isSeat = (value: unknown, seats: number): value is Seat =>
  Number.isInteger(value) && (value as number) >= 0 && (value as number) < seats;

/**
 * `count` distinct seats, or between `count` and `most`, from a move's
 * argument, in seat order. Refuses anything else.
 */
export function readSeats(value: unknown, seats: number, count: number, most = count): Seat[] {
  if (!Array.isArray(value) || value.length < count || value.length > most)
    refuse(
      `Choose ${most > count ? `${count} to ${most}` : count} ${most === 1 ? 'player' : 'players'}`,
    );
  const out: Seat[] = [];
  for (const s of value) {
    if (!isSeat(s, seats)) refuse('There is no such player');
    if (out.includes(s)) refuse('Choose each player once');
    out.push(s);
  }
  return out.sort((a, b) => a - b);
}

/** Every seat once around the table, starting at `first`. */
export function seatOrder(seats: number, first: Seat = 0): Seat[] {
  const out: Seat[] = [];
  for (let k = 0; k < seats; k++) out.push((((first + k) % seats) + seats) % seats);
  return out;
}

/** The entry for a table of `seats` players, or for the nearest smaller table listed. */
export function forTable<T>(table: Record<number, T>, seats: number): T {
  const sizes = Object.keys(table)
    .map(Number)
    .sort((a, b) => a - b);
  let at = sizes[0];
  for (const n of sizes) if (n <= seats) at = n;
  return table[at];
}

// Roles

export interface HiddenRoles<R extends string, S extends string, K extends string = R> {
  /** The side each role plays for. */
  sides: Record<R, S>;
  /**
   * What the holder of `viewer` learns about the holder of `other`: that
   * role, or a vaguer mark such as their side. Null or nothing hides it.
   */
  sees?: (viewer: NoInfer<R>, other: NoInfer<R>, side: NoInfer<S>) => K | null | undefined;
}

export interface Cast<R extends string, S extends string, K extends string = R> {
  side(role: R): S;
  /** One role per seat in random order. `fill` takes the seats left over. */
  deal(seats: number, roles: readonly R[], fill: R, random: Random): R[];
  /** The seats on `side`. */
  members(roles: readonly R[], side: S): Seat[];
  /**
   * What `me` may see of each seat, for `view`: their own role, what it
   * learns of others, and null elsewhere. `open` shows every role, or those
   * a function picks. A function may also return a mark to show in place of what `me` knows.
   */
  see(
    roles: readonly R[],
    me: Seat | null,
    open?: boolean | ((seat: Seat) => boolean | R | K | null),
  ): (R | K | null)[];
  /** A win for everyone on `side`. */
  win(roles: readonly R[], side: S, label?: string): Result;
}

/** The roles of a hidden-role game: who plays for which side and who knows whom. */
export function hiddenRoles<R extends string, S extends string, K extends string = R>(
  o: HiddenRoles<R, S, K>,
): Cast<R, S, K> {
  const side = (role: R) => o.sides[role];
  const members = (roles: readonly R[], s: S) =>
    roles.flatMap((r, i) => (side(r) === s ? [i] : []));
  return {
    side,
    deal(seats, roles, fill, random) {
      const all = roles.slice(0, seats);
      while (all.length < seats) all.push(fill);
      return random.shuffle(all);
    },
    members,
    see(roles, me, open = false) {
      return roles.map((r, i) => {
        const shown = typeof open === 'function' ? open(i) : open;
        if (shown === true || i === me) return r;
        if (shown) return shown;
        return me === null ? null : (o.sees?.(roles[me], r, side(r)) ?? null);
      });
    },
    win(roles, s, label) {
      const winners = members(roles, s);
      return label === undefined ? { winners } : { winners, label };
    },
  };
}

/** Counts a weekly win for everyone on the winning side, at tables of two or more people. */
// Typed loosely so that it doesn't narrow the state `defineGame` infers.
export const SIDE_WINS: ScoreBoard<any> = {
  title: 'Most wins',
  period: 'week',
  keep: 'sum',
  // A whole hidden side wins together, so `won` is rarely true.
  when: (_, f) => f.humans >= 2 && f.result.winners.includes(f.seat),
  score: () => 1,
};

// Votes

/** One seat's secret choice. Keep ballots in the order they were cast. */
export interface Ballot<T = Seat | null> {
  seat: Seat;
  vote: T;
}

export const hasVoted = (ballots: readonly Ballot<unknown>[], seat: Seat) =>
  ballots.some((b) => b.seat === seat);

/** Adds a seat's ballot in place. Refuses a second one. */
export function castVote<T>(ballots: Ballot<T>[], seat: Seat, vote: T) {
  if (hasVoted(ballots, seat)) refuse('You have already chosen');
  ballots.push({ seat, vote });
}

/** The voters still to choose, for `turn`. */
export const awaitingVotes = (ballots: readonly Ballot<unknown>[], voters: readonly Seat[]) =>
  voters.filter((s) => !hasVoted(ballots, s));

/** The ballots `me` may see: their own, and those of seats `shared` allows. */
export const privateVotes = <T>(
  ballots: readonly Ballot<T>[],
  me: Seat | null,
  shared?: (seat: Seat) => boolean,
): Ballot<T>[] => ballots.filter((b) => b.seat === me || (me !== null && !!shared?.(b.seat)));

/** Each seat's vote by seat, or null for a seat that cast none. Reveals who chose what. */
export function votesBySeat<T>(ballots: readonly Ballot<T>[], seats: number): (T | null)[] {
  const out: (T | null)[] = [];
  for (let i = 0; i < seats; i++) out.push(null);
  for (const b of ballots) out[b.seat] = b.vote;
  return out;
}

/** The votes alone, shuffled so that their order says nothing of who cast them. */
export const anonymousVotes = <T>(ballots: readonly Ballot<T>[], random: Random): T[] =>
  random.shuffle(ballots.map((b) => b.vote));

/** How many votes equal `value`. */
export function countVotes<T>(votes: readonly T[], value: T): number {
  let n = 0;
  for (const v of votes) if (v === value) n++;
  return n;
}

/** Whether more than half the votes are yes. A tie fails. */
export const hasMajority = (votes: readonly (boolean | null)[]) => {
  let yes = 0;
  let all = 0;
  for (const v of votes) {
    if (v === null) continue;
    all++;
    if (v) yes++;
  }
  return yes * 2 > all;
};

/**
 * The choice with the most votes, or null. A tie gives null, or with
 * `tie: 'latest'` the tied choice voted for last. With `'none'`, null votes
 * block a choice that doesn't outnumber them. With `'latest'` or `'ignore'`
 * they are left out.
 */
export function mostVotes<T>(
  votes: readonly (T | null)[],
  tie: 'none' | 'latest' | 'ignore' = 'none',
): T | null {
  const count = new Map<T, number>();
  let skipped = 0;
  for (const v of votes) {
    if (v === null) skipped++;
    else count.set(v, (count.get(v) ?? 0) + 1);
  }
  let best: T | null = null;
  if (tie === 'latest') {
    let top = 0;
    for (const v of votes) {
      if (v === null) continue;
      const c = count.get(v)!;
      if (c >= top) {
        top = c;
        best = v;
      }
    }
    return best;
  }
  let top = tie === 'ignore' ? 0 : skipped;
  for (const [v, c] of count) {
    if (c > top) {
      top = c;
      best = v;
    } else if (c === top) best = null;
  }
  return best;
}

// Talk

/** What one player says they think of another. */
export interface Stance {
  kind: 'suspect' | 'trust';
  target: Seat;
}

/** The setting `talk`: statements on screen, which computer players read, or talk out loud. */
export function discussionSetting(statements = 'Statements on screen'): Setting {
  return {
    type: 'choice',
    label: 'Discussion',
    description: 'Choose "Out loud only" to skip statements when everyone can talk.',
    options: [
      { value: 'turns', label: statements },
      { value: 'aloud', label: 'Out loud only' },
    ],
    default: 'turns',
  };
}

/**
 * An optional setting that keeps a game's full record in view during play.
 * Name it `record`, as in `settings: { record: recordSetting() }`. Offer it
 * only where remembering past rounds is central to the game.
 */
export function recordSetting(label = 'Show past rounds during play'): Setting {
  return {
    type: 'toggle',
    label,
    description: 'Keeps the full record in view. Otherwise it waits until the game ends.',
    default: false,
  };
}

/** A statement's argument as an object. Refuses anything else. */
export function readStatement(value: unknown): Record<string, any> {
  if (typeof value !== 'object' || value === null || Array.isArray(value))
    refuse('Say something or stay quiet');
  return value as Record<string, any>;
}

/** A checked stance from a statement, or null when none was given. */
export function readStance(value: unknown, seats: number): Stance | null {
  if (value == null) return null;
  const { kind, target } = (typeof value === 'object' ? value : {}) as Partial<Stance>;
  if ((kind !== 'suspect' && kind !== 'trust') || !isSeat(target, seats))
    refuse('Choose whom you suspect or trust');
  return { kind, target };
}

/** A checked claim from a statement, or null when none was given. */
export function readClaim<C extends string>(value: unknown, claims: readonly C[]): C | null {
  if (value == null) return null;
  if (!claims.includes(value as C)) refuse('There is no such role to claim');
  return value as C;
}

/** How many stances suspect `seat`. */
export function suspectCount(stances: readonly (Stance | null | undefined)[], seat: Seat) {
  let n = 0;
  for (const s of stances) if (s && s.kind === 'suspect' && s.target === seat) n++;
  return n;
}

// Deduction for bots

/**
 * Evidence between two seats, as log weights for each case:
 * `[a, b, neither, onlyB, onlyA, both]`, where each names who is on the hidden side.
 */
export type PairClue = [
  a: Seat,
  b: Seat,
  neither: number,
  onlyB: number,
  onlyA: number,
  both: number,
];

export interface GroupClue {
  seats: readonly Seat[];
  /** Log weight by how many of `seats` are on the hidden side. -Infinity rules a case out. */
  weights: readonly number[];
}

export interface Evidence {
  /** Per seat: true when surely on the hidden side, false when surely not, null when unknown. */
  known: readonly (boolean | null)[];
  /** How many seats are on the hidden side in all, or the fewest and most when unsure. */
  count: number | readonly [least: number, most: number];
  /** Log weight added when a seat is on the hidden side. */
  lean?: readonly number[];
  pairs?: readonly PairClue[];
  groups?: readonly GroupClue[];
}

export interface Suspicion {
  /** The chance that each seat is on the hidden side. */
  odds: number[];
  /** The chance that at least `least` of `seats` are on the hidden side. */
  risk(seats: readonly Seat[], least?: number): number;
}

const bits = (seats: readonly Seat[]) => {
  let m = 0;
  for (const s of seats) m |= 1 << s;
  return m;
};
const popcount = (m: number) => {
  let n = 0;
  for (let x = m; x; x &= x - 1) n++;
  return n;
};

/**
 * Weighs every possible hidden side against the clues, for bots. Weights are
 * log odds: 1 makes a case about three times likelier, -1 less likely.
 */
export function deduce(c: Evidence): Suspicion {
  const n = c.known.length;
  let fixed = 0;
  const open: Seat[] = [];
  for (let i = 0; i < n; i++) {
    if (c.known[i] === true) fixed |= 1 << i;
    else if (c.known[i] !== false) open.push(i);
  }
  const left = (k: number) => Math.max(0, Math.min(open.length, k - popcount(fixed)));
  const [least, most] = typeof c.count === 'number' ? [c.count, c.count] : c.count;

  const leanAt: number[] = [];
  const leanBy: number[] = [];
  for (let i = 0; i < n; i++) {
    const w = c.lean?.[i] ?? 0;
    if (w) {
      leanAt.push(1 << i);
      leanBy.push(w);
    }
  }
  const pairs = c.pairs ?? [];
  const pa = pairs.map((p) => 1 << p[0]);
  const pb = pairs.map((p) => 1 << p[1]);
  const pw: number[] = [];
  for (const p of pairs) pw.push(p[2], p[3], p[4], p[5]);
  const groups = c.groups ?? [];
  const gm = groups.map((g) => bits(g.seats));

  const worlds: number[] = [];
  const weights: number[] = [];
  let top = -Infinity;
  const score = (m: number) => {
    let w = 0;
    for (let g = 0; g < gm.length; g++) {
      const list = groups[g].weights;
      const inside = popcount(m & gm[g]);
      w += list[inside < list.length ? inside : list.length - 1];
      if (w === -Infinity) return;
    }
    for (let j = 0; j < leanAt.length; j++) if (m & leanAt[j]) w += leanBy[j];
    for (let j = 0; j < pa.length; j++) w += pw[j * 4 + (m & pa[j] ? 2 : 0) + (m & pb[j] ? 1 : 0)];
    worlds.push(m);
    weights.push(w);
    if (w > top) top = w;
  };
  const walk = (from: number, left: number, m: number) => {
    if (!left) {
      score(m);
      return;
    }
    for (let j = from; j <= open.length - left; j++) walk(j + 1, left - 1, m | (1 << open[j]));
  };
  for (let k = left(least); k <= left(most); k++) walk(0, k, fixed);

  const odds: number[] = [];
  for (let i = 0; i < n; i++) odds.push(0);
  let total = 0;
  for (let j = 0; j < worlds.length; j++) {
    const e = Math.exp(weights[j] - top);
    weights[j] = e;
    total += e;
    for (let i = 0; i < n; i++) if (worlds[j] & (1 << i)) odds[i] += e;
  }
  if (total) for (let i = 0; i < n; i++) odds[i] /= total;
  return {
    odds,
    risk(seats, least = 1) {
      if (!total) return 0;
      const m = bits(seats);
      let hit = 0;
      for (let j = 0; j < worlds.length; j++)
        if (popcount(worlds[j] & m) >= least) hit += weights[j];
      return hit / total;
    },
  };
}

/** A stable number in [0, 1) from some numbers, so a bot keeps one mind all game. */
export function whim(...parts: number[]): number {
  let h = 2166136261;
  for (const p of parts) {
    h = Math.imul(h ^ (p | 0), 16777619) >>> 0;
    h = Math.imul(h ^ (h >>> 15), 2246822507) >>> 0;
    h = Math.imul(h ^ (h >>> 13), 3266489909) >>> 0;
  }
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}
