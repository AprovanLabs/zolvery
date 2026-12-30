// Choices a player makes once for every game. The host keeps them on the device.
import type { Outcome } from '../api';
import { BRIDGE_NAMESPACE, type BridgeCall } from './bridge';

export const PREFER = 'prefer';

export interface Preferences {
  /** Whether steps that need no decision, such as rolling dice, happen by themselves. */
  auto?: boolean;
}

/** Keeps only known preferences with valid values. */
export function preferencesOf(given: unknown): Preferences {
  const auto = (given as Preferences | null | undefined)?.auto;
  return typeof auto === 'boolean' ? { auto } : {};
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
    if (p.auto === undefined) return { ok: false, reason: 'Unknown preference' } satisfies Outcome;
    keep(p);
    return { ok: true } satisfies Outcome;
  };
