import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { defineGame } from 'zolvery/guest';
import type { FeedbackList, TriageEvent, TriagePage } from 'zolvery/platform';
import { platformDay } from 'zolvery/runtime';
import type { Feature } from '../core/app';
import { BUDGET } from '../core/config';
import feedback from '../feedback';
import { arena } from '../matches/testing';
import moderation from '../moderation';
import privacy from '../privacy';
import triage, { triageFeature } from '.';
import { triageConfig } from './config';

// Made-up values for tests only.
const TOKEN = 'test-read-token-'.padEnd(40, 'x');
const KEY = 'test-sender-key';
const HOOK = 'https://receiver.example/hooks/secret-path';
const API = { ZOLVERY_FEEDBACK_TOKEN: TOKEN };
const WEBHOOK = { ZOLVERY_FEEDBACK_WEBHOOK_URL: HOOK, ZOLVERY_FEEDBACK_WEBHOOK_KEY: KEY };
const BASE = '/api/triage/feedback';
const bearer = (t = TOKEN) => ({ authorization: `Bearer ${t}` });

const game = defineGame({ name: 'Quick', setup: () => ({}), moves: { go() {} } });
const limits = { ...BUDGET.triage };
const jpeg = Buffer.from([
  0xff, 0xd8, 0xff, 0xe0, 0, 4, 0, 0, 0xff, 0xc0, 0, 11, 8, 0, 30, 0, 40, 1, 1, 0x11, 0, 0xff, 0xd9,
]);
const shot = jpeg.toString('base64');

let s: Awaited<ReturnType<typeof arena>> | undefined;
let logged: string[];
beforeEach(() => {
  logged = [];
  for (const level of ['warn', 'error'] as const)
    vi.spyOn(console, level).mockImplementation((...a) => void logged.push(a.join(' ')));
});
afterEach(async () => {
  await s?.close();
  s = undefined;
  Object.assign(BUDGET.triage, limits);
  vi.restoreAllMocks();
});

async function start(env: NodeJS.ProcessEnv = API, features: Feature[] = [feedback, triage]) {
  const a = await arena({ own: game }, ['ann'], features, env);
  s = a;
  const own = (await a.app.catalog.get('own'))!;
  own.ownerId = null;
  const send = (who: string | null = 'ann', more: object = {}, slug = 'own') =>
    a.as(who)(`/games/${slug}/feedback`, {
      text: 'The board is cut off',
      version: own.version,
      viewport: { width: 390, height: 844, scale: 3 },
      ...more,
    });
  const read = (path = '', headers: Record<string, string> = bearer()) =>
    a.call(BASE + path, undefined, headers);
  const page = async (q = '') => {
    const r = await read(q);
    expect(r.status).toBe(200);
    return r.body as TriagePage;
  };
  return { a, own, send, read, page };
}

it('is off by default', async () => {
  expect(triageConfig({})).toEqual({ token: null, webhook: null });
  expect(triageConfig({ ZOLVERY_FEEDBACK_TOKEN: '  ' })).toEqual({ token: null, webhook: null });
  expect(logged).toEqual([]);
  const { a, send, read } = await start({}, [feedback, triage, privacy]);
  await send('ann', { shot });
  for (const path of ['', '/1', '/1/shot']) {
    expect((await read(path)).status).toBe(404);
    expect((await read(path, { authorization: 'Bearer ' })).status).toBe(404);
  }
  expect((await a.call('/api/privacy')).body).toEqual({ contact: null });
});

