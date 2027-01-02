import {
  createDecipheriv,
  createECDH,
  createHash,
  createPublicKey,
  generateKeyPairSync,
  hkdfSync,
  randomBytes,
  verify,
} from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { signIn } from '../auth/testing';
import { PLAYERS } from '../core/app';
import { BUDGET } from '../core/config';
import { testStore } from '../core/db/teststore';
import type { Store } from '../core/store';
import { arena } from '../matches/testing';
import moderation from '../moderation';
import privacy from '../privacy';
import tables from '../tables';
import { atTable, probed, rally } from '../tables/testing';
import { notificationsFeature } from '.';
import { fcm, fcmKeys, fcmOutcome } from './fcm';
import { lapses } from './link';
import { type Alert, NOTIFICATIONS, type Transport } from './service';

const account = {
  type: 'service_account',
  project_id: 'zolvery-test',
  private_key_id: 'abc123',
  client_email: 'push@zolvery-test.iam.gserviceaccount.com',
  private_key: generateKeyPairSync('rsa', { modulusLength: 2048 })
    .privateKey.export({ format: 'pem', type: 'pkcs8' })
    .toString(),
};
const json = JSON.stringify(account);
const env = {
  FCM_SERVICE_ACCOUNT: Buffer.from(json).toString('base64'),
  FCM_ANDROID_APP_ID: '1:1234567890:android:0123456789abcdef',
  FCM_ANDROID_API_KEY: `AIza${'x'.repeat(35)}`,
};
const keys = fcmKeys(env)!;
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

const b64 = (b: Uint8Array) => Buffer.from(b).toString('base64url');
const hkdf = (k: Buffer, salt: Buffer, info: Buffer | string, n: number) =>
  Buffer.from(hkdfSync('sha256', k, salt, info, n));

/** A phone with keys of its own. */
function phone(endpoint = 'c'.repeat(22)) {
  const ecdh = createECDH('prime256v1');
  const mine = ecdh.generateKeys();
  const auth = randomBytes(16);
  const verifier = b64(randomBytes(32));
  return {
    verifier,
    challenge: b64(createHash('sha256').update(verifier).digest()),
    device: { endpoint, keys: { p256dh: b64(mine), auth: b64(auth) } },
    open(sealed: string) {
      const raw = Buffer.from(sealed, 'base64url');
      const salt = raw.subarray(0, 16);
      const theirs = raw.subarray(21, 21 + raw[20]);
      const info = Buffer.concat([Buffer.from('WebPush: info\0'), mine, theirs]);
      const secret = hkdf(ecdh.computeSecret(theirs), auth, info, 32);
      const d = createDecipheriv(
        'aes-128-gcm',
        hkdf(secret, salt, 'Content-Encoding: aes128gcm\0', 16),
        hkdf(secret, salt, 'Content-Encoding: nonce\0', 12),
      );
      d.setAuthTag(raw.subarray(-16));
      const text = Buffer.concat([d.update(raw.subarray(86, -16)), d.final()]);
      return JSON.parse(text.subarray(0, -1).toString());
    },
  };
}

let sent: any[];
let tokens: URLSearchParams[];
let reply: () => Response;
let grant: () => Response;
const refusal = (status: number, errorCode: string) =>
  Response.json({ error: { status: 'NOT_FOUND', details: [{ errorCode }] } }, { status });
const google = (async (url: string, init: RequestInit) => {
  if (url === 'https://oauth2.googleapis.com/token') {
    tokens.push(new URLSearchParams(String(init.body)));
    return grant();
  }
  expect(url).toBe('https://fcm.googleapis.com/v1/projects/zolvery-test/messages:send');
  sent.push({ auth: (init.headers as any).authorization, ...JSON.parse(String(init.body)) });
  return reply();
}) as typeof fetch;

beforeEach(() => {
  sent = [];
  tokens = [];
  reply = () => Response.json({ name: 'projects/zolvery-test/messages/1' });
  grant = () => Response.json({ access_token: `t${tokens.length}`, expires_in: 3600 });
});
afterEach(() => void vi.restoreAllMocks());

