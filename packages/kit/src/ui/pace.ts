// Paces tricks in a view, so cards that arrive together still land one by one.
import type { Seat } from '../api';
import type { Play } from '../play/cards';

/** A card in a `<Trick>`. */
export interface TrickPlay extends Play {
  /**
   * Draws the card face down. Text says what it is to screen readers, such as
   * "Face-down trump". Give any card as `card` when the real one is secret.
   */
  down?: boolean | string;
}

export interface Taken {
  plays: readonly TrickPlay[];
  /** Null for a tied trick. */
  winner: Seat | null;
}

/** A place at the table when places differ from the match's seats, as in a solo card puzzle. */
export interface TrickHand {
  name: string;
  /** True for a hand the viewer plays, whose cards land at once. */
  mine?: boolean;
  /** A CSS color in place of the seat color. */
  color?: string;
}

type Id = string | number | null;

export interface Table<T extends Taken = Taken> {
  /** Cards in the trick being played. */
  plays: readonly TrickPlay[];
  /** The latest finished trick. */
  last: T | null;
  /** Names the latest finished trick. Null before the first. */
  id: Id;
}

export interface Pace<T extends Taken = Taken> {
  /** The finished trick this view knows about. */
  id: Id;
  /** A finished trick still being shown. */
  held: T | null;
  /** Cards of the trick on the table that show. */
  shown: readonly TrickPlay[];
  stage: 'play' | 'hold' | 'sweep';
  /** True while cards wait to be shown. */
  late: boolean;
}

export const start = <T extends Taken>(t: Table<T>): Pace<T> => ({
  id: t.id,
  held: null,
  shown: t.plays,
  stage: 'play',
  late: false,
});

// A face-down card may turn out to be any card.
const begins = (part: readonly TrickPlay[], all: readonly TrickPlay[]) =>
  part.length <= all.length &&
  part.every((p, i) => (p.card === all[i].card || !!p.down) && p.seat === all[i].seat);

export const goal = (p: Pace, t: Table) => (p.held ? p.held.plays : t.plays);

const filled = <T extends Taken>(p: Pace<T>, t: Table<T>, shown: readonly TrickPlay[]): Pace<T> => {
  const late = shown.length < goal(p, t).length;
  return { ...p, shown, late, stage: p.held && !late ? 'hold' : 'play' };
};

/** Takes in a new position. `mine` says whose cards land without waiting. */
export function arrive<T extends Taken>(
  p: Pace<T>,
  t: Table<T>,
  mine: (s: Seat) => boolean,
): Pace<T> {
  let now = p;
  if (t.id === p.id && p.held) return p;
  if (t.id !== p.id) {
    if (t.id === null || !t.last) return start(t);
    const kept = p.stage === 'play' && begins(p.shown, t.last.plays) ? p.shown : [];
    now = filled({ id: t.id, held: t.last, shown: kept, stage: 'play', late: true }, t, kept);
  } else {
    if (!begins(p.shown, t.plays)) return start(t);
    if (p.late || p.shown.length === t.plays.length) return p;
  }
  if (now.stage !== 'play') return now;
  const all = goal(now, t);
  const next = all[now.shown.length];
  // A card that arrives on a settled table lands at once, and so does one's own.
  if (next && (mine(next.seat) || !p.late))
    return filled(now, t, all.slice(0, now.shown.length + 1));
  return now;
}

export const waiting = (p: Pace) => p.stage !== 'play' || p.late;

export function advance<T extends Taken>(p: Pace<T>, t: Table<T>): Pace<T> {
  if (p.stage === 'hold') return { ...p, stage: 'sweep' };
  if (p.stage === 'sweep') return filled(start(t), t, t.plays.slice(0, 1));
  return filled(p, t, goal(p, t).slice(0, p.shown.length + 1));
}

// Paces a growing list of plays, such as discards.

/** How far a view has shown a list of plays. */
export interface Queue {
  key: string | number;
  /** How many plays show. */
  n: number;
  /** Whether the next play waits a moment. */
  rest: boolean;
  /** Whether the last late play has just landed. */
  hold: boolean;
}

/** The most plays a view falls behind. Older ones show at once. */
export const BACKLOG = 12;

export const settled = (key: string | number, n: number): Queue => ({
  key,
  n,
  rest: false,
  hold: false,
});

/** Takes in a list of `count` plays. `mine` says whose plays hold the next one back. */
export function enqueue(
  q: Queue,
  key: string | number,
  count: number,
  mine: (i: number) => boolean,
): Queue {
  const now = q.key === key && q.n <= count ? q : settled(key, 0);
  if (now.n === count || now.rest) return now;
  const n = Math.max(now.n, count - BACKLOG) + 1;
  // One play on a settled table lands at once and holds nothing up.
  return { key, n, rest: n < count || mine(n - 1), hold: false };
}

/** Shows the next play once the wait is over. */
export function dequeue(q: Queue, count: number): Queue {
  if (q.n >= count) return settled(q.key, count);
  const n = Math.max(q.n, count - BACKLOG) + 1;
  return { key: q.key, n, rest: true, hold: n === count };
}

/** How long to wait before the next play. */
export const pause = (q: Queue, count: number, ms: number) => (count - q.n > 5 ? ms / 2 : ms);
