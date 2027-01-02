import { createHmac } from 'node:crypto';
import {
  createServer,
  type IncomingHttpHeaders,
  type IncomingMessage,
  type ServerResponse,
} from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { defineGame } from 'zolvery/guest';
import { CLIENT_HEADER, type FeedbackList, INTERNAL_AGENT, IOS_AGENT } from 'zolvery/platform';
import type { Feature } from '../core/app';
import { BUDGET } from '../core/config';
import { fakeS3 } from '../core/storage/testing';
import { arena } from '../matches/testing';
import privacy from '../privacy';
import feedback from '.';
import {
  type FeedbackEvent,
  feedbackWebhook,
  forwardable,
  shotLinks,
  signature,
  webhookConfig,
} from './webhook';

// Made-up values for tests only.
const SECRET = 'test-webhook-secret';
const L = BUDGET.feedbackWebhook;
const limits = { ...L };
const game = defineGame({ name: 'Quick', setup: () => ({}), moves: { go() {} } });
const jpeg = Buffer.from([
  0xff, 0xd8, 0xff, 0xe0, 0, 4, 0, 0, 0xff, 0xc0, 0, 11, 8, 0, 30, 0, 40, 1, 1, 0x11, 0, 0xff, 0xd9,
]);
const shot = jpeg.toString('base64');

let logged: string[];
let closers: (() => unknown)[];
beforeEach(() => {
  logged = [];
  closers = [];
  for (const level of ['warn', 'error'] as const)
    vi.spyOn(console, level).mockImplementation((...a) => void logged.push(a.join(' ')));
});
afterEach(async () => {
  for (const close of closers.reverse()) await close();
  vi.useRealTimers();
  vi.restoreAllMocks();
  Object.assign(L, limits);
});

it('reads its settings and stays off without both', () => {
  const read = (env: NodeJS.ProcessEnv, dev = false) => webhookConfig({ env, dev });
  const url = 'https://receiver.example/private-path';
  const both = { FEEDBACK_WEBHOOK_URL: url, FEEDBACK_WEBHOOK_SECRET: SECRET };
  expect(read({})).toBeNull();
  expect(read({ FEEDBACK_WEBHOOK_URL: ' ' })).toBeNull();
  expect(logged).toEqual([]);
  expect(read(both)).toEqual({ url, secret: SECRET });

  const at = (u: string) => ({ ...both, FEEDBACK_WEBHOOK_URL: u });
  expect(read({ FEEDBACK_WEBHOOK_URL: url })).toBeNull();
  expect(read({ FEEDBACK_WEBHOOK_SECRET: SECRET })).toBeNull();
  for (const bad of [
    'http://receiver.example/private-path',
    'http://127.0.0.1/private-path',
    'private-path',
    'https://me:pw@receiver.example/private-path',
  ])
    expect(read(at(bad))).toBeNull();
  expect(read(at('http://receiver.example/private-path'), true)).toBeNull();
  expect(read(at('http://127.0.0.1:9/'), true)?.url).toBe('http://127.0.0.1:9/');
  expect(logged).toHaveLength(7);
  expect(logged.join()).not.toMatch(/private-path|test-webhook-secret/);
});

const SAFARI =
  'Mozilla/5.0 (iPhone; CPU iPhone OS 18_6 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.0 Mobile/15E148 Safari/604.1';
const IOS_APP = `Mozilla/5.0 (iPhone; CPU iPhone OS 18_6 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 ${IOS_AGENT}2`;
const CHROME =
  'Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Mobile Safari/537.36';

