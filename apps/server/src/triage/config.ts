import { BUDGET } from '../core/config';

export interface WebhookConfig {
  url: string;
  key: string;
  /** Least time between two webhooks. */
  gapMs: number;
}

export interface TriageConfig {
  /** The token that reads feedback, or null while that is off. */
  token: string | null;
  /** Where news of feedback goes, or null while that is off. */
  webhook: WebhookConfig | null;
}

const TOKEN_MIN = 32;
const SECRET_MAX = 1024;
const GAP_MAX = 24 * 60;

/** Printable ASCII without spaces, which a bearer header carries unchanged. */
const isSecret = (v: string) => v.length <= SECRET_MAX && /^[\x21-\x7e]+$/.test(v);

function httpsUrl(v: string): string | null {
  if (!/^https:\/\//i.test(v)) return null;
  const url = URL.parse(v);
  if (url?.protocol !== 'https:' || !url.hostname) return null;
  if (url.username || url.password || url.hash) return null;
  return url.href;
}

function off(what: string, why: string): null {
  // Never quotes a value: the address and both secrets are private.
  console.warn(`${what} is off. ${why}`);
  return null;
}

const API = 'The feedback triage API';
const HOOK = 'The feedback webhook';

function readToken(token: string): string | null {
  if (!token) return null;
  if (token.length < TOKEN_MIN || !isSecret(token))
    return off(
      API,
      `ZOLVERY_FEEDBACK_TOKEN needs ${TOKEN_MIN} to ${SECRET_MAX} characters without spaces.`,
    );
  return token;
}

function readWebhook(raw: string, key: string, gap: string): WebhookConfig | null {
  if (!raw && !key) return null;
  if (!raw || !key)
    return off(HOOK, 'Set both ZOLVERY_FEEDBACK_WEBHOOK_URL and ZOLVERY_FEEDBACK_WEBHOOK_KEY.');
  const url = httpsUrl(raw);
  if (!url)
    return off(HOOK, 'ZOLVERY_FEEDBACK_WEBHOOK_URL must be an https address without credentials.');
  if (!isSecret(key))
    return off(
      HOOK,
      `ZOLVERY_FEEDBACK_WEBHOOK_KEY must be the key alone, up to ${SECRET_MAX} characters without spaces.`,
    );
  let gapMs = BUDGET.triage.gapMs;
  if (gap) {
    const minutes = /^\d{1,4}$/.test(gap) ? Number(gap) : 0;
    if (minutes < 1 || minutes > GAP_MAX)
      return off(HOOK, `ZOLVERY_FEEDBACK_WEBHOOK_GAP must be 1 to ${GAP_MAX} minutes.`);
    gapMs = minutes * 60_000;
  }
  return { url, key, gapMs };
}

/**
 * Reads the settings for triage. Both parts are optional and off by default,
 * so incomplete or unusable settings only warn and leave that part off.
 */
export function triageConfig(env: NodeJS.ProcessEnv): TriageConfig {
  const token = env.ZOLVERY_FEEDBACK_TOKEN?.trim() ?? '';
  const url = env.ZOLVERY_FEEDBACK_WEBHOOK_URL?.trim() ?? '';
  const key = env.ZOLVERY_FEEDBACK_WEBHOOK_KEY?.trim() ?? '';
  const gap = env.ZOLVERY_FEEDBACK_WEBHOOK_GAP?.trim() ?? '';
  if (token && token === key) {
    off(
      'Feedback triage',
      'ZOLVERY_FEEDBACK_TOKEN and ZOLVERY_FEEDBACK_WEBHOOK_KEY must be different secrets.',
    );
    return { token: null, webhook: null };
  }
  return { token: readToken(token), webhook: readWebhook(url, key, gap) };
}
