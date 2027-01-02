// Web push: RFC 8030 delivery, RFC 8291 encryption, and RFC 8292 (VAPID) signing.
import {
  createCipheriv,
  createECDH,
  createHash,
  createPrivateKey,
  generateKeyPairSync,
  hkdfSync,
  type JsonWebKey,
  type KeyObject,
  randomBytes,
} from 'node:crypto';
import { APP_ICONS, markAlert, type PushMessage } from 'zolvery/platform';
import { BUDGET } from '../core/config';
import { es256 } from '../core/jwt';
import { Refused } from './outcomes';
import type { Alert, Delivery, Device, Transport } from './service';

const b64 = (b: Uint8Array | string) => Buffer.from(b).toString('base64url');
const bytes = (s: string) => Buffer.from(s, 'base64url');

// The server posts only to the push services of known browsers.
const HOSTS = new Set([
  'fcm.googleapis.com',
  'android.googleapis.com',
  'jmt17.google.com',
  'updates.push.services.mozilla.com',
]);
const DOMAINS = ['.push.apple.com', '.notify.windows.com', '.push.services.mozilla.com'];
const ENDPOINT_MAX = 1024;

/** The push service address, or null when it isn't one of a known browser. */
export function pushService(raw: unknown): URL | null {
  if (typeof raw !== 'string' || raw.length > ENDPOINT_MAX) return null;
  const url = URL.parse(raw);
  if (url?.protocol !== 'https:' || url.port || url.username || url.password) return null;
  const host = url.hostname;
  if (!/^[a-z0-9.-]+$/.test(host)) return null;
  return HOSTS.has(host) || DOMAINS.some((d) => host.endsWith(d)) ? url : null;
}

const curve = () => createECDH('prime256v1');
function fresh() {
  const c = curve();
  c.generateKeys();
  return c;
}
const derive = (secret: Buffer, salt: Buffer, info: Buffer | string, n: number) =>
  Buffer.from(hkdfSync('sha256', secret, salt, info, n));

function key(raw: unknown, n: number): Buffer | null {
  if (typeof raw !== 'string' || raw.length > 128 || !/^[\w-]+=*$/.test(raw)) return null;
  const b = bytes(raw);
  return b.length === n ? b : null;
}

/** A device's keys as stored, or null when they aren't valid. */
export function deviceKeys(keys: { p256dh?: unknown; auth?: unknown } | undefined) {
  const p256dh = key(keys?.p256dh, 65);
  const auth = key(keys?.auth, 16);
  if (!p256dh || !auth || p256dh[0] !== 4) return null;
  try {
    fresh().computeSecret(p256dh);
  } catch {
    return null;
  }
  return `${b64(p256dh)}.${b64(auth)}`;
}

/** Encrypts `message` for keys stored by `deviceKeys`. */
export function seal(message: unknown, keys: string): Buffer {
  const [p256dh, auth] = keys.split('.').map(bytes);
  return encrypt(Buffer.from(JSON.stringify(message)), { p256dh, auth });
}

/** Encrypts one message for a browser. Tests fix the sender's key and the salt. */
export function encrypt(
  text: Buffer,
  to: { p256dh: Buffer; auth: Buffer },
  from = fresh(),
  salt: Buffer = randomBytes(16),
): Buffer {
  const mine = from.getPublicKey();
  const shared = from.computeSecret(to.p256dh);
  const info = Buffer.concat([Buffer.from('WebPush: info\0'), to.p256dh, mine]);
  const secret = derive(shared, to.auth, info, 32);
  const cipher = createCipheriv(
    'aes-128-gcm',
    derive(secret, salt, 'Content-Encoding: aes128gcm\0', 16),
    derive(secret, salt, 'Content-Encoding: nonce\0', 12),
  );
  const head = Buffer.alloc(5);
  head.writeUInt32BE(4096);
  head[4] = mine.length;
  // 2 marks the last record.
  const body = cipher.update(Buffer.concat([text, Buffer.from([2])]));
  return Buffer.concat([salt, head, mine, body, cipher.final(), cipher.getAuthTag()]);
}

