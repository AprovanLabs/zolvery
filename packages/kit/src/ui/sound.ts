import { useEffect, useLayoutEffect, useRef } from 'react';
import { lag, loop, sound, warm } from '../view/sound';
import { pending } from './motion';
import type { LoopSound, Material, Sound } from './sounds';

/** How one sound is played. */
export interface SoundOptions {
  /** How hard, from 0 to 1. Softer sounds are quieter and duller. */
  force?: number;
  /** Semitones up or down, from -12 to 12. */
  pitch?: number;
  /** Milliseconds to wait, up to 3000. */
  delay?: number;
  /** For `tap`, `place`, `take`, `flip`, `hit`, and `bump`. Defaults to the board's. */
  material?: Material;
}

/** A sound's name, or a name with options. */
export type SoundCue = Sound | (SoundOptions & { sound: Sound });

export function cue(c: SoundCue | null | undefined | false, wait = 0) {
  if (!c) return;
  if (typeof c === 'string') sound(c, { delay: wait });
  else if (typeof c === 'object')
    sound(c.sound, {
      force: c.force,
      pitch: c.pitch,
      material: c.material,
      delay: wait + (c.delay ?? 0),
    });
}

/**
 * Plays a sound now, such as `playSound('nope')` or `playSound('hit', { force: 0.4 })`.
 * The kit already sounds pieces, cards, dice, refusals, and results.
 */
export function playSound(name: Sound, options?: SoundOptions): void {
  if (typeof name === 'string') cue({ ...options, sound: name });
}

/**
 * Plays a sound whenever `value` changes after the view opens, once moving
 * pieces have landed: `useSound(state.score, (was, now) => (now > was ? 'good' : null))`.
 */
export function useSound<T>(
  value: T,
  pick: (was: T, now: T) => SoundCue | readonly SoundCue[] | null | undefined | false,
): void {
  const was = useRef(value);
  const latest = useRef(pick);
  latest.current = pick;
  useLayoutEffect(() => {
    if (Object.is(was.current, value)) return;
    const old = was.current;
    was.current = value;
    queueMicrotask(() => {
      const c = latest.current(old, value);
      const wait = lag(pending());
      if (Array.isArray(c)) for (const one of c.slice(0, 8)) cue(one, wait);
      else cue(c as SoundCue, wait);
    });
  }, [value]);
}

/**
 * Keeps a loop going while `force` is true or above 0, such as
 * `useSoundLoop('rolling', moving ? 0.6 : 0)`. `pitch` is in semitones.
 */
export function useSoundLoop(name: LoopSound, force: boolean | number, pitch = 0): void {
  const key = useRef({});
  const f = force === true ? 1 : force || 0;
  useEffect(() => warm([name]), [name]);
  useEffect(() => loop(key.current, name, f, pitch), [name, f, pitch]);
  useEffect(() => {
    const k = key.current;
    return () => loop(k, name, 0);
  }, []);
}