it('forwards only what surely came from the website or the Android app', () => {
  const of = (client: string | undefined, agent?: string) =>
    forwardable({
      headers: { [CLIENT_HEADER]: client, 'user-agent': agent },
    } as unknown as IncomingMessage);
  expect(of('web', SAFARI)).toBe(true);
  expect(of('android', CHROME)).toBe(true);
  expect(of('android-internal', CHROME)).toBe(true);

  for (const [client, agent] of [
    ['ios/1.0', IOS_APP],
    ['ios-internal/1.1', `${IOS_APP} ${INTERNAL_AGENT}`],
    // iMessage, and any other surface the page can't place.
    ['other', IOS_APP],
    [undefined, IOS_APP],
    [undefined, `Mobile/15E148 ${IOS_AGENT}1`],
    [undefined, `Zolvery/1.0 ${IOS_AGENT}2`],
    ['web', IOS_APP],
    ['android', IOS_APP],
    ['ios/1.0', SAFARI],
    ['other', SAFARI],
    ['tv', SAFARI],
    [undefined, SAFARI],
    [undefined, undefined],
    ['web', 'Zolvery/0.1'],
    ['android', 'Zolvery/0.1'],
    ['web', 'Widget/40 CFNetwork/3826.500.131 Darwin/24.5.0'],
  ])
    expect(of(client, agent), `${client} ${agent}`).toBe(false);
});

it('signs the exact body', () => {
  // RFC 4231, test case 2.
  expect(signature('Jefe', 'what do ya want for nothing?')).toBe(
    'sha256=5bdcc146bf60754e6a042426089575c75a003f089d2739839dec58b964ec3843',
  );
});

it('signs screenshot links for one piece and one hour', () => {
  let now = 1_800_000_000_000;
  const links = shotLinks(SECRET, 'https://zolvery.example', () => now);
  const link = new URL(links.sign(42));
  expect(link.origin + link.pathname).toBe('https://zolvery.example/api/feedback/42/shot/signed');
  const exp = 1_800_000_000 + 3600;
  const sig = link.searchParams.get('sig')!;
  expect(link.search).toMatch(new RegExp(`^\\?exp=${exp}&sig=[0-9a-f]{64}$`));
  const open = (id: string, query: string) => links.open(id, new URLSearchParams(query));
  const good = `exp=${exp}&sig=${sig}`;

  expect(open('42', good)).toBe(42);
  for (const id of ['43', '042', '42.0', 'x', '']) expect(open(id, good)).toBeNull();
  const flipped = (sig[0] === '0' ? '1' : '0') + sig.slice(1);
  for (const bad of [
    '',
    `exp=${exp}`,
    `sig=${sig}`,
    `exp=${exp + 1}&sig=${sig}`,
    `exp=${exp}e0&sig=${sig}`,
    `exp=${exp}&sig=${flipped}`,
    `exp=${exp}&sig=${sig.slice(1)}`,
    `exp=${exp}&sig=${sig}00`,
    `exp=${exp}&sig=${'é'.repeat(64)}`,
    // The delivery key itself doesn't sign links.
    `exp=${exp}&sig=${createHmac('sha256', SECRET).update(`42:${exp}`).digest('hex')}`,
  ])
    expect(open('42', bad)).toBeNull();
  const other = shotLinks('another-secret', 'https://zolvery.example', () => now);
  expect(other.open('42', link.searchParams)).toBeNull();

  now = exp * 1000 - 1;
  expect(open('42', good)).toBe(42);
  now = exp * 1000;
  expect(open('42', good)).toBeNull();
});