it('stays off with unusable settings and keeps them out of the logs', async () => {
  const { read } = await start({ ZOLVERY_FEEDBACK_TOKEN: 'short-token' });
  expect((await read('', bearer('short-token'))).status).toBe(404);
  expect(logged.join()).toContain('ZOLVERY_FEEDBACK_TOKEN');

  const url = (u: string) => ({ ...WEBHOOK, ZOLVERY_FEEDBACK_WEBHOOK_URL: u });
  for (const env of [
    { ZOLVERY_FEEDBACK_WEBHOOK_URL: HOOK },
    { ZOLVERY_FEEDBACK_WEBHOOK_KEY: KEY },
    url('http://receiver.example/hooks/secret-path'),
    url('http://localhost/hooks/secret-path'),
    url('ftp://receiver.example/secret-path'),
    url('secret-path'),
    url('https://user:pass@receiver.example/secret-path'),
    { ...WEBHOOK, ZOLVERY_FEEDBACK_WEBHOOK_KEY: `Bearer ${KEY}` },
    { ...WEBHOOK, ZOLVERY_FEEDBACK_WEBHOOK_GAP: '0' },
    { ...WEBHOOK, ZOLVERY_FEEDBACK_WEBHOOK_GAP: 'soon' },
  ])
    expect(triageConfig({ ...API, ...env })).toEqual({ token: TOKEN, webhook: null });

  expect(triageConfig({ ...API, ...WEBHOOK, ZOLVERY_FEEDBACK_WEBHOOK_KEY: TOKEN })).toEqual({
    token: null,
    webhook: null,
  });
  expect(triageConfig({ ...API, ...WEBHOOK, ZOLVERY_FEEDBACK_WEBHOOK_GAP: '30' })).toEqual({
    token: TOKEN,
    webhook: { url: HOOK, key: KEY, gapMs: 30 * 60_000 },
  });
  expect(logged.length).toBe(12);
  for (const secret of ['short-token', 'secret-path', KEY, TOKEN])
    expect(logged.join()).not.toContain(secret);
});

it('answers only the token in the Authorization header', async () => {
  const { a, send, read } = await start({ ...API, ...WEBHOOK }, [feedback, triage, privacy]);
  await send('ann', { shot });
  const id = (await read()).body.items[0].id;
  const refused: Record<string, string>[] = [
    {},
    { authorization: '' },
    { authorization: 'Bearer' },
    { authorization: TOKEN },
    { authorization: `Basic ${TOKEN}` },
    { authorization: `Bearer ${TOKEN} extra` },
    bearer('wrong'),
    bearer(`${TOKEN.slice(0, -1)}y`),
    bearer(`${TOKEN}x`),
    bearer(KEY),
    { cookie: a.cookies.mod },
  ];
  for (const path of ['', `/${id}`, `/${id}/shot`]) {
    for (const h of refused) expect((await read(path, h)).status).toBe(401);
    for (const q of ['token', 'access_token', 'authorization'])
      expect((await read(`${path}?${q}=${TOKEN}`, {})).status).toBe(401);
    const res = await fetch(a.url + BASE + path, { headers: bearer() });
    expect(res.status).toBe(200);
    expect(res.headers.get('cache-control')).toContain('no-store');
  }
  expect((await a.call('/api/privacy')).body).toEqual({ contact: null, triage: true });
});

it('grants nothing beyond reading feedback', async () => {
  const guarded: string[] = [];
  const watch = (f: Feature): Feature => ({
    ...f,
    async setup(app) {
      const route = app.route;
      app.route = (spec, handler, o) => {
        if (o?.allow === 'moderate') guarded.push(spec);
        route(spec, handler, o);
      };
      try {
        await f.setup(app);
      } finally {
        app.route = route;
      }
    },
  });
  const { a, send, page } = await start(API, [watch(feedback), watch(moderation), triage]);
  await send('ann', { shot });
  const { id } = (await page()).items[0];

  expect(guarded).toContain('POST /api/feedback/:id/delete');
  expect(guarded).toContain('GET /api/moderation');
  for (const spec of [...guarded, 'GET /api/invites']) {
    const [method, path] = spec.split(' ');
    const res = await fetch(a.url + path.replace(/:\w+/g, String(id)), {
      method,
      headers: { 'content-type': 'application/json', ...bearer() },
      body: method === 'GET' ? undefined : '{}',
    });
    expect([401, 403], spec).toContain(res.status);
  }
  expect((await a.call(`/api/feedback/${id}/delete`, {}, bearer())).status).toBe(401);
  expect((await a.call('/api/moderation', undefined, bearer())).status).toBe(401);
  expect((await a.call('/api/session', undefined, bearer())).body.actor).toMatchObject({
    id: null,
    moderator: false,
  });
  for (const [method, path] of [
    ['POST', ''],
    ['POST', `/${id}/delete`],
    ['DELETE', `/${id}`],
    ['PUT', `/${id}`],
    ['PATCH', `/${id}`],
  ]) {
    const res = await fetch(a.url + BASE + path, {
      method,
      headers: { 'content-type': 'application/json', ...bearer() },
      body: '{}',
    });
    expect(res.status).toBe(404);
  }

  // Moderators carry on as before.
  const list = (await a.as('mod')('/feedback')).body as FeedbackList;
  expect(list.items[0]).toMatchObject({ id, by: { id: a.ids.ann, name: 'Ann' } });
  expect(list.items[0].shot).toBe(`/api/feedback/${id}/shot`);
  expect((await a.as('mod')(`/feedback/${id}/delete`, {})).status).toBe(200);
  expect((await page()).items).toEqual([]);
});

