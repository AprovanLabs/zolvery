// Moments of a match that a view stops to tell.
import type { Seat } from '../api';
import type { SoundCue } from './sound';

/** One thing that just happened, told for a moment before play goes on. */
export interface Beat {
  /** Who acted. Leave out for something the whole table did, such as a vote. */
  by?: Seat | null;
  /** Who it happened to. */
  at?: Seat | readonly Seat[] | null;
  /** What happened, in one short sentence that names who acted: "Ada accuses Bo." */
  text: string;
  /** What came of it, in a few more words. */
  detail?: string;
  /** A word or two for the edge of the actor's tile, such as "Accuses". */
  mark?: string;
  /** A word or two for the edge of each target's tile, such as "Accused". */
  hit?: string;
  tone?: 'good' | 'bad' | 'hold';
  /** What it sounds like. Defaults to `good` or `bad` by its tone. False is silent. */
  sound?: SoundCue | false;
  /** False tells it without holding this player's moves back. Defaults to false while they were already choosing. */
  hold?: boolean;
  /** Stays longer, for news that matters most. */
  long?: boolean;
}

export type Told = Beat | readonly (Beat | null | false | undefined)[] | null | false | undefined;

export interface Shown extends Beat {
  /** Differs from one beat to the next. */
  id: number;
}

/** The most beats that wait their turn. */
export const MOST_BEATS = 4;

export const beatsOf = (told: Told): Beat[] =>
  !told ? [] : Array.isArray(told) ? told.filter((b): b is Beat => !!b) : [told as Beat];

/**
 * Adds beats to those still to tell. A lone beat gives way to the next, so a
 * steady flow of moves stays in step. Runs and longer news play out.
 */
export function enqueueBeats(queue: readonly Shown[], next: readonly Beat[], id: number): Shown[] {
  if (!next.length) return queue as Shown[];
  const kept = queue.length > 1 || queue[0]?.long ? queue : [];
  const all = [...kept, ...next.map((b, i) => ({ ...b, id: id + i }))];
  return all.slice(-MOST_BEATS);
}

/**
 * How long a beat shows. `ms` is the pause between bot moves. When another
 * bot moves `next`, the beat stays until that move replaces it.
 */
export const beatFor = (b: Beat, ms: number, waiting = 0, next = false) =>
  Math.round(ms * (waiting ? (b.long ? 1 : 0.7) : b.long ? 1.4 : next ? 1.15 : 0.9));

export const soundOf = (b: Beat): SoundCue | null =>
  b.sound === false ? null : (b.sound ?? (b.tone === 'good' || b.tone === 'bad' ? b.tone : null));

export const targetsOf = (b: Beat | null | undefined): readonly Seat[] =>
  b?.at == null ? [] : typeof b.at === 'number' ? [b.at] : b.at;