describe('from the server', () => {
  /** A receiver on this machine. */
  async function receiver(answer: (res: ServerResponse, n: number) => void = (r) => r.end()) {
    const got: { method?: string; headers: IncomingHttpHeaders; raw: Buffer }[] = [];
    const server = createServer(async (req, res) => {
      const parts: Buffer[] = [];
      for await (const p of req) parts.push(p);
      got.push({ method: req.method, headers: req.headers, raw: Buffer.concat(parts) });
      answer(res, got.length);
    });
    await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
    closers.push(() => {
      server.closeAllConnections();
      server.close();
    });
    return {
      got,
      events: () => got.map((g) => JSON.parse(g.raw.toString()) as FeedbackEvent),
      env: {
        FEEDBACK_WEBHOOK_URL: `http://127.0.0.1:${(server.address() as AddressInfo).port}/hook`,
        FEEDBACK_WEBHOOK_SECRET: SECRET,
      },
    };
  }

  async function start(env: NodeJS.ProcessEnv, more: Feature[] = []) {
    const s = await arena({ own: game }, ['ann'], [feedback, ...more], env);
    closers.push(() => s.close());
    const own = (await s.app.catalog.get('own'))!;
    own.ownerId = null;
    const send = async (who: string | null = 'ann', more: object = {}) =>
      (
        await s.as(who)('/games/own/feedback', {
          text: 'The board is cut off — “again”',
          version: own.version,
          viewport: { width: 390, height: 844, scale: 3 },
          ...more,
        })
      ).status;
    const stored = async () => ((await s.as('mod')('/feedback')).body as FeedbackList).items;
    return { s, own, send, stored };
  }

  it('sends nothing and tells players nothing while off', async () => {
    const { s, send } = await start({}, [privacy]);
    expect(await send('ann', { shot })).toBe(200);
    expect((await s.call('/api/privacy')).body).toEqual({ contact: null });
    const link = new URL(shotLinks(SECRET, s.url).sign(1));
    expect((await s.call(link.pathname + link.search)).status).toBe(404);
  });

  it('posts each piece signed, without its sender', async () => {
    const r = await receiver();
    const { s, own, send, stored } = await start(r.env, [privacy]);
    expect((await s.call('/api/privacy', undefined, s.headers)).body).toEqual({
      contact: null,
      feedbackSent: true,
    });
    expect(await send('ann', { text: '' })).toBe(400);
    expect(await send('ann', { shot })).toBe(200);
    await expect.poll(() => r.got.length).toBe(1);
    expect(await send(null, { text: 'Second' })).toBe(200);
    await expect.poll(() => r.got.length).toBe(2);

    const [second, first] = await stored();
    expect(r.events()).toEqual([
      {
        id: first.id,
        game: 'own',
        version: own.version,
        text: 'The board is cut off — “again”',
        viewport: { width: 390, height: 844, scale: 3 },
        createdAt: new Date(first.at).toISOString(),
        screenshotUrl: expect.stringContaining(`/api/feedback/${first.id}/shot/signed?exp=`),
      },
      expect.objectContaining({ id: second.id, text: 'Second', screenshotUrl: null }),
    ]);
    for (const g of r.got) {
      expect(g.method).toBe('POST');
      expect(g.headers['x-zolvery-signature']).toBeUndefined();
      expect(g.headers['content-type']).toBe('application/json');
      expect(g.headers['x-hub-signature-256']).toBe(
        `sha256=${createHmac('sha256', SECRET).update(g.raw).digest('hex')}`,
      );
      expect(g.raw.toString()).not.toContain(s.ids.ann);
      expect(g.raw.toString()).not.toMatch(/Ann|example\.test|127\.0\.0\.1/);
    }
  });

  it('keeps feedback from the iOS app with moderators', async () => {
    const r = await receiver();
    const { s, send, stored } = await start(r.env, [privacy]);
    const from = (client: string, agent: string) => {
      Object.assign(s.headers, { [CLIENT_HEADER]: client, 'user-agent': agent });
      return s.call('/api/privacy', undefined, s.headers).then((a) => a.body);
    };
    for (const client of ['ios/1.0', 'other']) {
      expect(await from(client, IOS_APP)).toEqual({
        contact: null,
        feedbackSent: true,
        feedbackKept: true,
      });
      expect(await send('ann', { text: client, shot })).toBe(200);
      expect(await send(null, { text: client })).toBe(200);
    }
    expect(await from('android', CHROME)).toEqual({ contact: null, feedbackSent: true });
    expect(await send('ann', { text: 'android' })).toBe(200);
    expect(await from('web', SAFARI)).toEqual({ contact: null, feedbackSent: true });
    expect(await send('ann', { text: 'web' })).toBe(200);
    await expect.poll(() => r.got.length).toBe(2);
    expect(
      r
        .events()
        .map((e) => e.text)
        .sort(),
    ).toEqual(['android', 'web']);
    expect(await stored()).toHaveLength(6);
  });

  it.each(['disk', 'S3'])('serves a screenshot kept on %s to its signed link', async (where) => {
    let storage: NodeJS.ProcessEnv = {};
    if (where === 'S3') {
      const s3 = await fakeS3();
      closers.push(() => s3.close());
      storage = s3.env;
    }
    const r = await receiver();
    const { s, send } = await start({ ...storage, ...r.env, ORIGIN: 'http://localhost:4999' });
    const other = Buffer.from(jpeg);
    other[7] = 1;
    expect(await send('ann', { shot })).toBe(200);
    await expect.poll(() => r.got.length).toBe(1);
    expect(await send('ann', { shot: other.toString('base64') })).toBe(200);
    await expect.poll(() => r.got.length).toBe(2);
    expect(await send()).toBe(200);
    await expect.poll(() => r.got.length).toBe(3);

    const [one, two, three] = r.events();
    expect(three.screenshotUrl).toBeNull();
    const link = new URL(one.screenshotUrl!);
    expect(link.origin).toBe('http://localhost:4999');
    expect(link.pathname).toBe(`/api/feedback/${one.id}/shot/signed`);
    const left = Number(link.searchParams.get('exp')) - Date.now() / 1000;
    expect(left).toBeGreaterThan(3590);
    expect(left).toBeLessThanOrEqual(3600);

    const get = (u: URL | string) => {
      const { pathname, search } = new URL(u, s.url);
      return fetch(s.url + pathname + search);
    };
    const res = await get(link);
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toBe('image/jpeg');
    expect(res.headers.get('cache-control')).toBe('private, no-store');
    expect(Buffer.from(await res.arrayBuffer())).toEqual(jpeg);
    expect(Buffer.from(await (await get(two.screenshotUrl!)).arrayBuffer())).toEqual(other);

    const links = (ago = 0) => shotLinks(SECRET, s.url, () => Date.now() - ago);
    for (const bad of [
      link.pathname,
      `${link.pathname}?exp=${link.searchParams.get('exp')}&sig=${'0'.repeat(64)}`,
      `/api/feedback/${two.id}/shot/signed${link.search}`,
      links(3600_000).sign(one.id),
    ])
      expect((await get(bad)).status).toBe(403);
    expect((await get(links().sign(three.id))).status).toBe(404);

    // The signature opens nothing on the moderators' route.
    expect((await get(`/api/feedback/${one.id}/shot${link.search}`)).status).toBe(401);
    expect((await s.as('ann')(`/feedback/${one.id}/shot${link.search}`)).status).toBe(403);
    const mod = await fetch(`${s.url}/api/feedback/${one.id}/shot`, {
      headers: { cookie: s.cookies.mod },
    });
    expect(mod.status).toBe(200);

    expect((await s.as('mod')(`/feedback/${one.id}/delete`, {})).status).toBe(200);
    expect((await get(link)).status).toBe(404);
  });

  it('tries again and never fails or delays a submission', async () => {
    Object.assign(L, { retryMs: 5, attempts: 3 });
    const r = await receiver((res, n) => {
      if (n <= 3) res.writeHead(503).end();
      // Later calls hang.
    });
    const { send, stored } = await start(r.env);
    expect(await send()).toBe(200);
    await expect.poll(() => logged.join()).toContain('Gave up');
    expect(r.got).toHaveLength(3);
    expect(await send()).toBe(200);
    await expect.poll(() => r.got.length).toBe(4);
    expect(await send()).toBe(200);
    expect(await stored()).toHaveLength(3);
  });
});