it('describes feedback and mistakes without the sender', async () => {
  const { a, own, send, read, page } = await start();
  const before = Date.now();
  await send('ann', { shot });
  const old = 'f'.repeat(32);
  await send(null, { version: old });
  const g = await a.publish(
    'daily',
    defineGame({
      name: 'Daily',
      daily: { content: () => 'x' },
      setup: () => ({}),
      moves: { go() {} },
    } as any),
  );
  g.ownerId = null;
  const m = await a.play('ann', 'daily');
  await send('ann', { version: g.version, mistake: { match: m.id } }, 'daily');
  await send(null, { mistake: {} });

  const { items } = await page();
  const { id, at } = items[0];
  expect(at).toBeGreaterThanOrEqual(before);
  expect(items[0]).toEqual({
    id,
    game: { slug: 'own', name: 'Quick' },
    version: own.version,
    current: true,
    viewport: { width: 390, height: 844, scale: 3 },
    text: 'The board is cut off',
    at,
    shot: `${BASE}/${id}/shot`,
    mistake: null,
  });
  expect(items[1]).toMatchObject({ version: old, current: false, shot: null });
  expect((await page('?mistakes=1')).items.map((i) => i.mistake)).toEqual([
    { day: platformDay() },
    { day: null },
  ]);
  expect((await read(`/${id}`)).body).toEqual(items[0]);
  const text = JSON.stringify(items);
  expect(text).not.toContain(a.ids.ann);
  expect(text).not.toContain('Ann');

  a.unpublish('daily');
  expect((await read(`/${items[2].id}`)).body).toMatchObject({
    game: { slug: 'daily', name: 'Daily', gone: true },
    current: false,
  });
});

it('pages through the backlog and then reads what is new', async () => {
  const { a, send, read, page } = await start();
  expect(await page()).toEqual({ items: [], next: 0, hasMore: false });
  for (let i = 0; i < 5; i++) await send('ann', { text: `n${i}` });
  const texts = (p: TriagePage) => p.items.map((i) => i.text);

  const one = await page('?limit=2');
  expect([texts(one), one.hasMore, one.next]).toEqual([['n0', 'n1'], true, one.items[1].id]);
  // Deleting what the cursor names loses nothing after it.
  await a.as('mod')(`/feedback/${one.next}/delete`, {});
  const two = await page(`?after=${one.next}&limit=2`);
  expect([texts(two), two.hasMore]).toEqual([['n2', 'n3'], true]);
  const three = await page(`?after=${two.next}&limit=1`);
  expect([texts(three), three.hasMore]).toEqual([['n4'], false]);
  expect(await page(`?after=${three.next}`)).toEqual({
    items: [],
    next: three.next,
    hasMore: false,
  });

  await send(null, { text: 'n5' });
  expect(texts(await page(`?after=${three.next}`))).toEqual(['n5']);

  Object.assign(BUDGET.triage, { page: 2, pageMax: 3 });
  expect((await page()).items).toHaveLength(2);
  expect((await page('?limit=100000')).items).toHaveLength(3);
  for (const q of [
    'after=-1',
    'after=abc',
    'after=',
    'after=1.5',
    'after=99999999999999999999',
    'after=1&after=2',
    'limit=0',
    'mistakes=maybe',
    'since=3',
  ])
    expect((await read(`?${q}`)).status, q).toBe(400);
});

it('serves screenshots until their feedback goes', async () => {
  const { a, send, read, page } = await start();
  await send('ann', { shot });
  await send('ann');
  const [withShot, without] = (await page()).items;
  const res = await fetch(a.url + withShot.shot, { headers: bearer() });
  expect(res.headers.get('content-type')).toBe('image/jpeg');
  expect(res.headers.get('cache-control')).toBe('private, no-store');
  expect(Buffer.from(await res.arrayBuffer())).toEqual(jpeg);
  for (const path of [`/${without.id}/shot`, '/999999/shot', '/nope/shot', '/nope'])
    expect((await read(path)).status).toBe(404);

  await a.remove('ann');
  expect((await read(`/${withShot.id}/shot`)).status).toBe(404);
  expect((await read(`/${withShot.id}`)).status).toBe(404);
});

