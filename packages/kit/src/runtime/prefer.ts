// Choices a player makes once for every game. The host keeps them on the device.
import type { Outcome } from '../api';
import { BRIDGE_NAMESPACE, type BridgeCall } from './bridge';

export const PREFER = 'prefer';

/** How quickly bots take their turns and views play them out. */
export type Speed = 'relaxed' | 'brisk' | 'fast';

/**
 * `ms` is the pause before a bot's move, `run` about the longest one run of
 * bot moves takes to show, and `scale` stretches the pauses views choose.
 */
export const SPEEDS: Record<Speed, { ms: number; run: number; scale: number }> = {
  relaxed: { ms: 1500, run: 12_000, scale: 1.8 },
  brisk: { ms: 900, run: 7000, scale: 1.3 },
  fast: { ms: 450, run: 3000, scale: 1 },
};
export const DEFAULT_SPEED: Speed = 'relaxed';

export interface Preferences {
  /** Whether steps that need no decision, such as rolling dice, happen by themselves. */
  auto?: boolean;
  /** Whether games with timers play sounds. */
  sound?: boolean;
  speed?: Speed;
}

const isSpeed = (v: unknown): v is Speed => typeof v === 'string' && Object.hasOwn(SPEEDS, v);

/** Keeps only known preferences with valid values. */
export function preferencesOf(given: unknown): Preferences {
  const { auto, sound, speed } = (given ?? {}) as Preferences;
  return {
    ...(typeof auto === 'boolean' && { auto }),
    ...(typeof sound === 'boolean' && { sound }),
    ...(isSpeed(speed) && { speed }),
  };
}

/** The inputs for a frame a person plays in, carrying their preferences. */
export const withPreferences = (inputs: Record<string, unknown>, p: Preferences) => ({
  ...inputs,
  [PREFER]: p,
});

/** Answers a frame's request to remember a preference. */
export const preferBridge =
  (next: BridgeCall, keep: (p: Preferences) => void): BridgeCall =>
  (namespace, operation, args) => {
    if (namespace !== BRIDGE_NAMESPACE || operation !== PREFER)
      return next(namespace, operation, args);
    const p = preferencesOf(args);
    if (!Object.keys(p).length)
      return { ok: false, reason: 'Unknown preference' } satisfies Outcome;
    keep(p);
    return { ok: true } satisfies Outcome;
  };

/** Pause before each bot move, or the player's speed. A null speed doesn't wait. */
export type BotDelay = number | (() => number) | { speed: () => Speed | null };

/**
 * Milliseconds before a bot's move shows. `together` is true when several
 * seats act at once, as in a secret vote, where each move says little.
 * `count` is how many moves the run this one belongs to has.
 */
export function botWait(delay: BotDelay | undefined, together = false, count = 1): number {
  if (typeof delay === 'function') return delay();
  if (typeof delay !== 'object') return delay ?? SPEEDS.fast.ms;
  const speed = delay.speed();
  if (speed === null) return 0;
  const { ms, run } = SPEEDS[speed];
  if (speed === 'fast') return ms;
  const one = together ? Math.max(SPEEDS.fast.ms, ms * 0.4) : ms;
  return Math.min(one, Math.max(SPEEDS.fast.ms, run / Math.max(1, count)));
}

/** The longest one run of bot moves may take to show. */
export const runLimit = (delay: BotDelay | undefined) =>
  typeof delay === 'object' ? SPEEDS[delay.speed() ?? 'fast'].run : SPEEDS.fast.run;
