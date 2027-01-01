import { useContext, useEffect, useRef, useState } from 'react';
import type { Seat } from '../api';
import { SPEEDS } from '../runtime/prefer';
import { MatchContext } from '../view/context';
import { useHold } from '../view/ending';
import { useSpeed } from '../view/prefer';
import { audible, lag } from '../view/sound';
import {
  type Beat,
  beatFor,
  beatsOf,
  enqueueBeats,
  type Shown,
  soundOf,
  type Told,
  targetsOf,
} from './beats';
import { pending } from './motion';
import { cue } from './sound';

export type { Beat } from './beats';

/** What `useBeat` tells about the move behind a change. */
export interface BeatMove {
  /** The seat that moved, when only one could. */
  by: Seat | null;
  /** Whether several seats could move at once, as in a secret vote. */
  together: boolean;
}

/** Games written before beats sounded at full speed may not expect to be asked. */
function heardOnly(tell: () => Told): Beat[] {
  try {
    return beatsOf(tell());
  } catch {
    return [];
  }
}

/**
 * Stops for a moment after each move to tell who acted and what happened.
 * `tell` compares the state before and after and returns a `Beat`, a few in
 * order, or nothing. Pass the result as `beat` to `RoleHeader`, `Roster`,
 * `Heading`, `Status`, or `Seats`, and hold moves back while `busy`.
 *
 * How long it lasts follows the player's choice of speed. At the fastest
 * speed nothing is told, so keep the latest news in the view as well. Beats
 * still sound then.
 */
export function useBeat<S>(
  state: S,
  tell: (was: S, now: S, move: BeatMove) => Told,
  /** Compare whenever this changes. Defaults to every move. */
  key?: string | number,
) {
  const match = useContext(MatchContext);
  const speed = useSpeed();
  const at = key ?? match?.seq ?? 0;
  const turn = match?.turn ?? [];
  const [kept, setKept] = useState(() => ({
    at,
    state,
    turn,
    id: 0,
    queue: [] as readonly Shown[],
    /** Told too fast to show, and only heard. */
    quick: [] as readonly Beat[],
  }));
  let now = kept;
  if (kept.at !== at) {
    const back = typeof at === 'number' && typeof kept.at === 'number' && at < kept.at;
    const me = match?.me ?? null;
    const choosing =
      me !== null && kept.turn.length > 1 && kept.turn.includes(me) && turn.includes(me);
    const move = {
      by: kept.turn.length === 1 ? kept.turn[0] : null,
      together: kept.turn.length > 1,
    };
    const told =
      speed === 'fast' || back
        ? []
        : beatsOf(tell(kept.state, state, move)).map((b) =>
            // Whoever was already choosing keeps their controls.
            b.hold === undefined && choosing ? { ...b, hold: false } : b,
          );
    now = {
      at,
      state,
      turn,
      id: kept.id + told.length,
      queue: back ? [] : enqueueBeats(kept.queue, told, kept.id),
      quick:
        speed === 'fast' && !back && audible()
          ? heardOnly(() => tell(kept.state, state, move))
          : [],
    };
    setKept(now);
  }
  const queue = speed === 'fast' ? [] : now.queue;
  const beat = queue[0] ?? null;
  const next = !match?.result && turn.length === 1 && !!match?.seats[turn[0]]?.bot;
  const ms = beat ? beatFor(beat, SPEEDS[speed].ms, queue.length - 1, next) : 0;
  const id = beat?.id;
  useEffect(() => {
    if (id === undefined) return;
    const t = setTimeout(() => setKept((k) => ({ ...k, queue: k.queue.slice(1) })), ms);
    return () => clearTimeout(t);
  }, [id]);

  useEffect(() => {
    if (beat) cue(soundOf(beat), lag(pending()));
  }, [id]);
  const heard = useRef(now.quick);
  useEffect(() => {
    if (heard.current === now.quick) return;
    heard.current = now.quick;
    now.quick
      .map(soundOf)
      .filter((c) => !!c)
      .slice(0, 2)
      .forEach((c, k) => {
        cue(c, lag(pending()) + k * 250);
      });
  }, [now.quick]);
  useHold(!!beat);

  const hit = targetsOf(beat);
  return {
    /** The beat being told, or null. */
    now: beat,
    /** True while moves should wait for the beat. */
    busy: !!beat && beat.hold !== false,
    /** The seat that acted. */
    by: beat?.by ?? null,
    /** Whether the beat happened to this seat. */
    hits: (seat: Seat) => hit.includes(seat),
    /** Milliseconds this beat lasts. */
    ms,
    /** Moves on at once. */
    skip: () => setKept((k) => ({ ...k, queue: [] })),
  };
}

/** What `useBeat` returns. */
export type Beats = ReturnType<typeof useBeat>;
