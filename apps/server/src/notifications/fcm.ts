// Firebase Cloud Messaging: the HTTP v1 API, with each alert encrypted for its device.
import { createPrivateKey, type KeyObject } from 'node:crypto';
import type { FcmClient, FcmData, FcmMessage, Subscribe } from 'zolvery/platform';
import { BUDGET } from '../core/config';
import { readCapped } from '../core/http';
import { rs256 } from '../core/jwt';
import { Refused } from './outcomes';
import type { Alert, Delivery, Device, Transport } from './service';
import { deviceKeys, outcome, seal } from './webpush';

const TOKEN_URL = 'https://oauth2.googleapis.com/token';
const SEND_URL = 'https://fcm.googleapis.com';
const SCOPE = 'https://www.googleapis.com/auth/firebase.messaging';
const MINUTE = 60_000;
/** How long before Google's token expires a new one is fetched. */
const EARLY_MS = 5 * MINUTE;
const ANSWER_MAX = 8192;
/** FCM keeps a message four weeks at most. */
const TTL_MAX = 28 * 86_400;

/** Firebase installation IDs are 22 characters today. */
const isInstallation = (v: string) => /^[A-Za-z0-9_-]{20,64}$/.test(v);
/** Older Google Play services may still answer with a registration token. */
const isToken = (v: string) => /^[A-Za-z0-9_-]{8,64}:[A-Za-z0-9_-]{20,400}$/.test(v);
const isAddress = (v: unknown): v is string =>
  typeof v === 'string' && (isInstallation(v) || isToken(v));

export interface FcmKeys {
  client: FcmClient;
  email: string;
  id?: string;
  key: KeyObject;
}

/** The service account and app for FCM, or null when none are set. */
export function fcmKeys(env: NodeJS.ProcessEnv): FcmKeys | null {
  const raw = env.FCM_SERVICE_ACCOUNT?.trim();
  const app = env.FCM_ANDROID_APP_ID?.trim();
  const apiKey = env.FCM_ANDROID_API_KEY?.trim();
  if (!raw && !app && !apiKey) return null;
  if (!raw || !app || !apiKey)
    throw new Error(
      'Set FCM_SERVICE_ACCOUNT, FCM_ANDROID_APP_ID, and FCM_ANDROID_API_KEY together, or none',
    );
  if (!/^1:\d{1,20}:android:[0-9a-f]{1,64}$/.test(app))
    throw new Error('FCM_ANDROID_APP_ID is the mobilesdk_app_id in google-services.json');
  if (!/^AIza[A-Za-z0-9_-]{35}$/.test(apiKey))
    throw new Error('FCM_ANDROID_API_KEY is the api_key in google-services.json');
  const wrong = new Error('FCM_SERVICE_ACCOUNT is not a Google service account JSON key in base64');
  let o: Record<string, unknown>;
  let key: KeyObject;
  if (
    raw.length > 4096 ||
    !/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(raw)
  )
    throw wrong;
  try {
    o = JSON.parse(Buffer.from(raw, 'base64').toString());
    key = createPrivateKey(String(o.private_key));
  } catch {
    throw wrong;
  }
  const { type, project_id: project, client_email: email, private_key_id: id, token_uri: at } = o;
  if (
    type !== 'service_account' ||
    key.asymmetricKeyType !== 'rsa' ||
    (key.asymmetricKeyDetails?.modulusLength ?? 0) < 2048 ||
    typeof project !== 'string' ||
    !/^[a-z0-9-]{6,30}$/.test(project) ||
    typeof email !== 'string' ||
    !/^[^\s@]+@[^\s@]+\.gserviceaccount\.com$/.test(email) ||
    (at !== undefined && at !== TOKEN_URL)
  )
    throw wrong;
  return {
    client: { project, app, key: apiKey },
    email,
    ...(typeof id === 'string' && id ? { id } : {}),
    key,
  };
}

export function fcmMessage(a: Alert): FcmMessage {
  const url = new URL(a.url);
  return {
    kind: a.kind,
    title: a.title,
    body: a.body,
    path: url.pathname + url.search,
    tag: a.tag,
    badge: a.badge,
    ...(a.image ? { image: a.image } : {}),
  };
}

/** What an answer from FCM means. */
export function fcmOutcome(status: number, reason: string): Delivery {
  if (reason === 'UNREGISTERED') return 'gone';
  if (status === 401) return 'retry';
  // Only that reason drops a device, so a wrong project can't drop them all.
  const out = outcome(status);
  return out === 'gone' ? 'failed' : out;
}

