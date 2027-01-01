import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { defineGame } from 'zolvery/guest';
import { type Table, TERMS_VERSION, turnPath } from 'zolvery/platform';
import { cookieFrom, signIn, signInFrom } from '../auth/testing';
import { defineFeature, PLAYERS } from '../core/app';
import { BUDGET } from '../core/config';
import { insertRows } from '../core/store';
import { arena } from '../matches/testing';
import moderation from '../moderation';
import { PREVIEWS } from '../previews';
import tables from '../tables';
import { TABLES } from '../tables/events';
import { atTable, beforeNextTx, probed, rally } from '../tables/testing';
import { notificationsFeature } from '.';
import { type Alert, type Delivery, NOTIFICATIONS, type Transport } from './service';

let a: Awaited<ReturnType<typeof arena>>;
let t: ReturnType<typeof atTable>;
let got: (Alert & { to: string })[];
let answer: Delivery;
let during: (() => Promise<unknown>) | undefined;
let probe: ReturnType<typeof probed>;
let gate: Promise<void> | undefined;
// Listens first, so holding this back holds back every event.
const holding = defineFeature({
  name: 'holding',
  after: ['tables'],
  setup: (app) => void app.services.get(TABLES).on(() => gate),
});
const batchRows = BUDGET.db.batchRows;
const L = BUDGET.notifications;
const limits = { ...L };
const fake: Transport = {
  accept: (o) => ({ endpoint: String(o.endpoint), keys: '' }),
  send: async (d, alert) => {
    got.push({ ...alert, to: d.endpoint });
    const fn = during;
    during = undefined;
    await fn?.();
    return answer;
  },
};
const pictures = defineFeature({
  name: 'pictures',
  setup: (app) =>
    app.services.provide(PREVIEWS, {
      of: async (url) =>
        ({
          kind: 'table',
          image: { url: `${url.origin}/preview${url.pathname}/x.png` },
        }) as any,
    }),
});

beforeEach(async () => {
  got = [];
  answer = 'sent';
  during = undefined;
  probe = probed(notificationsFeature(fake));
  Object.assign(L, { waitMs: 20, holdMs: 400, retryMs: 20 });
  const trio = defineGame({ ...rally, seats: [2, 3] } as any);
  a = await arena(
    { rally, trio },
    ['ann', 'bob', 'cy'],
    [tables, moderation, pictures, holding, probe.feature],
  );
  gate = undefined;
  const plain = atTable(a);
  t = {
    ...plain,
    act: (who, x, action, o) =>
      action === 'join'
        ? together(() => plain.act(who, x, action, o))
        : plain.act(who, x, action, o),
    started: async (o) => (await t.act('bob', await plain.open('ann', o), 'join')).body as Table,
  };
});
afterEach(async () => {
  Object.assign(L, limits);
  BUDGET.db.batchRows = batchRows;
  vi.useRealTimers();
  await a.close();
});

/**
 * Passes on the events of `work` once it is done. The wait here is far shorter than the real
 * one, and starting a match after a join can outlast it on a slower database.
 */
async function together<T>(work: () => Promise<T>) {
  let open!: () => void;
  gate = new Promise((r) => {
    open = r;
  });
  try {
    return await work();
  } finally {
    gate = undefined;
    open();
  }
}
const on = (who: string, endpoint = who) => a.as(who)('/notifications', { endpoint });
const state = async (who: string) => (await a.as(who)('/notifications')).body;
const rows = async () =>
  a.app.store.all<{ player: string; endpoint: string }>('SELECT * FROM push_devices');
async function heard() {
  await new Promise((r) => setTimeout(r, 15));
  await a.app.services.get(NOTIFICATIONS).idle();
  return got.splice(0);
}
const titles = async () => (await heard()).map((g) => `${g.to}: ${g.title}`);
async function guest(name = 'gus'): Promise<Table> {
  const res = await fetch(`${a.url}/api/tables/guest`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ game: 'rally', name, terms: TERMS_VERSION }),
  });
  a.cookies[name] = cookieFrom(res, 'session')!;
  a.ids[name] = (await a.as(name)('/session')).body.actor.id;
  return res.json();
}