/** A new key pair for signing, as stored. */
export const newSigner = () =>
  JSON.stringify(
    generateKeyPairSync('ec', { namedCurve: 'prime256v1' }).privateKey.export({ format: 'jwk' }),
  );

export interface Signer {
  /** The uncompressed public key, in base64url. */
  publicKey: string;
  /** The `Authorization` header for one push service. */
  header(audience: string): string;
}

const HOUR = 3600_000;

/** `subject` is a `mailto:` or https address where push services can reach the operator. */
export function signer(stored: string, subject: string, now = Date.now): Signer {
  const jwk = JSON.parse(stored) as JsonWebKey;
  const secret: KeyObject = createPrivateKey({ key: jwk, format: 'jwk' });
  const publicKey = b64(Buffer.concat([Buffer.from([4]), bytes(jwk.x!), bytes(jwk.y!)]));
  // Apple asks for tokens to be reused for at least an hour.
  const made = new Map<string, { value: string; until: number }>();
  return {
    publicKey,
    header(aud) {
      const hit = made.get(aud);
      if (hit && hit.until > now()) return hit.value;
      const token = es256(
        { typ: 'JWT', alg: 'ES256' },
        { aud, exp: Math.floor((now() + 12 * HOUR) / 1000), sub: subject },
        secret,
      );
      const value = `vapid t=${token}, k=${publicKey}`;
      if (made.size >= 50) made.clear();
      made.set(aud, { value, until: now() + 6 * HOUR });
      return value;
    },
  };
}

export function message(a: Alert, origin: string): PushMessage {
  return {
    web_push: 8030,
    app_badge: a.badge,
    ...(a.webOnly ? { web_only: true as const } : {}),
    notification: {
      title: a.title,
      body: a.body,
      lang: 'en',
      // Marked here so that workers from before the mark carry it too.
      navigate: markAlert(new URL(a.url), !a.webOnly).href,
      tag: a.tag,
      renotify: true,
      icon: origin + APP_ICONS.small,
      badge: origin + APP_ICONS.badge,
      ...(a.image ? { image: a.image } : {}),
      app_badge: a.badge,
    },
  };
}

/** What an answer from a push service means. */
export function outcome(status: number): Delivery {
  if (status >= 200 && status < 300) return 'sent';
  if (status === 404 || status === 410) return 'gone';
  return status === 429 || status >= 500 ? 'retry' : 'failed';
}

export function webPush(o: {
  signer: () => Promise<Signer>;
  origin: string;
  post?: typeof fetch;
}): Transport {
  const post = o.post ?? fetch;
  let warned = 0;
  return {
    accept({ endpoint, keys }): Device {
      const url = pushService(endpoint);
      if (!url) throw new Refused('service', 400, "Notifications don't work in this browser yet");
      const kept = deviceKeys(keys);
      if (!kept) throw new Refused('device', 400, "This browser's notification keys aren't valid");
      return { endpoint: url.href, keys: kept };
    },
    async send(device, alert) {
      const url = pushService(device.endpoint);
      if (!url) return 'gone';
      const body = seal(message(alert, o.origin), device.keys);
      try {
        const res = await post(url, {
          method: 'POST',
          redirect: 'manual',
          signal: AbortSignal.timeout(BUDGET.notifications.sendMs),
          headers: {
            authorization: (await o.signer()).header(url.origin),
            'content-encoding': 'aes128gcm',
            'content-type': 'application/octet-stream',
            ttl: String(alert.ttl),
            urgency: 'high',
            // Lets the push service drop an older undelivered message about the same table.
            topic: createHash('sha256').update(alert.tag).digest('base64url').slice(0, 32),
          },
          body: new Uint8Array(body),
        });
        await res.body?.cancel().catch(() => {});
        const out = outcome(res.status);
        // Endpoints identify devices, so only the service is logged.
        if (out === 'failed' && Date.now() - warned > 60_000) {
          warned = Date.now();
          console.error(`Push service ${url.hostname} answered ${res.status}`);
        }
        return out;
      } catch {
        return 'retry';
      }
    },
  };
}
