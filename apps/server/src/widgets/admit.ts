// Decides which widget taps run, so they never crowd out matches.
import type { IncomingMessage } from 'node:http';
import type { App } from '../core/app';
import { BUDGET } from '../core/config';
import { HttpError } from '../core/http';
import { allowance, clientKey, gauge, limiter, slots, tooMany } from '../core/limit';

export const busy = () => new HttpError(503, 'Zolvery is busy right now. Try again in a moment.');

/**
 * Returns a function that runs one tap of the game `seed` names, or of a new
 * game. A `refresh` nobody tapped for gives way while little time is left.
 */
export function admission(
  app: Pick<App, 'config' | 'clientIp' | 'clientLimit' | 'clientGauge'>,
  now = () => performance.now(),
) {
  const L = BUDGET.widgets;
  const starts = app.clientLimit(L.startsPerClientMinute, 60_000);
  const held = app.clientGauge(L.perClient);
  const turn = slots(L.running, L.waiting, busy, L.waitMs);
  const time = allowance(L.share, L.burstMs, now);
  // Each game counts apart, since many phones can share one carrier's address.
  const perGame = limiter(L.perGameMinute, 60_000, now);
  const inGame = gauge(L.perGame);
  // A busy address may use spare time, and yields once little is left.
  const fair = limiter(L.fairMinute, 60_000, now, () => {
    if (time.left() < 0.5) throw tooMany();
  });

  const admit = async <T>(
    req: IncomingMessage,
    seed: string | null,
    work: () => Promise<T>,
    refresh = false,
  ) => {
    if (seed === null) starts(req);
    if (app.config.dev) return turn(work);
    if (seed !== null) perGame(seed);
    fair(clientKey(app.clientIp(req)));
    if (time.left() <= 0 || (refresh && time.left() < L.refreshAbove)) throw busy();
    const release = held(req);
    if (!release) throw tooMany();
    const done = seed === null ? () => {} : inGame(seed);
    try {
      if (!done) throw tooMany();
      return await turn(async () => {
        const began = now();
        try {
          return await work();
        } finally {
          time.spend(now() - began);
        }
      });
    } finally {
      done?.();
      release();
    }
  };
  /** The share of time left for taps. */
  return Object.assign(admit, { left: () => (app.config.dev ? 1 : time.left()) });
}