it('follows a match from start to rematch', async () => {
  expect((await a.as(null)('/notifications')).status).toBe(401);
  const before = await state('ann');
  expect(before).toMatchObject({ on: false, transports: ['web'] });
  expect((await on('ann')).body).toEqual({ ...before, on: true });
  await on('bob');

  const x = await t.started();
  const [start] = await heard();
  expect(start).toMatchObject({
    to: 'ann',
    kind: 'started',
    title: 'Rally has started',
    body: "It's your turn · Ann vs Bob",
    badge: 1,
    tag: `table-${x.id}`,
  });
  expect(start.url.endsWith(turnPath(x.id, x.match!.id, 0))).toBe(true);
  expect(start.image).toContain(`/preview/table/${x.id}/`);

  await t.move('ann', x, 'again');
  expect(await heard()).toEqual([]);
  await t.move('ann', x);
  const [turn] = await heard();
  expect(turn).toMatchObject({ to: 'bob', title: 'Your turn in Rally', body: 'Ann moved' });
  expect(JSON.stringify(turn)).not.toContain('hidden-hand');

  await t.act('bob', x, 'forfeit', { match: x.match!.id });
  expect(await heard()).toMatchObject([
    { to: 'ann', title: 'You won at Rally', body: 'Ann vs Bob · Bob forfeited', badge: 0 },
  ]);
  await t.act('bob', x, 'rematch');
  expect(await titles()).toEqual(['ann: Bob wants a rematch']);

  const y = await t.open('ann', { game: 'trio', pace: 'live' });
  await t.act('ann', y, 'invite', { player: a.ids.bob });
  expect(await heard()).toMatchObject([
    { to: 'bob', title: 'Ann invited you to play Rally', ttl: 1800 },
  ]);
  await t.act('bob', y, 'join');
  await t.act('ann', y, 'start');
  await t.move('ann', y);
  expect(await heard()).toEqual([]);

  expect((await a.as('ann')('/notifications/off', {})).body.on).toBe(false);
  expect(await rows()).toHaveLength(1);
});

it('tells a waiting host who joined', async () => {
  await on('ann');
  await t.act('bob', await t.open('ann', { game: 'trio' }), 'join');
  expect(await titles()).toEqual(['ann: Bob joined your Rally table']);
});

it('drops news that no longer holds', async () => {
  await on('bob');
  const x = await t.started();
  L.waitMs = 150;
  await t.move('ann', x);
  await t.move('bob', x);
  expect(await heard()).toEqual([]);
});

it('stays quiet while the player looks at the table', async () => {
  await on('bob');
  const x = await t.started();
  const ws = new WebSocket(`${a.url.replace('http', 'ws')}/api/live?table=${x.id}`, {
    headers: { cookie: a.cookies.bob },
  } as any);
  await new Promise((r) => {
    ws.onmessage = r;
  });
  const service = a.app.services.get(TABLES);
  await t.move('ann', x);
  expect(await heard()).toEqual([]);
  await t.move('bob', x);
  ws.send('away');
  await vi.waitFor(() => expect(service.here(x.id, a.ids.bob)).toBe(false));
  await t.move('ann', x);
  expect(await titles()).toEqual(['bob: Your turn in Rally']);
  ws.send('back');
  await vi.waitFor(() => expect(service.here(x.id, a.ids.bob)).toBe(true));
  ws.close();
});

it('holds news a chat app may pass along', async () => {
  await on('bob');
  const x = await t.started();
  const call = (what: string, o: object = {}) =>
    a.as('ann')(`/notifications/${what}`, { table: x.id, ...o });
  expect((await a.as('cy')('/notifications/hold', { table: x.id })).status).toBe(404);

  await call('hold');
  await t.move('ann', x);
  await new Promise((r) => setTimeout(r, 80));
  expect(got).toEqual([]);
  await call('sent');
  expect(await heard()).toEqual([]);

  await t.move('bob', x);
  await call('hold');
  await t.move('ann', x);
  await call('sent', { players: [a.ids.cy] });
  expect(await titles()).toEqual(['bob: Your turn in Rally']);

  await t.move('bob', x);
  await call('hold');
  await t.act('ann', x, 'forfeit', { match: x.match!.id });
  expect(await titles()).toEqual(['bob: You won at Rally']);
});

it('ends with the session and the account', async () => {
  await on('ann');
  await a.as('ann')('/auth/signout', {});
  expect(await rows()).toEqual([]);

  await on('bob');
  await a.remove('bob');
  expect(await rows()).toEqual([]);

  await on('cy');
  await a.app.services.get(PLAYERS).setHidden(a.ids.cy, true);
  expect(await rows()).toEqual([]);
  expect((await on('cy')).status).toBe(403);
  await a.app.services.get(PLAYERS).setHidden(a.ids.cy, false);

  await on('cy');
  vi.useFakeTimers({ toFake: ['Date'], now: Date.now() + 31 * 86_400_000 });
  a.cookies.ann = (await signIn(a, 'ann', { terms: false })).cookie;
  L.total = 1;
  expect((await on('ann')).status).toBe(200);
  expect((await rows()).map((r) => r.endpoint)).toEqual(['ann']);
});