it('reads the settings together or not at all', () => {
  expect(fcmKeys({})).toBeNull();
  const packed = (o: object) =>
    Buffer.from(JSON.stringify({ ...account, ...o })).toString('base64');
  expect(
    fcmKeys({
      ...env,
      FCM_SERVICE_ACCOUNT: packed({ token_uri: 'https://oauth2.googleapis.com/token' }),
    })?.client,
  ).toEqual({
    project: 'zolvery-test',
    app: env.FCM_ANDROID_APP_ID,
    key: env.FCM_ANDROID_API_KEY,
  });
  expect(() => fcmKeys({ FCM_ANDROID_APP_ID: env.FCM_ANDROID_APP_ID })).toThrow(/together/);
  expect(() => fcmKeys({ ...env, FCM_ANDROID_APP_ID: 'x' })).toThrow(/FCM_ANDROID_APP_ID/);
  expect(() => fcmKeys({ ...env, FCM_ANDROID_API_KEY: 'x' })).toThrow(/FCM_ANDROID_API_KEY/);
  for (const bad of [
    'junk!',
    json,
    Buffer.from('null').toString('base64'),
    packed({ private_key: 'secret-junk' }),
    packed({ type: 'user' }),
    packed({ project_id: '../x' }),
    packed({ client_email: 'a@example.com' }),
    packed({ token_uri: 'https://example.com/token' }),
  ])
    expect(() => fcmKeys({ ...env, FCM_SERVICE_ACCOUNT: bad })).toThrow(
      /^FCM_SERVICE_ACCOUNT is not a Google service account JSON key in base64$/,
    );
});

it('sends alerts only their device can read', async () => {
  let clock = Date.UTC(2027, 0, 1);
  const via = fcm({ keys, post: google, now: () => clock });
  const p = phone();
  const d = via.accept(p.device);
  expect(await Promise.all([via.send(d, alert), via.send(d, alert)])).toEqual(['sent', 'sent']);
  expect(tokens).toHaveLength(1);
  const [h, c, s] = tokens[0].get('assertion')!.split('.');
  const read = (x: string) => JSON.parse(Buffer.from(x, 'base64url').toString());
  expect(read(h)).toEqual({ alg: 'RS256', typ: 'JWT', kid: 'abc123' });
  expect(read(c)).toEqual({
    iss: account.client_email,
    scope: 'https://www.googleapis.com/auth/firebase.messaging',
    aud: 'https://oauth2.googleapis.com/token',
    iat: clock / 1000,
    exp: clock / 1000 + 3600,
  });
  expect(
    verify(
      'sha256',
      Buffer.from(`${h}.${c}`),
      createPublicKey(keys.key),
      Buffer.from(s, 'base64url'),
    ),
  ).toBe(true);

  const { message } = sent[0];
  expect(message.fid).toBe(p.device.endpoint);
  expect(message.android).toEqual({ priority: 'high', ttl: '600s' });
  expect(Object.keys(message).sort()).toEqual(['android', 'data', 'fid']);
  expect(JSON.stringify(message)).not.toContain('Chess');
  expect(p.open(message.data.sealed)).toEqual({
    kind: 'turn',
    title: alert.title,
    body: alert.body,
    path: '/table/t1?turn=abcd1234.7',
    tag: 'table-t1',
    badge: 2,
  });

  clock += 56 * 60_000;
  expect(await via.wake!(via.accept({ endpoint: p.device.endpoint }), 1800)).toBe('sent');
  const old = `${'c'.repeat(22)}:${'A'.repeat(140)}`;
  expect(await via.wake!(via.accept({ endpoint: old }), 60)).toBe('sent');
  expect(sent.pop().message.token).toBe(old);
  expect(sent[2]).toEqual({
    auth: 'Bearer t2',
    message: {
      fid: p.device.endpoint,
      data: { wake: '1' },
      android: { priority: 'normal', collapse_key: 'widgets', ttl: '1800s' },
    },
  });
});

it('reads what Google answers', async () => {
  const logged = vi.spyOn(console, 'error').mockImplementation(() => {});
  const via = fcm({ keys, post: google });
  const p = phone();
  const d = via.accept(p.device);
  expect(() => via.accept({ endpoint: '../x' })).toThrow(/id/);
  expect(() => via.accept({ ...p.device, keys: { p256dh: 'a', auth: 'b' } })).toThrow(/keys/);

  reply = () => refusal(404, 'UNREGISTERED');
  expect(await via.send(d, alert)).toBe('gone');
  reply = () => new Response('', { status: 401 });
  expect(await via.send(d, alert)).toBe('retry');
  reply = () => refusal(403, 'SENDER_ID_MISMATCH');
  expect(await via.send(d, alert)).toBe('failed');
  expect(sent.at(-1).auth).toBe('Bearer t2');
  expect(logged).toHaveBeenCalledWith('FCM answered 403 SENDER_ID_MISMATCH');
  expect(fcmOutcome(404, 'NOT_FOUND')).toBe('failed');
  expect(fcmOutcome(400, 'INVALID_ARGUMENT')).toBe('failed');
  expect(fcmOutcome(429, 'QUOTA_EXCEEDED')).toBe('retry');
  expect(fcmOutcome(503, 'UNAVAILABLE')).toBe('retry');

  grant = () => new Response('', { status: 400 });
  expect(await fcm({ keys, post: google }).send(d, alert)).toBe('failed');
  expect(logged).toHaveBeenCalledWith('FCM credential refused with 400');
  grant = () => {
    throw new Error('offline');
  };
  expect(await fcm({ keys, post: google }).send(d, alert)).toBe('retry');
});