function reasonOf(text: string): string {
  try {
    const e = JSON.parse(text).error;
    const found = [
      ...(Array.isArray(e?.details) ? e.details.map((d: any) => d?.errorCode) : []),
      e?.status,
    ].find((r) => typeof r === 'string' && /^[A-Z_]{1,40}$/.test(r));
    return found ?? '';
  } catch {
    return '';
  }
}

class Denied extends Error {}

export function fcm(o: { keys: FcmKeys; post?: typeof fetch; now?: () => number }): Transport {
  const { keys, now = Date.now } = o;
  const post: typeof fetch = (url, init) => (o.post ?? fetch)(url, init);
  const to = `${SEND_URL}/v1/projects/${keys.client.project}/messages:send`;
  let token: { value: string; until: number } | null = null;
  let asking: Promise<string> | null = null;
  let warned = 0;

  const call = async (url: string, headers: Record<string, string>, body: string) => {
    const res = await post(url, {
      method: 'POST',
      redirect: 'manual',
      signal: AbortSignal.timeout(BUDGET.notifications.sendMs),
      headers,
      body,
    });
    return { status: res.status, text: await readCapped(res, ANSWER_MAX).catch(() => '') };
  };

  const fetchToken = async () => {
    const iat = Math.floor(now() / 1000);
    const assertion = rs256(
      { alg: 'RS256', typ: 'JWT', ...(keys.id ? { kid: keys.id } : {}) },
      { iss: keys.email, scope: SCOPE, aud: TOKEN_URL, iat, exp: iat + 3600 },
      keys.key,
    );
    const { status, text } = await call(
      TOKEN_URL,
      { 'content-type': 'application/x-www-form-urlencoded' },
      new URLSearchParams({
        grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
        assertion,
      }).toString(),
    );
    if (status === 400 || status === 401 || status === 403)
      throw new Denied(`FCM credential refused with ${status}`);
    if (status !== 200) throw new Error(`Google answered ${status}`);
    const { access_token: value, expires_in: lasts } = JSON.parse(text);
    if (typeof value !== 'string' || !value) throw new Error('Google gave no token');
    const ms = (typeof lasts === 'number' ? lasts : 3600) * 1000;
    token = { value, until: now() + Math.max(ms - EARLY_MS, ms / 2) };
    return value;
  };
  const bearer = () => {
    if (token && token.until > now()) return Promise.resolve(token.value);
    asking ??= fetchToken().finally(() => {
      asking = null;
    });
    return asking;
  };
  const warn = (line: string) => {
    if (now() - warned <= MINUTE) return;
    warned = now();
    console.error(line);
  };

  const deliver = async (
    device: Device,
    data: FcmData,
    ttl: number,
    android: Record<string, string>,
  ): Promise<Delivery> => {
    if (!isAddress(device.endpoint)) return 'gone';
    try {
      const used = await bearer();
      const { status, text } = await call(
        to,
        { authorization: `Bearer ${used}`, 'content-type': 'application/json' },
        JSON.stringify({
          message: {
            ...(isInstallation(device.endpoint)
              ? { fid: device.endpoint }
              : { token: device.endpoint }),
            data,
            android: { ...android, ttl: `${Math.min(Math.max(0, Math.floor(ttl)), TTL_MAX)}s` },
          },
        }),
      );
      if (status === 401 && token?.value === used) token = null;
      const reason = status === 200 ? '' : reasonOf(text);
      const out = fcmOutcome(status, reason);
      // Installation IDs identify devices, so only the answer is logged.
      if (out === 'failed') warn(`FCM answered ${status} ${reason}`.trim());
      return out;
    } catch (e) {
      if (!(e instanceof Denied)) return 'retry';
      warn(e.message);
      return 'failed';
    }
  };

  return {
    accept({ endpoint, keys: given }: Partial<Subscribe>): Device {
      if (!isAddress(endpoint))
        throw new Refused('device', 400, "This device's notification id isn't valid");
      // Widgets hear only that something changed, and need no keys.
      if (given === undefined) return { endpoint, keys: '' };
      const kept = deviceKeys(given);
      if (!kept) throw new Refused('device', 400, "This device's notification keys aren't valid");
      return { endpoint, keys: kept };
    },
    async send(device, alert) {
      if (!device.keys) return 'gone';
      const sealed = seal(fcmMessage(alert), device.keys).toString('base64url');
      // No collapse key: FCM keeps four at most, and the app replaces alerts by tag.
      return deliver(device, { sealed }, alert.ttl, { priority: 'high' });
    },
    // High priority is for messages the player sees.
    wake: (device, ttl) =>
      deliver(device, { wake: '1' }, ttl, { priority: 'normal', collapse_key: 'widgets' }),
  };
}
