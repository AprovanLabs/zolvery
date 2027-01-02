// Sends new feedback to a receiver the operator runs. See README.md.
import { createHmac, hkdfSync } from 'node:crypto';
import type { IncomingMessage } from 'node:http';
import type { Viewport } from 'zolvery/platform';
import { same } from '../auth/flow';
import { serviceKey } from '../core/app';
import { BUDGET, type Config, isLoopback } from '../core/config';
import { clientOf } from '../core/http';

/** Present while new feedback goes to a webhook. */
export const FEEDBACK_WEBHOOK = serviceKey<{
  /** Whether feedback sent in this request goes to the webhook. */
  takes(req: IncomingMessage): boolean;
}>('feedback-webhook');

/**
 * Whether feedback from this request may leave for the webhook. Only the website and the
 * Android app qualify. Feedback from the iOS app stays with moderators, and so does any
 * whose sender could be that app: every build of it names Zolvery in its user agent, and
 * Apple's own networking names CFNetwork or Darwin.
 */
export function forwardable(req: IncomingMessage): boolean {
  if (/zolvery|cfnetwork|darwin/i.test(req.headers['user-agent'] ?? '')) return false;
  const { platform } = clientOf(req);
  return platform === 'web' || platform === 'android';
}

export interface WebhookConfig {
  url: string;
  secret: string;
}

/** The body of one delivery. Nothing in it names the sender. */
export interface FeedbackEvent {
  id: number;
  /** The game's slug. */
  game: string;
  version: string;
  text: string;
  viewport: Viewport;
  /** ISO 8601, in UTC. */
  createdAt: string;
  /** A signed address of the screenshot on this server, or null. */
  screenshotUrl: string | null;
}

export const SIGNATURE = 'X-Hub-Signature-256';

/** The value of the signature header for this exact body. */
export const signature = (secret: string, body: string) =>
  `sha256=${createHmac('sha256', secret).update(body).digest('hex')}`;

/**
 * Addresses of single screenshots that work without signing in. `origin` is
 * this server's public origin. The key is derived from the webhook's secret,
 * so a delivery's signature never opens a screenshot.
 */
export function shotLinks(secret: string, origin: string, now = () => Date.now()) {
  const key = Buffer.from(hkdfSync('sha256', secret, '', 'zolvery feedback screenshot link', 32));
  const mac = (id: number, exp: number) =>
    createHmac('sha256', key).update(`${id}:${exp}`).digest('hex');
  return {
    /** An address of feedback `id`'s screenshot, good for a while from now. */
    sign(id: number): string {
      const exp = Math.floor(now() / 1000) + BUDGET.feedbackWebhook.linkSeconds;
      return `${origin}/api/feedback/${id}/shot/signed?exp=${exp}&sig=${mac(id, exp)}`;
    },
    /** The id whose screenshot this address opens, or null when it is forged or expired. */
    open(id: string, query: URLSearchParams): number | null {
      const exp = query.get('exp') ?? '';
      if (!/^[1-9]\d{0,14}$/.test(id) || !/^[1-9]\d{0,14}$/.test(exp)) return null;
      if (!same(mac(Number(id), Number(exp)), query.get('sig') ?? '')) return null;
      return Number(exp) * 1000 > now() ? Number(id) : null;
    },
  };
}

function off(why: string): null {
  // Never quotes a value: the address and the secret are private.
  console.warn(`The feedback webhook is off. ${why}`);
  return null;
}

/** Where feedback goes, or null while the webhook is off. Unusable settings only warn. */
export function webhookConfig({ env, dev }: Pick<Config, 'env' | 'dev'>): WebhookConfig | null {
  const raw = env.FEEDBACK_WEBHOOK_URL?.trim() ?? '';
  const secret = env.FEEDBACK_WEBHOOK_SECRET?.trim() ?? '';
  if (!raw) return secret ? off('FEEDBACK_WEBHOOK_SECRET needs FEEDBACK_WEBHOOK_URL.') : null;
  const url = URL.parse(raw);
  const local = dev && url?.protocol === 'http:' && isLoopback(url.hostname);
  if (!url || (url.protocol !== 'https:' && !local) || url.username || url.password)
    return off('FEEDBACK_WEBHOOK_URL must be an https address without credentials.');
  if (!secret) return off('FEEDBACK_WEBHOOK_URL needs FEEDBACK_WEBHOOK_SECRET to sign with.');
  return { url: url.href, secret };
}

interface Job {
  id: number;
  tries: number;
}

/**
 * Delivers in the background. `load` reads one piece before each attempt, and
 * answers null once it is gone. What waits lives in memory only.
 */
export function feedbackWebhook(
  { url, secret }: WebhookConfig,
  load: (id: number) => Promise<FeedbackEvent | null>,
  fetcher: typeof fetch = fetch,
) {
  const L = BUDGET.feedbackWebhook;
  const stop = new AbortController();
  const ready: Job[] = [];
  const later = new Set<NodeJS.Timeout>();
  const running = new Set<Promise<void>>();

  /** Null once delivered or no longer wanted. Otherwise why not, and whether to try again. */
  async function attempt(id: number): Promise<{ why: string; again: boolean } | null> {
    let body: string;
    try {
      const event = await load(id);
      if (!event || stop.signal.aborted) return null;
      body = JSON.stringify(event);
    } catch {
      return { why: 'could not read it', again: true };
    }
    const timeout = AbortSignal.timeout(L.callMs);
    try {
      const res = await fetcher(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', [SIGNATURE]: signature(secret, body) },
        body,
        // A redirect could carry feedback somewhere the operator didn't choose.
        redirect: 'manual',
        signal: AbortSignal.any([stop.signal, timeout]),
      });
      await res.body?.cancel().catch(() => {});
      const { status } = res;
      if (status >= 200 && status < 300) return null;
      return {
        why: `answered ${status}`,
        again: status === 408 || status === 429 || status >= 500,
      };
    } catch {
      // Errors from fetch can quote the address.
      return { why: timeout.aborted ? 'timed out' : 'could not be reached', again: true };
    }
  }

  async function run(job: Job) {
    job.tries++;
    const failed = await attempt(job.id);
    if (!failed || stop.signal.aborted) return;
    if (!failed.again || job.tries >= L.attempts) {
      console.error(`Feedback webhook ${failed.why}. Gave up on feedback ${job.id}.`);
      return;
    }
    console.warn(`Feedback webhook ${failed.why}. Trying feedback ${job.id} again.`);
    const timer = setTimeout(
      () => {
        later.delete(timer);
        ready.push(job);
        pump();
      },
      L.retryMs * 2 ** (job.tries - 1),
    ).unref();
    later.add(timer);
  }

  function pump() {
    while (!stop.signal.aborted && running.size < L.inFlight && ready.length) {
      const done: Promise<void> = run(ready.shift()!)
        .catch(() => console.error('Feedback webhook failed.'))
        .finally(() => {
          running.delete(done);
          pump();
        });
      running.add(done);
    }
  }

  return {
    /** Call once feedback `id` is committed. Returns at once. */
    send(id: number) {
      if (stop.signal.aborted) return;
      if (ready.length + later.size >= L.waiting) {
        console.error(`Feedback webhook has too much waiting. Skipped feedback ${id}.`);
        return;
      }
      ready.push({ id, tries: 0 });
      pump();
    },
    /** Drops what waits and ends deliveries under way. */
    async close() {
      stop.abort();
      for (const t of later) clearTimeout(t);
      later.clear();
      ready.length = 0;
      await Promise.all(running);
    },
  };
}
