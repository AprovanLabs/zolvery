// Lets a view finish showing the last moves before the host announces the result.
import type { Observation, Outcome } from '../api';
import { BRIDGE_NAMESPACE, type BridgeCall } from './bridge';
import type { MatchHost } from './host';

export const BRIDGE_HOLD = 'hold';

/**
 * Milliseconds a host waits for a view to say whether it is still showing
 * the end of a match, and the longest it holds the result back in all.
 */
export const HOLD_LIMITS = { answer: 1000, most: 10_000 };

/**
 * What a view tells its host. Without `seq` it only says that it will answer
 * when the match ends. With `seq` it says whether it is still showing the
 * moves that ended the match.
 */
export interface HoldCall {
  seq?: number;
  hold?: boolean;
}

export interface Ending {
  /** The match as the page around the view shows it, without a result held back. */
  host: MatchHost;
  /** Adds the call through which a view holds the result back. */
  bridge(next: BridgeCall): BridgeCall;
}

/**
 * Holds back the result of a match that ends in front of the player while
 * its view is still showing the last moves. Results of matches opened after
 * they ended, forfeits, and views that never ask show at once.
 */
export function endingFor(host: MatchHost): Ending {
  let asks = false;
  let last = host.get();
  let held: { seq: number; shown: Observation; answered: boolean } | null = null;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const listeners = new Set<() => void>();

  const drop = () => {
    clearTimeout(timer);
    held = null;
  };
  const limit = (ms: number) => {
    clearTimeout(timer);
    timer = setTimeout(release, ms);
  };
  const release = () => {
    drop();
    for (const l of [...listeners]) l();
  };
  // Decided on reading, since the page may read before any listener here runs.
  const get = () => {
    const now = host.get();
    if (now === last) return held?.shown ?? now;
    const was = last;
    last = now;
    if (!now.result || now.result.forfeit !== undefined || now.seq < was.seq) drop();
    else if (held) held.shown = { ...now, result: null };
    else if (asks && !was.result) {
      held = { seq: now.seq, shown: { ...now, result: null }, answered: false };
      limit(HOLD_LIMITS.answer);
    }
    return held?.shown ?? now;
  };

  return {
    host: {
      get,
      subscribe(l) {
        listeners.add(l);
        const off = host.subscribe(l);
        return () => {
          listeners.delete(l);
          off();
        };
      },
      move: (m) => host.move(m),
      run: host.run,
      close: () => host.close(),
    },
    bridge: (next) => (namespace, operation, args) => {
      if (namespace !== BRIDGE_NAMESPACE || operation !== BRIDGE_HOLD)
        return next(namespace, operation, args);
      asks = true;
      get();
      const { seq, hold } = args ?? {};
      if (held && typeof seq === 'number' && seq >= held.seq) {
        if (hold !== true) release();
        else if (!held.answered) {
          held.answered = true;
          limit(HOLD_LIMITS.most);
        }
      }
      return { ok: true } satisfies Outcome;
    },
  };
}
