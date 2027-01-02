// Apple Push Notification service: token authentication over HTTP/2.
import type { KeyObject } from 'node:crypto';
import { type ClientHttp2Session, connect } from 'node:http2';
import {
  type ApnsEnvironment,
  type ApnsMessage,
  IOS_BUNDLE,
  isWidgetId,
  type Subscribe,
  tableWidget,
} from 'zolvery/platform';
import { BUDGET } from '../core/config';
import { appleKey, es256 } from '../core/jwt';
import { Refused } from './outcomes';
import type { Alert, Delivery, Device, Transport } from './service';
import { outcome } from './webpush';

const HOSTS: Record<ApnsEnvironment, string> = {
  production: 'https://api.push.apple.com',
  sandbox: 'https://api.sandbox.push.apple.com',
};
const isEnvironment = (v: unknown): v is ApnsEnvironment =>
  typeof v === 'string' && Object.hasOwn(HOSTS, v);
/** Apple doesn't promise a length. Tokens today are 32 bytes. */
const isToken = (v: unknown): v is string =>
  typeof v === 'string' && /^(?:[0-9a-fA-F]{2}){32,100}$/.test(v);

const MINUTE = 60_000;
/** Apple refuses tokens older than an hour and renewals more often than every 20 minutes. */
const TOKEN_MS = 40 * MINUTE;
const RENEW_MS = 20 * MINUTE;
const IDLE_MS = 5 * MINUTE;
const ANSWER_MAX = 2048;

export interface ApnsKeys {
  team: string;
  id: string;
  key: KeyObject;
}

/** The keys for APNs, or null when none are set. */
export function apnsKeys(env: NodeJS.ProcessEnv): ApnsKeys | null {
  const id = env.APNS_KEY_ID?.trim();
  const raw = env.APNS_PRIVATE_KEY?.trim();
  if (!id && !raw) return null;
  if (!id || !raw) throw new Error('Set both APNS_KEY_ID and APNS_PRIVATE_KEY, or neither');
  const team = env.APPLE_TEAM_ID?.trim();
  if (!team) throw new Error('APNs needs APPLE_TEAM_ID');
  if (!/^[A-Z0-9]{10}$/.test(id)) throw new Error('APNS_KEY_ID is the ten-character key id');
  return { team, id, key: appleKey(raw, 'APNS_PRIVATE_KEY') };
}

export function apnsMessage(a: Alert): ApnsMessage {
  const url = new URL(a.url);
  // Invitations and tables still filling have no match to show.
  const entry =
    !a.table || a.kind === 'invited' || a.kind === 'joined' ? null : tableWidget(a.table);
  return {
    aps: {
      alert: { title: a.title, body: a.body },
      badge: a.badge,
      sound: 'default',
      'thread-id': a.tag,
      ...(a.image ? { 'mutable-content': 1 as const } : {}),
    },
    zolvery: {
      kind: a.kind,
      ...(a.table ? { table: a.table } : {}),
      path: url.pathname + url.search,
      ...(isWidgetId(entry) ? { widget: entry } : {}),
      ...(a.image ? { image: a.image } : {}),
    },
  };
}

/** WidgetKit's push: it only says that content changed. */
export const WIDGET_TOPIC = `${IOS_BUNDLE}.push-type.widgets`;
export const WIDGET_MESSAGE = { aps: { 'content-changed': true } };

/** What an answer from APNs means. */
export function apnsOutcome(status: number, reason: string): Delivery {
  if (status === 410 || (status === 400 && reason === 'BadDeviceToken')) return 'gone';
  if (status === 403 && reason === 'ExpiredProviderToken') return 'retry';
  // Only Apple's own reasons above drop a device, so a wrong path can't drop them all.
  const out = outcome(status);
  return out === 'gone' ? 'failed' : out;
}

function accept({ endpoint, environment = 'production' }: Partial<Subscribe>): Device {
  if (!isToken(endpoint))
    throw new Refused('device', 400, "This device's notification token isn't valid");
  if (!isEnvironment(environment))
    throw new Refused('device', 400, 'environment is production or sandbox');
  return { endpoint: endpoint.toLowerCase(), keys: environment };
}

/** Stands in for APNs on a development server without keys. */
export function loggedApns(log: (line: string) => void = console.log): Transport {
  return {
    accept,
    async send(device, alert) {
      log(`apns (${device.keys}): ${JSON.stringify(apnsMessage(alert))}`);
      return 'sent';
    },
    async wake(device) {
      log(`apns (${device.keys}): widgets`);
      return 'sent';
    },
  };
}