describe('delivery', () => {
  const event = (id: number): FeedbackEvent => ({
    id,
    game: 'own',
    version: 'v',
    text: 'x',
    viewport: { width: 1, height: 1, scale: 1 },
    createdAt: new Date(0).toISOString(),
    screenshotUrl: null,
  });
  const to = { url: 'https://receiver.example/private-path', secret: SECRET };

  /** Answers each call with the next status, then with the last. 0 fails to connect. */
  function hook(...statuses: number[]) {
    const sent: number[] = [];
    const fetcher = (async (_: string, init: RequestInit) => {
      expect(init.redirect).toBe('manual');
      sent.push(JSON.parse(String(init.body)).id);
      const status = statuses.length > 1 ? statuses.shift()! : statuses[0];
      if (!status) throw new TypeError(`fetch failed for ${to.url}`);
      return new Response(null, { status });
    }) as typeof fetch;
    const h = feedbackWebhook(to, async (id) => event(id), fetcher);
    closers.push(h.close);
    return { sent, ...h };
  }
  const pass = (ms: number) => vi.advanceTimersByTimeAsync(ms);

  it('waits twice as long after each failure, then gives up', async () => {
    vi.useFakeTimers();
    const h = hook(500, 0, 429, 503);
    h.send(1);
    await pass(0);
    expect(h.sent).toHaveLength(1);
    for (let n = 1; n < L.attempts; n++) {
      await pass(L.retryMs * 2 ** (n - 1) - 1);
      expect(h.sent).toHaveLength(n);
      await pass(1);
      expect(h.sent).toHaveLength(n + 1);
    }
    await pass(3600_000);
    expect(h.sent).toHaveLength(L.attempts);
    expect(logged.at(-1)).toBe('Feedback webhook answered 503. Gave up on feedback 1.');
    expect(logged.join()).not.toContain('private-path');
  });

  it('stops trying once delivered or refused', async () => {
    vi.useFakeTimers();
    for (const [statuses, calls] of [
      [[502, 204], 2],
      [[302], 1],
      [[401], 1],
    ] as const) {
      const h = hook(...statuses);
      h.send(1);
      await pass(3600_000);
      expect(h.sent).toHaveLength(calls);
    }
  });

  it('reads feedback again before each attempt and drops what is gone', async () => {
    vi.useFakeTimers();
    const load = vi
      .fn<(id: number) => Promise<FeedbackEvent | null>>()
      .mockRejectedValueOnce(new Error('busy'))
      .mockResolvedValueOnce(event(1))
      .mockResolvedValue(null);
    const fetcher = vi.fn(async () => new Response(null, { status: 500 }));
    const h = feedbackWebhook(to, load, fetcher as unknown as typeof fetch);
    h.send(1);
    await pass(3600_000);
    expect(load).toHaveBeenCalledTimes(3);
    expect(fetcher).toHaveBeenCalledTimes(1);
    await h.close();
  });

  it('gives a slow receiver only so long', async () => {
    Object.assign(L, { callMs: 20, retryMs: 1, attempts: 2 });
    let calls = 0;
    const h = feedbackWebhook(to, async (id) => event(id), ((_: string, init: RequestInit) => {
      calls++;
      return new Promise((_, no) => init.signal!.addEventListener('abort', () => no(new Error())));
    }) as typeof fetch);
    h.send(1);
    await expect
      .poll(() => logged.at(-1))
      .toBe('Feedback webhook timed out. Gave up on feedback 1.');
    expect(calls).toBe(2);
    await h.close();
  });

  it('bounds what waits and stops when closed', async () => {
    vi.useFakeTimers();
    Object.assign(L, { inFlight: 1, waiting: 2 });
    const h = hook(500);
    for (const id of [1, 2, 3, 4]) h.send(id);
    expect(logged).toEqual(['Feedback webhook has too much waiting. Skipped feedback 4.']);
    await pass(0);
    expect(h.sent).toEqual([1, 2, 3]);
    await h.close();
    expect(vi.getTimerCount()).toBe(0);
    h.send(5);
    await pass(3600_000);
    expect(h.sent).toHaveLength(3);
  });
});
