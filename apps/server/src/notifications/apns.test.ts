import { createPublicKey, generateKeyPairSync, verify } from 'node:crypto';
import { createServer, type Http2Server, type IncomingHttpHeaders } from 'node:http2';
import type { AddressInfo } from 'node:net';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { BUDGET } from '../core/config';
import { arena } from '../matches/testing';
import moderation from '../moderation';
import tables from '../tables';
import { atTable, rally } from '../tables/testing';
import notifications from '.';
import { apns, apnsKeys, apnsMessage, apnsOutcome, loggedApns } from './apns';
import { type Alert, NOTIFICATIONS, type Transport } from './service';

const pem = generateKeyPairSync('ec', { namedCurve: 'prime256v1' })
  .privateKey.export({ format: 'pem', type: 'pkcs8' })
  .toString();
const env = { APPLE_TEAM_ID: 'ABCDE12345', APNS_KEY_ID: 'KEY1234567', APNS_PRIVATE_KEY: pem };
const keys = apnsKeys(env)!;
const token = 'ab'.repeat(32);
const alert: Alert = {
  kind: 'turn',
  table: 't1',
  title: 'Your turn in Chess',
  body: 'Sam moved',
  url: 'https://zolvery.test/table/t1?turn=abcd1234.7',
  tag: 'table-t1',
  badge: 2,
  ttl: 600,
};

let server: Http2Server;
let host: string;
let got: { headers: IncomingHttpHeaders; body: any }[];
let answer: { status: number; reason?: string } | null;
let sessions: number;
let via: Transport;
let clock: number;
const sendMs = BUDGET.notifications.sendMs;

beforeEach(async () => {
  got = [];
  answer = { status: 200 };
  sessions = 0;
  clock = Date.UTC(2027, 0, 1);
  server = createServer();
  server.on('session', () => sessions++);
  server.on('stream', (s, headers) => {
    let text = '';
    s.on('data', (c) => (text += c));
    s.on('end', () => {
      got.push({ headers, body: JSON.parse(text) });
      if (!answer) return;
      s.respond({ ':status': answer.status });
      s.end(answer.reason ? JSON.stringify({ reason: answer.reason }) : '');
    });
  });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  host = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  via = apns({ keys, hosts: { production: host, sandbox: host }, now: () => clock });
});
afterEach(async () => {
  BUDGET.notifications.sendMs = sendMs;
  vi.restoreAllMocks();
  via.close!();
  await new Promise((r) => server.close(r));
});

it('reads the key in the forms an env file allows', () => {
  expect(apnsKeys({})).toBeNull();
  const bare = pem.replace(/-----[A-Z ]+-----|\s/g, '');
  for (const k of [pem, pem.replaceAll('\n', '\\n'), bare])
    expect(apnsKeys({ ...env, APNS_PRIVATE_KEY: k })?.id).toBe('KEY1234567');
  expect(() => apnsKeys({ APNS_KEY_ID: 'KEY1234567' })).toThrow(/both/);
  expect(() => apnsKeys({ ...env, APPLE_TEAM_ID: '' })).toThrow(/APPLE_TEAM_ID/);
  expect(() => apnsKeys({ ...env, APNS_KEY_ID: 'x' })).toThrow(/APNS_KEY_ID/);
  expect(() => apnsKeys({ ...env, APNS_PRIVATE_KEY: 'secret-junk' })).toThrow(
    /^APNS_PRIVATE_KEY is not the \.p8 key Apple issued$/,
  );
});

it('accepts only device tokens and known environments', () => {
  expect(via.accept({ endpoint: token.toUpperCase() })).toEqual({
    endpoint: token,
    keys: 'production',
  });
  expect(via.accept({ endpoint: token, environment: 'sandbox' }).keys).toBe('sandbox');
  for (const bad of ['', 'abcd', `${token}/x`, 'zz'.repeat(32), 'a'.repeat(65), 7])
    expect(() => via.accept({ endpoint: bad as string })).toThrow(/token/);
  expect(() => via.accept({ endpoint: token, environment: 'toString' as any })).toThrow(
    /environment/,
  );
});

it('wakes widgets without saying anything', async () => {
  expect(await via.wake!(via.accept({ endpoint: token }), 1800)).toBe('sent');
  expect(got[0].headers).toMatchObject({
    ':path': `/3/device/${token}`,
    'apns-topic': 'app.aprovan.zolvery.push-type.widgets',
    'apns-push-type': 'widgets',
  });
  expect(got[0].body).toEqual({ aps: { 'content-changed': true } });
  answer = { status: 410, reason: 'Unregistered' };
  expect(await via.wake!(via.accept({ endpoint: token }), 1800)).toBe('gone');
});

it('names the widget entry only for news of a match', () => {
  expect(apnsMessage(alert).zolvery.widget).toBe('_table_t1');
  expect(apnsMessage({ ...alert, kind: 'invited' }).zolvery.widget).toBeUndefined();
  expect(apnsMessage({ ...alert, kind: 'joined' }).zolvery.widget).toBeUndefined();
});

