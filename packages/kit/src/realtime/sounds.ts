// Sounds read off a simulation from outside, so the simulation itself stays silent.
import type { SoundOptions } from '../ui/sound';
import type { LoopSound, Sound } from '../ui/sounds';
import { audible, loop, sound, warm } from '../view/sound';

/** True plays the sound, and a number plays it with that force. */
export type Heard = boolean | number | SoundOptions | null | undefined;

/** For each sound, whether the step from `was` to `now` made it. */
export type StepSounds<S> = { [K in Sound]?: (was: S, now: S) => Heard };

/** For each loop, how hard it sounds in this state. */
export type StepLoops<S> = { [K in LoopSound]?: (state: S) => Heard };

/**
 * How hard a moving body was struck or bounced between two steps, from 0 to 1.
 * Changes in velocity under `least` are 0, and `full` is the hardest.
 */
export function jolt(
  was: { vx: number; vy: number },
  now: { vx: number; vy: number },
  full: number,
  least = full * 0.15,
): number {
  const d = Math.hypot(now.vx - was.vx, now.vy - was.vy);
  return d < least || d <= 0 ? 0 : Math.min(1, d / full);
}

export const readHeard = (h: Heard): SoundOptions | null => {
  if (!h) return null;
  if (h === true) return {};
  if (typeof h === 'number') return h > 0 ? { force: h } : null;
  return (h.force ?? 1) > 0 ? h : null;
};

const copy = <S>(s: S): S => JSON.parse(JSON.stringify(s));

/** Listens to one run. */
export function listener<S>(rate: number) {
  let was: S | null = null;
  let step = 0;
  let fixedAt = -Infinity;
  const played = new Map<string, number>();
  const keys = new Map<string, object>();
  const keyOf = (n: string) => {
    let k = keys.get(n);
    if (!k) {
      k = {};
      keys.set(n, k);
    }
    return k;
  };
  const hush = () => {
    for (const [n, k] of keys) loop(k, n as LoopSound, 0);
    keys.clear();
  };
  return {
    prepare(sounds?: StepSounds<S>, loops?: StepLoops<S>) {
      warm([...Object.keys(sounds ?? {}), ...Object.keys(loops ?? {})]);
    },
    /** Call before the first step and after a correction, which itself stays silent. */
    reset(state: S, corrected = false) {
      was = audible() ? copy(state) : null;
      if (corrected) fixedAt = step;
    },
    step(state: S, sounds?: StepSounds<S>, loops?: StepLoops<S>) {
      step++;
      if (!audible()) {
        was = null;
        return;
      }
      if (sounds) {
        if (was !== null)
          for (const name of Object.keys(sounds) as Sound[]) {
            const o = readHeard(sounds[name]!(was, state));
            if (!o) continue;
            const since = step - (played.get(name) ?? -Infinity);
            // A correction may play the same moment again.
            const again = step - fixedAt < rate * 0.4 && since < rate * 0.6;
            if (again || since < rate * 0.05) continue;
            played.set(name, step);
            sound(name, o);
          }
        was = copy(state);
      }
      if (loops && step % 3 === 0)
        for (const name of Object.keys(loops) as LoopSound[]) {
          const o = readHeard(loops[name]!(state));
          loop(keyOf(name), name, o ? (o.force ?? 1) : 0, o?.pitch ?? 0);
        }
    },
    hush,
  };
}