it('follows a guest into an account', async () => {
  const x = await guest();
  expect((await on('gus')).status).toBe(200);
  await t.act('bob', x, 'join');
  expect(await titles()).toEqual(['gus: Rally has started']);
  a.cookies.gus = (await signInFrom(a, 'gus', a.cookies.gus)).cookie;
  expect((await state('gus')).on).toBe(true);

  await guest('hal');
  await on('hal');
  a.cookies.cy = (await signInFrom(a, 'cy', a.cookies.hal)).cookie;
  expect((await state('cy')).on).toBe(true);
  expect((await rows()).find((r) => r.endpoint === 'hal')!.player).toBe(a.ids.cy);
});

it('bounds devices and drops dead ones', async () => {
  L.perPlayer = 2;
  const first = a.cookies.bob;
  await on('bob', 'one');
  for (const e of ['two', 'three']) {
    a.cookies.bob = (await signIn(a, 'bob', { terms: false })).cookie;
    await on('bob', e);
  }
  expect((await rows()).map((r) => r.endpoint).sort()).toEqual(['three', 'two']);
  a.cookies.old = first;
  expect((await state('old')).on).toBe(false);

  // The same device moves to whoever uses it now.
  await on('cy', 'two');
  expect((await rows()).find((r) => r.endpoint === 'two')!.player).toBe(a.ids.cy);

  L.guestsBelow = 2;
  await guest();
  expect((await on('gus')).status).toBe(503);

  const x = await t.started();
  answer = 'retry';
  L.failures = 2;
  await t.move('ann', x);
  expect(await heard()).toHaveLength(2);
  expect(await rows()).toHaveLength(2);
  await t.move('bob', x);
  await t.move('ann', x);
  await heard();
  expect((await rows()).map((r) => r.endpoint)).toEqual(['two']);

  await on('bob');
  answer = 'gone';
  await t.act('ann', x, 'forfeit', { match: x.match!.id });
  await heard();
  expect((await state('bob')).on).toBe(false);
});

it('delivers through other transports', async () => {
  expect((await a.as('bob')('/notifications', { transport: 'native', endpoint: 'n' })).status).toBe(
    400,
  );
  a.app.services.get(NOTIFICATIONS).carry('native', fake);
  await a.as('bob')('/notifications', { transport: 'native', endpoint: 'n' });
  expect((await state('bob')).transports).toEqual(['web', 'native']);
  const x = await t.started();
  await t.move('ann', x);
  expect(await titles()).toEqual(['n: Your turn in Rally']);
});

it('stores long endpoints and finds them by hash', async () => {
  const base = 'https://fcm.googleapis.com/fcm/send/';
  const long = base + 'a'.repeat(1024 - base.length);
  const other = `${long.slice(0, -1)}b`;
  expect((await on('ann', long)).body.on).toBe(true);
  await on('bob', other);
  const held = await a.app.store.all<{ endpoint: string; endpoint_hash: string }>(
    'SELECT endpoint, endpoint_hash FROM push_devices ORDER BY id',
  );
  expect(held.map((r) => r.endpoint)).toEqual([long, other]);
  for (const r of held) expect(r.endpoint_hash.length).toBeLessThan(100);

  await on('cy', long);
  expect((await rows()).find((r) => r.endpoint === long)!.player).toBe(a.ids.cy);
  expect(await rows()).toHaveLength(2);
});

it('keeps the newest devices added in the same millisecond', async () => {
  L.perPlayer = 2;
  vi.useFakeTimers({ toFake: ['Date'], now: Date.now() });
  await on('bob', 'c');
  for (const e of ['a', 'b']) {
    a.cookies.bob = (await signIn(a, 'bob', { terms: false })).cookie;
    await on('bob', e);
  }
  expect((await rows()).map((r) => r.endpoint).sort()).toEqual(['a', 'b']);
});

