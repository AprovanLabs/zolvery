// Calls to the services that sign players in.
import { BUDGET } from '../core/config';
import { readCapped } from '../core/http';

/** A failure that trying again won't mend. */
export class Refused extends Error {}

export const caller =
  (http: typeof fetch) =>
  (url: string, init: RequestInit = {}) =>
    http(url, { ...init, redirect: 'error', signal: AbortSignal.timeout(BUDGET.auth.exchangeMs) });

export async function answer(res: Response): Promise<any> {
  const text = await readCapped(res, BUDGET.auth.responseBytes);
  return text ? JSON.parse(text) : {};
}

export const form = (fields: Record<string, string>): RequestInit => ({
  method: 'POST',
  headers: { 'content-type': 'application/x-www-form-urlencoded' },
  body: new URLSearchParams(fields).toString(),
});

export const claimsOf = (s: string) => JSON.parse(Buffer.from(s, 'base64url').toString());

export const passing = (status: number) => status >= 500 || status === 429;

/** Runs one step of removing an identity, trying again after passing failures. */
export async function removing(step: () => Promise<void>) {
  const { removeTries, removePauseMs, removeMs } = BUDGET.auth;
  const began = Date.now();
  for (let tries = 1; ; tries++) {
    let failure: Error;
    try {
      return await step();
    } catch (e) {
      if (e instanceof Refused) throw e;
      failure = e as Error;
    }
    const pause = removePauseMs * tries;
    if (tries >= removeTries || Date.now() - began + pause > removeMs) throw failure;
    await new Promise((ok) => setTimeout(ok, pause));
  }
}