it('limits reads with the token', async () => {
  BUDGET.triage.perMinute = 2;
  const { read } = await start();
  expect((await read('', bearer('wrong'))).status).toBe(401);
  expect((await read()).status).toBe(200);
  expect((await read()).status).toBe(200);
  expect((await read()).status).toBe(429);
});

/** A receiver that records each call and answers with `answer`. */
function receiver(answer: (e: TriageEvent) => Promise<Response> = async () => new Response('ok')) {
  const calls: { url: string; init: RequestInit; event: TriageEvent }[] = [];
  const fetcher = (async (url: string, init: RequestInit) => {
    const event = JSON.parse(String(init.body));
    calls.push({ url, init, event });
    return answer(event);
  }) as typeof fetch;
  return { calls, features: [feedback, triageFeature(fetcher)] };
}

it('posts the ids of stored feedback to the webhook', async () => {
  BUDGET.triage.waitMs = 150;
  const seen: number[] = [];
  const r = receiver(async (e) => {
    // Already committed when the webhook goes out.
    const row = await s!.app.store.get<{ n: number }>(
      'SELECT count(*) AS n FROM feedback WHERE id >= ? AND id <= ?',
      e.firstId,
      e.lastId,
    );
    seen.push(row!.n);
    return new Response(null, { status: 202 });
  });
  const { send, page } = await start({ ...API, ...WEBHOOK }, r.features);
  expect((await send('ann', { text: '' })).status).toBe(400);
  await send('ann', { shot });
  await send(null, { mistake: {} });
  const ids = (await page()).items.map((i) => i.id);
  await expect.poll(() => seen).toEqual([2]);
  expect(r.calls).toHaveLength(1);
  const [{ url, init, event }] = r.calls;
  expect(url).toBe(HOOK);
  expect(init.method).toBe('POST');
  expect(init.redirect).toBe('manual');
  expect(init.headers).toEqual({
    authorization: `Bearer ${KEY}`,
    'content-type': 'application/json',
  });
  expect(event).toEqual({ type: 'feedback.created', firstId: ids[0], lastId: ids[1] });
});

it('sends no webhook for refused feedback', async () => {
  BUDGET.triage.waitMs = 1;
  const r = receiver();
  const { send } = await start(WEBHOOK, r.features);
  const day = BUDGET.feedback.perDay;
  BUDGET.feedback.perDay = 0;
  try {
    expect((await send()).status).toBe(429);
  } finally {
    BUDGET.feedback.perDay = day;
  }
  expect((await send('ann', { version: 'bad' })).status).toBe(400);
  await new Promise((done) => setTimeout(done, 50));
  expect(r.calls).toHaveLength(0);
});

it('takes feedback while the receiver hangs or fails', async () => {
  Object.assign(BUDGET.triage, { waitMs: 1, gapMs: 0, callMs: 60_000, retryMs: 1 });
  let mode: 'hang' | 'fail' = 'fail';
  const fetcher = ((_url: string, init: RequestInit) => {
    calls++;
    if (mode === 'fail') return Promise.reject(new Error(`connect ECONNREFUSED ${HOOK}`));
    return new Promise((_, no) => init.signal!.addEventListener('abort', () => no(new Error())));
  }) as typeof fetch;
  let calls = 0;
  const { a, send, page } = await start({ ...API, ...WEBHOOK }, [feedback, triageFeature(fetcher)]);
  expect((await send()).status).toBe(200);
  await expect.poll(() => logged.join()).toContain('Gave up');
  expect(calls).toBe(limits.attempts);
  expect(logged.join()).not.toContain('secret-path');

  mode = 'hang';
  expect((await send()).status).toBe(200);
  await expect.poll(() => calls).toBe(limits.attempts + 1);
  expect((await send()).status).toBe(200);
  expect((await page()).items).toHaveLength(3);
  // Closing ends the call under way.
  await a.close();
  s = undefined;
});
