// Holds back throws the rules already made until the player asks for them.
import type { Seat } from '../api';
import type { Race, Throw } from '../play/dice';

export interface Hold {
  /** `race.throws` when this was decided. */
  throws: number;
  /** Throws made since the last position, oldest first. */
  queue: Throw[];
  /** How many of them show. */
  shown: number;
  /** What was on the table before them. */
  before: Throw | null;
}

export const open = (r: Race): Hold => ({ throws: r.throws, queue: [], shown: 0, before: null });

export const holding = (h: Hold) => h.shown < h.queue.length;

/** Shows throws up to the next one a player here makes. */
function onward(h: Hold, from: number, mine: (s: Seat) => boolean): Hold {
  let shown = from;
  while (shown < h.queue.length && !mine(h.queue[shown].seat)) shown++;
  return { ...h, shown };
}

/**
 * Takes in a position. Only a position that ends waiting on a player here is
 * held, since anyone else may already be moving on.
 */
export function hold(
  r: Race,
  was: { throws: number; thrown: Throw | null },
  mine: (s: Seat) => boolean,
): Hold {
  const fresh = r.throws - was.throws;
  if (fresh <= 0 || !mine(r.turn)) return open(r);
  const live: Throw[] = r.dice.length ? [{ seat: r.turn, dice: r.dice }] : [];
  const all = [...r.passed, ...live];
  const queue = all.slice(Math.max(0, all.length - fresh));
  return onward({ throws: r.throws, queue, shown: 0, before: was.thrown }, 0, mine);
}

/** Reveals the next held throw and any others' throws that follow it. */
export const release = (h: Hold, mine: (s: Seat) => boolean) => onward(h, h.shown + 1, mine);

/** The race as it looks while throws are held. */
export function shownRace<R extends Race>(r: R, h: Hold): R {
  if (!holding(h)) return r;
  const seen = h.queue.slice(0, h.shown);
  const hidden = h.queue.length - h.shown;
  return {
    ...r,
    turn: h.queue[h.shown].seat,
    dice: [],
    thrown: seen[seen.length - 1] ?? h.before,
    passed: [
      ...r.passed.slice(
        0,
        Math.max(0, r.passed.length - (h.queue.length - (r.dice.length ? 1 : 0))),
      ),
      ...seen,
    ],
    throws: r.throws - hidden,
  };
}
