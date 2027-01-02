// Tells one receiver that new feedback was stored, at most once per gap.
import type { TriageEvent } from 'zolvery/platform';
import { BUDGET } from '../core/config';
import type { WebhookConfig } from './config';

interface Range {
  firstId: number;
  lastId: number;
}

const join = (a: Range | null, b: Range | null): Range | null =>
  a && b
    ? { firstId: Math.min(a.firstId, b.firstId), lastId: Math.max(a.lastId, b.lastId) }
    : (a ?? b);

/**
 * Holds at most one range waiting and one being sent, in memory. What is lost
 * to a restart or to failures stays readable through the API.
 */
export function webhook({ url, key, gapMs }: WebhookConfig, fetcher: typeof fetch = fetch) {
  const L = BUDGET.triage;
  const stop = new AbortController();
  let waiting: Range | null = null;
  /** Given up on. The next webhook covers it too. */
  let missed: Range | null = null;
  let timer: NodeJS.Timeout | undefined;
  let running: Promise<void> | null = null;
  let notBefore = 0;

  /** Null once accepted. Otherwise why not, and whether trying again may help. */
  async function post(range: Range): Promise<{ why: string; again: boolean } | null> {
    const event: TriageEvent = { type: 'feedback.created', ...range };
    const timeout = AbortSignal.timeout(L.callMs);
    try {
      const res = await fetcher(url, {
        method: 'POST',
        headers: { authorization: `Bearer ${key}`, 'content-type': 'application/json' },
        body: JSON.stringify(event),
        // A redirect could lead away from https or to another host.
        redirect: 'manual',
        signal: AbortSignal.any([stop.signal, timeout]),
      });
      await res.body?.cancel().catch(() => {});
      if (res.status >= 200 && res.status < 300) return null;
      // A 429 means the receiver has had enough runs, so it isn't pressed.
      return { why: `answered ${res.status}`, again: res.status === 408 || res.status >= 500 };
    } catch {
      // Errors from fetch can quote the address.
      return { why: timeout.aborted ? 'timed out' : 'could not be reached', again: true };
    }
  }

  const pause = (ms: number) =>
    new Promise<void>((done) => {
      const end = () => {
        clearTimeout(t);
        stop.signal.removeEventListener('abort', end);
        done();
      };
      const t = setTimeout(end, ms).unref();
      stop.signal.addEventListener('abort', end);
    });

  async function deliver() {
    notBefore = Date.now() + gapMs;
    let range = join(missed, waiting)!;
    missed = waiting = null;
    for (let n = 1; ; n++) {
      const failed = await post(range);
      if (!failed || stop.signal.aborted) return;
      const ids = `feedback ${range.firstId} to ${range.lastId}`;
      if (!failed.again || n >= L.attempts) {
        console.error(`Feedback webhook ${failed.why}. Gave up on ${ids}.`);
        missed = range;
        return;
      }
      console.warn(`Feedback webhook ${failed.why}. Trying ${ids} again.`);
      await pause(L.retryMs * 2 ** (n - 1));
      if (stop.signal.aborted) return;
      range = join(range, waiting)!;
      waiting = null;
    }
  }

  function schedule() {
    if (stop.signal.aborted || timer || running || !waiting) return;
    const wait = Math.max(L.waitMs, notBefore - Date.now());
    timer = setTimeout(() => {
      timer = undefined;
      running = deliver()
        .catch(() => console.error('Feedback webhook failed.'))
        .finally(() => {
          running = null;
          schedule();
        });
    }, wait).unref();
  }

  return {
    /** Call once feedback is committed. Returns at once. */
    arrived(id: number) {
      if (stop.signal.aborted) return;
      waiting = join(waiting, { firstId: id, lastId: id });
      schedule();
    },
    /** Drops what waits and ends a delivery under way. */
    async close() {
      stop.abort();
      clearTimeout(timer);
      timer = undefined;
      waiting = missed = null;
      await running;
    },
  };
}
