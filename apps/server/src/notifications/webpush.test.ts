import { createECDH, createPublicKey, verify } from 'node:crypto';
import { expect, it } from 'vitest';
import { APP_ICONS } from 'zolvery/platform';
import type { Alert } from './service';
import { encrypt, message, newSigner, outcome, pushService, signer, webPush } from './webpush';

const b = (s: string) => Buffer.from(s, 'base64url');

// The example in section 5 of RFC 8291.
const RFC = {
  auth: 'BTBZMqHH6r4Tts7J_aSIgg',
  to: 'BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4',
  from: 'yfWPiYE-n46HLnH0KqZOF1fJJU3MYrct3AELtAQ-oRw',
  salt: 'DGv6ra1nlYgDCS1FRnbzlw',
};
const EXPECTED =
  'DGv6ra1nlYgDCS1FRnbzlwAAEABBBP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27ml' +
  'mlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A_yl95bQpu6cVPT' +
  'pK4Mqgkf1CXztLVBSt2Ks3oZwbuwXPXLWyouBWLVWGNWQexSgSxsj_Qulcy4a-fN';

const alert: Alert = {
  kind: 'turn',
  table: 't1',
  title: 'Your turn in Rally',
  body: 'Ann moved',
  url: 'https://z.test/table/t1',
  tag: 'table-t1',
  badge: 2,
  ttl: 60,
};

it('encrypts as RFC 8291 does', () => {
  const from = createECDH('prime256v1');
  from.setPrivateKey(b(RFC.from));
  const out = encrypt(
    Buffer.from('When I grow up, I want to be a watermelon'),
    { p256dh: b(RFC.to), auth: b(RFC.auth) },
    from,
    b(RFC.salt),
  );
  expect(out.toString('base64url')).toBe(EXPECTED);
});

it('signs and reuses tokens for each push service', () => {
  let now = 1_000_000_000_000;
  const s = signer(newSigner(), 'https://z.test', () => now);
  const h = s.header('https://fcm.googleapis.com');
  const [, jwt, k] = /^vapid t=([^,]+), k=(.+)$/.exec(h)!;
  expect(k).toBe(s.publicKey);
  const [head, claims, sig] = jwt.split('.');
  expect(JSON.parse(b(claims).toString())).toEqual({
    aud: 'https://fcm.googleapis.com',
    exp: now / 1000 + 12 * 3600,
    sub: 'https://z.test',
  });
  const raw = b(k);
  const pub = createPublicKey({
    format: 'jwk',
    key: {
      kty: 'EC',
      crv: 'P-256',
      x: raw.subarray(1, 33).toString('base64url'),
      y: raw.subarray(33).toString('base64url'),
    },
  });
  expect(
    verify(
      'sha256',
      Buffer.from(`${head}.${claims}`),
      { key: pub, dsaEncoding: 'ieee-p1363' },
      b(sig),
    ),
  ).toBe(true);
  now += 3600_000;
  expect(s.header('https://fcm.googleapis.com')).toBe(h);
  now += 12 * 3600_000;
  expect(s.header('https://fcm.googleapis.com')).not.toBe(h);
});

it('posts only to known push services', () => {
  for (const ok of [
    'https://fcm.googleapis.com/fcm/send/abc',
    'https://updates.push.services.mozilla.com/wpush/v2/abc',
    'https://web.push.apple.com/abc',
    'https://wns2-par02p.notify.windows.com/w/?token=abc',
  ])
    expect(pushService(ok), ok).not.toBeNull();
  for (const no of [
    'http://fcm.googleapis.com/x',
    'https://fcm.googleapis.com:8443/x',
    'https://u@fcm.googleapis.com/x',
    'https://127.0.0.1/x',
    'https://169.254.169.254/latest',
    'https://evilpush.apple.com/x',
    'https://fcm.googleapis.com.evil.test/x',
    `https://fcm.googleapis.com/${'a'.repeat(2000)}`,
    42,
  ])
    expect(pushService(no), String(no)).toBeNull();
});

it('writes declarative messages', () => {
  expect(message({ ...alert, image: 'https://z.test/i.png' }, 'https://z.test')).toEqual({
    web_push: 8030,
    app_badge: 2,
    notification: {
      title: alert.title,
      body: alert.body,
      lang: 'en',
      navigate: `${alert.url}?shell=alert`,
      tag: 'table-t1',
      renotify: true,
      icon: `https://z.test${APP_ICONS.small}`,
      badge: `https://z.test${APP_ICONS.badge}`,
      image: 'https://z.test/i.png',
      app_badge: 2,
    },
  });
});

it('leaves the mark apps claim off pages only the website offers', () => {
  const m = message({ ...alert, webOnly: true }, 'https://z.test');
  expect(m.web_only).toBe(true);
  expect(m.notification.navigate).toBe(alert.url);
});

it('checks keys and reads answers', async () => {
  const s = signer(newSigner(), 'https://z.test');
  const calls: RequestInit[] = [];
  let status = 201;
  const web = webPush({
    signer: async () => s,
    origin: 'https://z.test',
    post: (async (_: URL, init: RequestInit) => {
      calls.push(init);
      if (!status) throw new Error('offline');
      return new Response(null, { status });
    }) as typeof fetch,
  });
  const endpoint = 'https://fcm.googleapis.com/fcm/send/abc';
  const keys = { p256dh: RFC.to, auth: RFC.auth };
  expect(() => web.accept({ endpoint: 'https://evil.test', keys })).toThrow();
  expect(() => web.accept({ endpoint })).toThrow();
  const off = Buffer.concat([Buffer.from([4]), Buffer.alloc(64, 1)]).toString('base64url');
  expect(() => web.accept({ endpoint, keys: { ...keys, p256dh: off } })).toThrow();

  const d = web.accept({ endpoint, keys });
  expect(await web.send(d, alert)).toBe('sent');
  const h = calls[0].headers as Record<string, string>;
  expect(h).toMatchObject({ 'content-encoding': 'aes128gcm', ttl: '60' });
  expect(h.topic).toMatch(/^[\w-]{32}$/);
  expect(calls[0].redirect).toBe('manual');
  status = 0;
  expect(await web.send(d, alert)).toBe('retry');
  expect([201, 404, 410, 429, 503, 400, 302].map(outcome)).toEqual([
    'sent',
    'gone',
    'gone',
    'retry',
    'retry',
    'failed',
    'failed',
  ]);
});