describe('linking an app', () => {
  let a: Awaited<ReturnType<typeof arena>>;
  const web: Transport = {
    accept: (o) => ({ endpoint: String(o.endpoint), keys: '' }),
    send: async () => 'sent',
  };
  const wait = BUDGET.notifications.waitMs;
  let probe: ReturnType<typeof probed>;
  const start = (e?: NodeJS.ProcessEnv, store?: Store) => {
    probe = probed(notificationsFeature(web, google));
    return arena(
      { rally },
      ['ann', 'bob'],
      [tables, moderation, privacy, probe.feature],
      e,
      false,
      undefined,
      store,
    );
  };
  const link = async (who: string, o: object) => (await a.as(who)('/notifications/link', o)).body;
  const claim = (o: object) => a.as(null)('/notifications/claim', o);
  const state = async (who: string) => (await a.as(who)('/notifications')).body;
  const rows = () =>
    a.app.store.all<{ player: string; transport: string; endpoint: string }>(
      'SELECT player, transport, endpoint FROM push_devices ORDER BY id',
    );
  async function linked(who: string, p: ReturnType<typeof phone>) {
    const { code } = await link(who, { challenge: p.challenge });
    return (await claim({ verifier: p.verifier, code, ...p.device })).body;
  }

  beforeEach(async () => {
    BUDGET.notifications.waitMs = 10;
    a = await start(env);
  });
  afterEach(async () => {
    vi.useRealTimers();
    BUDGET.notifications.waitMs = wait;
    await a.close();
  });

  it('is disclosed on the privacy page', async () => {
    expect((await a.as(null)('/privacy')).body.firebase).toBe(true);
  });

  it('stays away until configured', async () => {
    await a.close();
    a = await start();
    const p = phone();
    expect((await state('ann')).transports).toEqual(['web']);
    expect((await a.as(null)('/privacy')).body.firebase).toBeUndefined();
    expect((await a.as('ann')('/notifications/link', { challenge: p.challenge })).status).toBe(404);
    expect((await claim({ verifier: p.verifier })).status).toBe(404);
  });

  it('links once, in place of web push, and delivers', async () => {
    const p = phone();
    await a.as('ann')('/notifications', { endpoint: 'browser' });
    expect((await a.as('ann')('/notifications', { transport: 'fcm', ...p.device })).status).toBe(
      400,
    );
    const { code, outcome } = await link('ann', { challenge: p.challenge });
    expect(outcome).toBe('waiting');
    expect((await claim({ verifier: p.verifier, code })).body).toEqual({
      client: keys.client,
      on: false,
      wanted: true,
    });
    expect((await state('ann')).transport).toBe('web');
    expect(await link('ann', { code })).toEqual({ outcome: 'waiting', taken: true });
    const got = await claim({ verifier: p.verifier, code, ...p.device });
    expect(got.body).toMatchObject({ on: true, owner: expect.any(String) });
    expect(await link('ann', { code })).toEqual({ outcome: 'on' });
    expect(await link('bob', { code })).toEqual({ outcome: 'failed' });
    expect((await claim({ verifier: p.verifier, code, ...p.device })).status).toBe(403);
    expect(await rows()).toEqual([
      { player: a.ids.ann, transport: 'fcm', endpoint: p.device.endpoint },
    ]);
    expect((await state('ann')).transport).toBe('fcm');

    await atTable(a).started();
    await new Promise((r) => setTimeout(r, 30));
    await a.app.services.get(NOTIFICATIONS).idle();
    expect(p.open(sent[0].message.data.sealed).kind).toBe('started');
  });

  it('keeps the build channel of the app that claims', async () => {
    const p = phone();
    const inside = (o: object) =>
      a.call('/api/notifications/claim', o, { 'x-zolvery-client': 'android-internal' });
    const held = async () =>
      (await a.app.store.get<{ client: string }>('SELECT client FROM push_devices'))?.client;
    const { code } = await link('ann', { challenge: p.challenge });
    expect((await inside({ verifier: p.verifier, code, ...p.device })).body.on).toBe(true);
    expect(await held()).toBe('android-internal');
    await claim({ verifier: p.verifier, ...p.device });
    expect(await held()).toBe('android');
    await inside({ verifier: p.verifier, ...p.device });
    expect(await held()).toBe('android-internal');
  });

  it('refuses other devices, refusals, and ended sessions', async () => {
    const p = phone();
    const q = phone('d'.repeat(22));
    expect((await a.as(null)('/notifications/link', { challenge: p.challenge })).status).toBe(401);
    expect((await a.as('ann')('/notifications/link', { challenge: 'x' })).status).toBe(400);
    let { code } = await link('ann', { challenge: p.challenge });
    expect((await claim({ verifier: q.verifier, code, ...q.device })).status).toBe(403);
    expect((await claim({ verifier: p.verifier, code, endpoint: p.device.endpoint })).status).toBe(
      400,
    );
    await claim({ verifier: p.verifier, code, refused: 'blocked' });
    expect(await link('ann', { code })).toEqual({ outcome: 'blocked' });
    expect((await claim({ verifier: p.verifier, code, ...p.device })).status).toBe(403);

    ({ code } = await link('ann', { challenge: p.challenge }));
    await a.as('ann')('/auth/signout', {});
    expect((await claim({ verifier: p.verifier, code, ...p.device })).status).toBe(401);
    expect(await rows()).toEqual([]);
  });

  it('moves over from web push without asking', async () => {
    const p = phone();
    expect(await link('bob', { challenge: p.challenge, again: true })).toEqual({
      outcome: 'failed',
    });
    expect((await claim({ verifier: p.verifier })).body.wanted).toBeUndefined();
    await a.as('ann')('/notifications', { endpoint: 'browser' });
    expect(await link('ann', { challenge: p.challenge, again: true })).toEqual({
      outcome: 'waiting',
    });
    expect((await claim({ verifier: p.verifier })).body).toMatchObject({ wanted: true });
    expect((await claim({ verifier: p.verifier, ...p.device })).body.on).toBe(true);
    expect((await rows()).map((r) => r.transport)).toEqual(['fcm']);
    expect(await link('ann', { challenge: p.challenge, again: true })).toEqual({ outcome: 'on' });
  });

  it('comes back for the same player only, and ends when turned off', async () => {
    const p = phone();
    const { owner } = await linked('ann', p);
    const again = { verifier: p.verifier, owner, ...p.device };
    await a.as('ann')('/auth/signout', {});
    expect((await claim(again)).body).toEqual({ client: keys.client, on: false });
    expect((await link('bob', { challenge: p.challenge, again: true })).outcome).toBe('failed');
    a.cookies.ann = (await signIn(a, 'ann')).cookie;
    expect((await link('ann', { challenge: p.challenge, again: true })).outcome).toBe('on');

    // The approval may also come first.
    await a.as('ann')('/auth/signout', {});
    a.cookies.ann = (await signIn(a, 'ann')).cookie;
    expect((await link('ann', { challenge: p.challenge, again: true })).outcome).toBe('failed');
    expect((await claim(again)).body.on).toBe(true);

    const moved = { ...again, endpoint: 'e'.repeat(22), was: p.device.endpoint };
    expect((await claim(moved)).body.on).toBe(true);
    expect((await rows()).map((r) => r.endpoint)).toEqual([moved.endpoint]);
    // Knowing the endpoint alone changes nothing.
    await claim({ verifier: phone().verifier, ...p.device, endpoint: moved.endpoint, off: true });
    expect(await rows()).toHaveLength(1);

    await a.as('ann')('/notifications/off', {});
    expect((await claim({ ...moved, was: undefined })).body).toMatchObject({
      on: false,
      ended: true,
    });
    expect((await link('ann', { challenge: p.challenge, again: true })).outcome).toBe('failed');
    expect((await linked('ann', p)).on).toBe(true);
    expect((await claim({ ...again, off: true })).body.on).toBe(false);
    expect(await rows()).toEqual([]);
  });

  const lapsed = () =>
    a.app.store.all<{ challenge: string; player: string }>(
      'SELECT challenge, player FROM push_lapsed ORDER BY at, challenge',
    );
  const away = { client: keys.client, on: false };
  const over = { ...away, ended: true };
  const holding = async (who: string, p: ReturnType<typeof phone>) => ({
    verifier: p.verifier,
    owner: (await linked(who, p)).owner,
    ...p.device,
  });

  it('tells turning off from signing out across a restart', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'push-'));
    const boot = async () => {
      const cookies = { ...a.cookies };
      await a.close();
      a = await start(env, await testStore(join(dir, 'db')));
      return cookies;
    };
    try {
      await boot();
      const off = await holding('ann', phone());
      const out = await holding('bob', phone('d'.repeat(22)));
      await a.as('ann')('/notifications/off', {});
      await a.as('bob')('/auth/signout', {});
      Object.assign(a.cookies, await boot());
      expect((await claim(off)).body).toEqual(over);
      expect((await claim(out)).body).toEqual(away);
      // An answer that was lost is given again.
      expect((await claim(off)).body).toEqual(over);
    } finally {
      await a.close();
      await rm(dir, { recursive: true, force: true });
      a = await start(env);
    }
  });

  it('lets an app come back for 30 days after its link lapsed', async () => {
    const p = phone();
    const held = await holding('ann', p);
    await a.as('ann')('/auth/signout', {});
    expect(await lapsed()).toEqual([{ challenge: p.challenge, player: a.ids.ann }]);
    expect((await claim(held)).body).toEqual(away);

    vi.useFakeTimers({ toFake: ['Date'], now: Date.now() + BUDGET.notifications.lapsedMs + 1 });
    a.cookies.ann = (await signIn(a, 'ann', { terms: false })).cookie;
    expect((await link('ann', { challenge: p.challenge, again: true })).outcome).toBe('failed');
    expect((await claim(held)).body).toEqual(over);
    expect(await rows()).toEqual([]);
    await probe.sweep();
    expect(await lapsed()).toEqual([]);
  });

  it('remembers links that lapsed in other ways', async () => {
    const p = phone();
    let held = await holding('ann', p);
    const kept = [{ challenge: p.challenge, player: a.ids.ann }];

    // The answer to a move was lost.
    const moved = { ...held, endpoint: 'e'.repeat(22), was: p.device.endpoint };
    expect((await claim(moved)).body.on).toBe(true);
    expect((await claim(moved)).body.on).toBe(true);
    expect(await lapsed()).toEqual([]);
    held = { ...held, endpoint: moved.endpoint };

    // Another device took its place in the session.
    await a.as('ann')('/notifications', { endpoint: 'browser' });
    expect(await lapsed()).toEqual(kept);
    expect((await claim(held)).body).toEqual(away);
    expect((await link('ann', { challenge: p.challenge, again: true })).outcome).toBe('on');
    expect(await lapsed()).toEqual([]);

    const players = a.app.services.get(PLAYERS);
    await players.setHidden(a.ids.ann, true);
    expect(await lapsed()).toEqual(kept);
    await players.setHidden(a.ids.ann, false);

    // The app gave up by itself.
    await claim({ verifier: p.verifier, was: held.endpoint, off: true });
    expect(await lapsed()).toEqual([]);

    held = await holding('ann', p);
    reply = () => refusal(404, 'UNREGISTERED');
    await atTable(a).started();
    await new Promise((r) => setTimeout(r, 30));
    await a.app.services.get(NOTIFICATIONS).idle();
    expect(await rows()).toEqual([]);
    expect(await lapsed()).toEqual(kept);

    // The session expired.
    held = await holding('ann', p);
    await a.app.store.run("UPDATE push_devices SET session = 'expired'");
    await probe.sweep();
    expect(await rows()).toEqual([]);
    expect((await claim(held)).body).toEqual(away);

    await a.remove('ann');
    expect(await lapsed()).toEqual([]);
    expect((await claim(held)).body).toEqual(over);
  });

  it('moves over from web push after turning off', async () => {
    const p = phone();
    const held = await holding('ann', p);
    await a.as('ann')('/notifications/off', {});
    await a.as('ann')('/notifications', { endpoint: 'browser' });
    expect((await link('ann', { challenge: p.challenge, again: true })).outcome).toBe('waiting');
    expect((await claim({ verifier: p.verifier })).body).toMatchObject({ wanted: true });
    expect((await claim(held)).body.on).toBe(true);
  });

  it('remembers only so many lapsed links', async () => {
    const { store } = a.app;
    const l = lapses(store);
    const L = BUDGET.notifications;
    const { total, perPlayer } = L;
    try {
      Object.assign(L, { total: 3, perPlayer: 2 });
      for (const [i, player] of ['x', 'x', 'x', 'y', 'y'].entries()) {
        vi.useFakeTimers({ toFake: ['Date'], now: Date.now() + 1000 });
        await store.tx(() => l.keep([{ player, keys: `k.a.c${i}` }]));
      }
      expect((await lapsed()).map((r) => r.challenge)).toEqual(['c1', 'c2', 'c3', 'c4']);
      await l.sweep();
      expect((await lapsed()).map((r) => r.challenge)).toEqual(['c2', 'c3', 'c4']);
    } finally {
      Object.assign(L, { total, perPlayer });
    }
  });
});
