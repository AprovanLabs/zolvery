import { ExecError, REPLAY } from 'zolvery/runtime';

export const REPLAY_LIMITS = {
  /** Replays running or waiting at once. Each holds one tape of at most 48 KB. */
  waiting: 6,
  /** Largest request carrying a tape. */
  bodyBytes: REPLAY.tapeChars * 2,
  /** Sample runs held for publish checks. */
  traces: 4,
  /** Share of one CPU that replays may use over time. */
  share: 0.08,
  /** Replays of guests running or waiting at once. They leave the rest to accounts. */
  guests: 2,
  /** Work that may be spent at once after a quiet spell. */
  burstMs: 3000,
  /** Longest one replay may take. */
  runMs: 4000,
  /** How far a run may be ahead of the clock. */
  slackMs: 2000,
  slack: 0.05,
  perMinute: 20,
};

type Limits = Pick<typeof REPLAY_LIMITS, 'waiting' | 'share' | 'burstMs' | 'runMs'> & {
  guests?: number;
};

const busy = () => new ExecError('busy', 'The server is busy');

/**
 * Runs replays one at a time within a CPU allowance, so they can't crowd out
 * other matches. Work beyond the allowance is refused as busy.
 */
export function createMeter(L: Limits = REPLAY_LIMITS, now = () => performance.now()) {
  let credit = L.burstMs;
  let at = now();
  const active = new Set<string>();
  const guests = new Set<string>();
  // Guests stop while half the allowance is left for accounts.
  const spent = (guest: boolean) => credit <= (guest ? L.burstMs / 2 : 0);
  let tail: Promise<unknown> = Promise.resolve();

  const refill = () => {
    const t = now();
    credit = Math.min(L.burstMs, credit + (t - at) * L.share);
    at = t;
  };

  return {
    async run<T>(
      who: string,
      work: (between: () => void) => Promise<T>,
      guest = false,
    ): Promise<T> {
      refill();
      if (active.has(who) || active.size >= L.waiting || spent(guest)) throw busy();
      if (guest && guests.size >= (L.guests ?? REPLAY_LIMITS.guests)) throw busy();
      active.add(who);
      if (guest) guests.add(who);
      const job = tail.then(async () => {
        refill();
        if (spent(guest)) throw busy();
        const start = now();
        try {
          return await work(() => {
            if (now() - start > L.runMs) throw new ExecError('budget', 'This run took too long');
          });
        } finally {
          refill();
          credit -= now() - start;
        }
      });
      tail = job.catch(() => undefined);
      try {
        return await job;
      } finally {
        active.delete(who);
        guests.delete(who);
      }
    },
  };
}