export function apns(o: {
  keys: ApnsKeys;
  hosts?: Record<ApnsEnvironment, string>;
  now?: () => number;
}): Transport {
  const { keys, hosts = HOSTS, now = Date.now } = o;
  const open = new Map<ApnsEnvironment, ClientHttp2Session>();
  let token: { value: string; at: number } | null = null;
  let warned = 0;

  const bearer = () => {
    if (!token || now() - token.at >= TOKEN_MS)
      token = {
        at: now(),
        value: es256(
          { alg: 'ES256', kid: keys.id },
          { iss: keys.team, iat: Math.floor(now() / 1000) },
          keys.key,
        ),
      };
    return token;
  };

  const session = (env: ApnsEnvironment) => {
    const held = open.get(env);
    if (held && !held.closed && !held.destroyed) return held;
    const s = connect(hosts[env]);
    const forget = () => {
      if (open.get(env) === s) open.delete(env);
    };
    s.on('error', () => {
      forget();
      s.destroy();
    });
    s.on('goaway', () => {
      forget();
      s.close();
    });
    s.on('close', forget);
    s.setTimeout(IDLE_MS, () => s.close());
    s.unref();
    open.set(env, s);
    return s;
  };

  const post = (env: ApnsEnvironment, headers: Record<string, string>, body: string) =>
    new Promise<{ status: number; reason: string }>((done, fail) => {
      const s = session(env);
      const req = s.request({ ':method': 'POST', ...headers });
      const timer = setTimeout(() => {
        fail(new Error('APNs took too long'));
        req.close();
        // A connection that stopped answering is likely dead.
        if (open.get(env) === s) open.delete(env);
        s.destroy();
      }, BUDGET.notifications.sendMs);
      timer.unref();
      let status = 0;
      let text = '';
      req.setEncoding('utf8');
      req.on('response', (h) => {
        status = Number(h[':status']);
      });
      req.on('data', (chunk: string) => {
        if (text.length < ANSWER_MAX) text += chunk.slice(0, ANSWER_MAX - text.length);
      });
      req.on('error', fail);
      req.on('close', () => {
        clearTimeout(timer);
        if (!status) return fail(new Error('APNs closed the connection'));
        let reason = '';
        try {
          const r = text ? JSON.parse(text).reason : '';
          if (typeof r === 'string' && /^[A-Za-z]{1,60}$/.test(r)) reason = r;
        } catch {}
        done({ status, reason });
      });
      req.end(body);
    });

  const deliver = async (
    device: Device,
    headers: Record<string, string>,
    ttl: number,
    message: unknown,
  ): Promise<Delivery> => {
    const env = device.keys;
    if (!isToken(device.endpoint) || !isEnvironment(env)) return 'gone';
    const used = bearer();
    try {
      const { status, reason } = await post(
        env,
        {
          ':path': `/3/device/${device.endpoint}`,
          authorization: `bearer ${used.value}`,
          ...headers,
          'apns-expiration': String(Math.floor(now() / 1000) + ttl),
          'content-type': 'application/json',
        },
        JSON.stringify(message),
      );
      if (reason === 'ExpiredProviderToken' && token === used && now() - used.at >= RENEW_MS)
        token = null;
      const out = apnsOutcome(status, reason);
      // Device tokens identify devices, so only the answer is logged.
      if (out === 'failed' && now() - warned > MINUTE) {
        warned = now();
        console.error(`APNs answered ${status} ${reason}`.trim());
      }
      return out;
    } catch {
      return 'retry';
    }
  };

  return {
    accept,
    send: (device, alert) =>
      deliver(
        device,
        {
          'apns-topic': IOS_BUNDLE,
          'apns-push-type': 'alert',
          'apns-priority': '10',
          'apns-collapse-id': alert.tag.slice(0, 64),
        },
        alert.ttl,
        apnsMessage(alert),
      ),
    wake: (device, ttl) =>
      deliver(
        device,
        { 'apns-topic': WIDGET_TOPIC, 'apns-push-type': 'widgets' },
        ttl,
        WIDGET_MESSAGE,
      ),
    close() {
      for (const s of open.values()) s.destroy();
      open.clear();
    },
  };
}
