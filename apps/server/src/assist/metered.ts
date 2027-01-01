// Model calls paid for by a reservation in a ledger.
import { setTimeout as sleep } from 'node:timers/promises';
import { BUDGET } from '../core/config';
import type { Wallet } from '../core/ledger';
import { ModelError, type ModelProvider, type ModelReply, type ModelRequest } from './provider';

export type Retry = { tries: number; backoffMs: number; waitMs: number };

/** How long to wait before trying a refused call again, or null to give up. */
function waitBefore(e: unknown, tried: number, waited: number, R: Retry): number | null {
  // Only a refusal that cost nothing is safe to repeat under the same reservation.
  if (!(e instanceof ModelError) || !e.retry || e.cost !== 0 || tried >= R.tries) return null;
  const backoff = R.backoffMs * 2 ** tried;
  const least = Math.max(backoff, e.retry.afterMs ?? 0);
  if (waited + least > R.waitMs) return null;
  return Math.min(least + Math.random() * backoff * 0.25, R.waitMs - waited);
}

/**
 * Makes a call that `held` reserved and settles it once. A call the provider
 * turned away for now is tried again, each try with `callMs` of its own. After
 * `closed()` the reservation stays and is charged on the next start.
 */
export async function metered(
  ledger: Pick<Wallet, 'settle'>,
  provider: ModelProvider,
  held: number,
  request: ModelRequest,
  signal: AbortSignal,
  closed: () => boolean,
  callMs: number,
): Promise<ModelReply> {
  return meteredCall(
    ledger,
    provider.model,
    held,
    (limit) => provider.complete(request, limit),
    signal,
    closed,
    callMs,
  );
}

/** `metered()` for any kind of call to `model`. */
export async function meteredCall<T extends { cost: number | null }>(
  ledger: Pick<Wallet, 'settle'>,
  model: string,
  held: number,
  call: (signal: AbortSignal) => Promise<T>,
  signal: AbortSignal,
  closed: () => boolean,
  callMs: number,
  retry: Retry = BUDGET.modelRetry,
): Promise<T> {
  let cost: number | null = null;
  try {
    for (let tried = 0, waited = 0; ; tried++) {
      cost = null;
      try {
        const limit = AbortSignal.any([signal, AbortSignal.timeout(callMs)]);
        const reply = await call(limit);
        cost = reply.cost;
        return reply;
      } catch (e) {
        if (e instanceof ModelError) cost = e.cost;
        const wait = signal.aborted ? null : waitBefore(e, tried, waited, retry);
        if (wait === null) throw e;
        const why = (e as ModelError).reason ?? 'busy';
        console.error(`${model} is busy (${why}). Trying again in ${Math.ceil(wait / 1000)} s.`);
        waited += wait;
        // Stopped while waiting, the call still cost nothing.
        await sleep(wait, null, { signal }).catch(() => {
          throw e;
        });
      }
    }
  } finally {
    if (!closed()) await ledger.settle(held, cost);
  }
}