it('fills in hashes for devices stored before them', async () => {
  await on('ann', 'old');
  const [{ endpoint_hash }] = await a.app.store.all<{ endpoint_hash: string }>(
    'SELECT endpoint_hash FROM push_devices',
  );
  const f = notificationsFeature(fake);
  let filled: unknown;
  BUDGET.db.batchRows = 2;
  const again = await arena(
    { rally },
    [],
    [
      tables,
      moderation,
      {
        ...f,
        async setup(app) {
          await insertRows(
            app.store,
            'push_devices',
            [0, 1, 2, 3, 4].map((i) => ({
              session: `s${i}`,
              player: 'p',
              transport: `t${i}`,
              endpoint: 'old',
              keys: '',
              created: 0,
            })),
          );
          await f.setup(app);
          filled = await app.store.all('SELECT DISTINCT endpoint_hash FROM push_devices');
        },
      },
    ],
  );
  await again.close();
  expect(filled).toEqual([{ endpoint_hash }]);
});

it('makes one signing key when asked together', async () => {
  const rs = await Promise.all(['ann', 'bob', 'cy'].map((w) => a.as(w)('/notifications')));
  expect(rs.map((r) => r.status)).toEqual([200, 200, 200]);
  expect(new Set(rs.map((r) => r.body.key)).size).toBe(1);
});

it('holds the limit on devices added together', async () => {
  L.total = 2;
  const rs = await Promise.all(['ann', 'bob', 'cy', 'maker'].map((w) => on(w)));
  expect(rs.map((r) => r.status).sort()).toEqual([200, 200, 503, 503]);
  expect(await rows()).toHaveLength(2);
});

it('adds no device for a session that ended meanwhile', async () => {
  beforeNextTx(a.app.store, () => a.as('ann')('/auth/signout', {}));
  expect((await on('ann')).status).toBe(401);
  expect(await rows()).toEqual([]);
});

it('spares a new device while an answer for the one it replaced was on its way', async () => {
  await on('ann');
  answer = 'gone';
  during = () => on('ann', 'newer');
  await t.started();
  expect(await heard()).toHaveLength(1);
  expect((await state('ann')).on).toBe(true);
});

it('sweeps devices of ended sessions across pages', async () => {
  BUDGET.db.batchRows = 3;
  const dead = (from: number) =>
    insertRows(
      a.app.store,
      'push_devices',
      Array.from({ length: 5 }, (_, i) => ({
        session: `s${from + i}`,
        player: a.ids.cy,
        transport: 'web',
        endpoint: `e${from + i}`,
        endpoint_hash: `h${from + i}`,
        keys: '',
        created: 1,
      })),
    );
  await dead(0);
  await on('ann');
  await dead(5);
  await probe.sweep();
  expect((await rows()).map((r) => r.endpoint)).toEqual(['ann']);
});

it('logs counts of outcomes that name no player or device', async () => {
  const logged = vi.spyOn(console, 'log').mockImplementation(() => {});
  const lines = () =>
    logged.mock.calls.map((c) => String(c[0])).filter((l) => l.startsWith('Notifications:'));
  try {
    const report = (who: string | null, reason: unknown) =>
      a.as(who)('/notifications/failed', { reason });
    await on('bob', 'secret-endpoint');
    await on('bob', 'secret-endpoint');
    await a.as(null)('/notifications', { endpoint: 'x' });
    await a.as('cy')('/notifications', { transport: 'made-up', endpoint: 'x' });
    L.total = 1;
    expect((await on('cy')).status).toBe(503);
    expect((await report(null, 'subscribe')).status).toBe(401);
    expect((await report('cy', 'subscribe')).status).toBe(200);
    expect((await report('cy', 'made-up')).status).toBe(400);
    const unasked = (o: object) => a.as('cy')('/notifications/failed', { reason: 'unasked', ...o });
    await unasked({ page: 'account', browser: 'chrome', window: 'android_app' });
    await unasked({ page: '/table/made-up', browser: 'made-up' });

    const x = await t.started();
    await t.move('ann', x);
    await heard();
    await a.as('bob')('/notifications/off', {});
    await a.as('bob')('/notifications/off', {});
    expect(lines()).toEqual([]);
    await a.close();
    expect(lines()).toHaveLength(1);
    const [line] = lines();
    for (const said of [
      'registered.web=1',
      'renewed.web=1',
      'rejected.signed_out=1',
      'rejected.transport=1',
      'rejected.full=1',
      'failed.subscribe=1',
      'failed.unasked.account.chrome.android_app=1',
      'failed.unasked.unknown.unknown.unknown=1',
      'no_device.started=1',
      'sent.web=1',
      'turned_off=1',
    ])
      expect(line).toContain(said);
    for (const hidden of ['secret-endpoint', 'made-up', x.id, a.ids.ann, a.ids.bob])
      expect(line).not.toContain(hidden);
  } finally {
    logged.mockRestore();
  }
});
