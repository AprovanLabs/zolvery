// Tells the server which install of the iPhone app a player uses.
import type { LinkedInstall, LinkInstall } from 'zolvery/platform';
import { ApiFailure, api } from '../app/api';
import type { Bridge } from '../app/bridge';

/** Stands for a visitor whose id the page never learns. */
export const VISITOR = '';

/** Whether trying again later could help. */
const passing = (e: unknown) =>
  !(e instanceof ApiFailure) || e.status === 0 || e.status === 429 || e.status >= 500;

/**
 * Links each player once while the page is open. Everything stays in memory,
 * and failures stay quiet so that play goes on.
 */
export function linker(
  b: Pick<Bridge, 'ready' | 'can' | 'call'>,
  send = (body: LinkInstall) => api<LinkedInstall>('/app/transaction', body),
) {
  const done = new Set<string>();
  const busy = new Set<string>();
  let jws: string | null = null;
  let last: string | null = null;

  async function link(who: string) {
    last = who;
    if (done.has(who) || busy.has(who)) return;
    busy.add(who);
    try {
      await b.ready;
      if (!b.can('appTransaction')) return;
      if (!jws) {
        const got = (await b.call('appTransaction', {}))?.jws;
        jws = typeof got === 'string' && got ? got : null;
      }
      // The cookie may belong to someone else by now.
      if (!jws || last !== who) return;
      await send({ jws });
      done.add(who);
    } catch (e) {
      const early = e instanceof ApiFailure && e.status === 401 && who === VISITOR;
      if (!early && !passing(e)) done.add(who);
    } finally {
      busy.delete(who);
    }
  }
  return {
    link,
    /** Forgets who was here, so that signing in again links again. */
    left() {
      last = null;
      done.clear();
    },
    retry: () => (last === null ? Promise.resolve() : link(last)),
  };
}