it('sends signed alerts over one connection', async () => {
  const d = via.accept({ endpoint: token });
  expect(await via.send(d, alert)).toBe('sent');
  expect(
    await via.send(d, { ...alert, image: 'https://zolvery.test/preview/table/t1/a.png' }),
  ).toBe('sent');
  expect(sessions).toBe(1);
  const [first, second] = got;
  expect(first.headers).toMatchObject({
    ':method': 'POST',
    ':path': `/3/device/${token}`,
    'apns-topic': 'app.aprovan.zolvery',
    'apns-push-type': 'alert',
    'apns-collapse-id': 'table-t1',
    'apns-expiration': String(clock / 1000 + 600),
  });
  expect(first.body).toEqual({
    aps: {
      alert: { title: alert.title, body: alert.body },
      badge: 2,
      sound: 'default',
      'thread-id': 'table-t1',
    },
    zolvery: {
      kind: 'turn',
      table: 't1',
      path: '/table/t1?turn=abcd1234.7',
      widget: '_table_t1',
    },
  });
  expect(second.body.aps['mutable-content']).toBe(1);
  expect(second.body.zolvery.image).toContain('/preview/table/t1/');

  const auth = first.headers.authorization!;
  expect(second.headers.authorization).toBe(auth);
  const [h, c, s] = auth.replace('bearer ', '').split('.');
  const read = (p: string) => JSON.parse(Buffer.from(p, 'base64url').toString());
  expect(read(h)).toEqual({ alg: 'ES256', kid: 'KEY1234567' });
  expect(read(c)).toEqual({ iss: 'ABCDE12345', iat: clock / 1000 });
  const key = { key: createPublicKey(keys.key), dsaEncoding: 'ieee-p1363' as const };
  expect(verify('sha256', Buffer.from(`${h}.${c}`), key, Buffer.from(s, 'base64url'))).toBe(true);

  clock += 45 * 60_000;
  await via.send(d, alert);
  expect(got[2].headers.authorization).not.toBe(auth);
});

it('reads what APNs answers', async () => {
  const logged = vi.spyOn(console, 'error').mockImplementation(() => {});
  const d = via.accept({ endpoint: token, environment: 'sandbox' });
  answer = { status: 410, reason: 'Unregistered' };
  expect(await via.send(d, alert)).toBe('gone');
  answer = { status: 403, reason: 'InvalidProviderToken' };
  expect(await via.send(d, alert)).toBe('failed');
  expect(logged).toHaveBeenCalledWith('APNs answered 403 InvalidProviderToken');
  expect(apnsOutcome(400, 'BadDeviceToken')).toBe('gone');
  expect(apnsOutcome(400, 'DeviceTokenNotForTopic')).toBe('failed');
  expect(apnsOutcome(404, 'BadPath')).toBe('failed');
  expect(apnsOutcome(403, 'ExpiredProviderToken')).toBe('retry');
  expect(apnsOutcome(429, 'TooManyRequests')).toBe('retry');
  expect(apnsOutcome(503, 'ServiceUnavailable')).toBe('retry');
});

it('tries again after a silent or unreachable service', async () => {
  const d = via.accept({ endpoint: token });
  BUDGET.notifications.sendMs = 100;
  answer = null;
  expect(await via.send(d, alert)).toBe('retry');
  answer = { status: 200 };
  expect(await via.send(d, alert)).toBe('sent');
  expect(sessions).toBe(2);
  const away = 'http://127.0.0.1:1';
  const lost = apns({ keys, hosts: { production: away, sandbox: away } });
  expect(await lost.send(d, alert)).toBe('retry');
  lost.close!();
});

it('logs instead of sending on a development server', async () => {
  const lines: string[] = [];
  const dev = loggedApns((l) => lines.push(l));
  expect(await dev.send(dev.accept({ endpoint: token }), alert)).toBe('sent');
  expect(lines[0]).toContain('Your turn in Chess');
  expect(lines[0]).not.toContain(token);

  const wait = BUDGET.notifications.waitMs;
  BUDGET.notifications.waitMs = 10;
  const logged = vi.spyOn(console, 'log').mockImplementation(() => {});
  const a = await arena({ rally }, ['ann', 'bob'], [tables, moderation, notifications]);
  try {
    const ann = a.as('ann');
    expect((await ann('/notifications')).body.transports).toEqual(['web', 'apns']);
    const on = await ann('/notifications', { transport: 'apns', endpoint: token });
    expect(on.body.on).toBe(true);
    await atTable(a).started();
    await new Promise((r) => setTimeout(r, 30));
    await a.app.services.get(NOTIFICATIONS).idle();
    expect(logged.mock.calls.flat().join('\n')).toContain('"kind":"started"');
  } finally {
    BUDGET.notifications.waitMs = wait;
    await a.close();
  }
});
