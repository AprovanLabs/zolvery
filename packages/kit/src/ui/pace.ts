// Paces tricks in a view, so cards that arrive together still land one by one.
import type { Seat } from '../api';
import type { Play } from '../play/cards';

export interface Taken {
  plays: readonly Play[];
  winner: Seat;
}

type Id = string | number | null;

export interface Table<T extends Taken = Taken> {
  /** Cards in the trick being played. */
  plays: readonly Play[];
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
  shown: readonly Play[];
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

const begins = (part: readonly Play[], all: readonly Play[]) =>
  part.length <= all.length &&
  part.every((p, i) => p.card === all[i].card && p.seat === all[i].seat);

export const goal = (p: Pace, t: Table) => (p.held ? p.held.plays : t.plays);

const filled = <T extends Taken>(p: Pace<T>, t: Table<T>, shown: readonly Play[]): Pace<T> => {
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
