import { afterEach, beforeEach, expect, it } from 'vitest';
import { LATEST_WIDGET, type Table, tableWidget, WIDGET_LEVEL_HEADER } from 'zolvery/platform';
import type { Widget } from 'zolvery/runtime';
import { signIn } from '../auth/testing';
import { BUDGET } from '../core/config';
import { ALL } from '../flags/contract';
import { switchable } from '../flags/testing';
import { arena } from '../matches/testing';
import moderation from '../moderation';
import { notificationsFeature } from '../notifications';
import { loggedApns } from '../notifications/apns';
import { type Delivery, NOTIFICATIONS } from '../notifications/service';
import previews from '../previews';
import tables from '../tables';
import { TABLES } from '../tables/events';
import { atTable, rally } from '../tables/testing';
import widgetkeys from '../widgetkeys';
import { WIDGET_KEYS } from '../widgetkeys/service';
import widgets from '../widgets';
import widgetpush from '.';
import { WIDGET_PUSH } from './service';

const FLAG = 'zolvery-widget-matches';
const L = BUDGET.widgetPush;
const limits = { ...L };
const widget: Widget<unknown> = {
  view: () => ({
    board: { rows: 1, cols: 1, cells: [null] },
    moves: [{ to: 0, move: ['go'] }],
  }),
};
const push = (c: string) => ({ transport: 'apns', endpoint: c.repeat(64) });

let a: Awaited<ReturnType<typeof arena>>;
let t: ReturnType<typeof atTable>;
let flags: ReturnType<typeof switchable>;
let woke: string[];
let answers: Delivery[];
const keys: Record<string, string> = {};

const ask = async (who: string, body: object = {}, id = LATEST_WIDGET) => {
  const r = await a.call(`/api/widgets/${id}`, body, {
    [WIDGET_LEVEL_HEADER]: '3',
    authorization: `Bearer ${keys[who]}`,
  });
  expect(r.status, JSON.stringify(r.body)).toBe(200);
  return r.body;
};
/** A table whose start has been heard. */
const started = async (o?: object) => {
  const x = await t.started(o);
  await a.app.services.get(TABLES).told();
  return x;
};
const heard = async () => {
  await a.app.services.get(WIDGET_PUSH).idle();
  return woke.splice(0).sort();
};
const stored = async () =>
  (
    await a.app.store.all<{ push: string }>(
      'SELECT push FROM widget_keys WHERE push IS NOT NULL ORDER BY push',
    )
  ).map((r) => JSON.parse(r.push).endpoint[0]);
const reaches = (who: string) => a.app.services.get(WIDGET_KEYS).reaches(a.ids[who]);
const finish = async (x: Table) => {
  for (const who of ['ann', 'bob', 'ann', 'bob', 'ann']) await t.move(who, x);
};

beforeEach(async () => {
  Object.assign(L, { waitMs: 40, gapMs: 0, retryMs: 20 });
  woke = [];
  answers = [];
  flags = switchable({ [FLAG]: ALL });
  const web = { accept: () => ({ endpoint: 'w', keys: '' }), send: async () => 'sent' as const };
  a = await arena(
    {},
    ['ann', 'bob'],
    [
      tables,
      moderation,
      previews,
      notificationsFeature(web),
      flags.feature,
      widgetkeys,
      widgetpush,
      widgets,
    ],
  );
  a.app.services.get(NOTIFICATIONS).carry('apns', {
    ...loggedApns(() => {}),
    wake: async (d) => {
      woke.push(d.endpoint[0]);
      return answers.shift() ?? 'sent';
    },
  });
  Object.assign(await a.publish('rally', rally, (v: any) => ({ scores: v.n }), widget), {
    ownerId: null,
    app: {},
  });
  t = atTable(a);
  for (const who of ['ann', 'bob']) keys[who] = (await a.as(who)('/widget-key', {})).body.key;
});
afterEach(async () => {
  Object.assign(L, limits);
  await a.close();
});

it('wakes every device once for changes close together', async () => {
  await ask('ann', { push: push('a') });
  await ask('bob', { push: push('b') });
  const x = await started();
  expect(await heard()).toEqual(['a', 'b']);
  L.waitMs = 300;
  await t.move('ann', x, 'again');
  await t.move('ann', x);
  expect(await heard()).toEqual(['a', 'b']);
});

it('spares the device that moved or has looked since', async () => {
  const x = await started();
  a.cookies.ipad = (await signIn(a, 'ann', { terms: false })).cookie;
  keys.ipad = (await a.as('ipad')('/widget-key', {})).body.key;
  const s = await ask('ann', { push: push('a') });
  await ask('ipad', { push: push('c') });
  const b = await ask('bob', { push: push('b') });
  L.waitMs = 400;
  await ask('ann', { push: push('a'), token: s.token, cell: 0 });
  await ask('bob', { push: push('b'), token: b.token });
  expect(await heard()).toEqual(['c']);

  // A watch sharing the key sends no `push`, so the phone still hears of its move.
  await t.move('bob', x);
  await heard();
  const w = await ask('ann');
  await ask('ann', { token: w.token, cell: 0 });
  expect(await heard()).toEqual(['a', 'b', 'c']);
  expect(await stored()).toEqual(['a', 'b', 'c']);
});

it('hears of rematches and keeps news of other tables', async () => {
  const x = await started();
  await finish(x);
  const s = await ask('ann', { push: push('a') }, tableWidget(x.id));
  const b = await ask('bob', { push: push('b') }, tableWidget(x.id));
  await ask('ann', { push: push('a'), token: s.token, action: 'rematch' }, tableWidget(x.id));
  expect(await heard()).toEqual(['b']);
  await ask('bob', { push: push('b'), token: b.token, action: 'rematch' }, tableWidget(x.id));
  expect(await heard()).toEqual(['a']);

  L.waitMs = 400;
  const y = await started();
  await a.app.services.get(TABLES).told();
  await ask('ann', { push: push('a') }, tableWidget(x.id));
  await ask('bob', { push: push('b') }, tableWidget(y.id));
  expect(await heard()).toEqual(['a']);
});

it('leaves out live tables', async () => {
  await ask('ann', { push: push('a') });
  const x = await started({ pace: 'live', direct: false });
  await t.move('ann', x);
  expect(await heard()).toEqual([]);
});

it('rations pushes and tries a failed one again', async () => {
  const x = await started();
  await ask('ann', { push: push('a') });
  answers = ['retry'];
  await t.move('ann', x, 'again');
  expect(await heard()).toEqual(['a', 'a']);
  L.perDay = 2;
  L.gapMs = 150;
  const began = Date.now();
  await t.move('ann', x, 'again');
  expect(await heard()).toEqual(['a']);
  expect(Date.now() - began).toBeGreaterThan(100);
  await t.move('ann', x, 'again');
  expect(await heard()).toEqual([]);
});

it('ignores what it cannot use and forgets what is gone', async () => {
  const x = await started();
  for (const bad of [
    'x',
    7,
    [],
    {},
    { endpoint: 'w' },
    { transport: 'web', endpoint: 'w' },
    push('z'),
  ])
    await ask('ann', { push: bad });
  const web = await a.call(
    `/api/widgets/${LATEST_WIDGET}`,
    { push: push('a') },
    { [WIDGET_LEVEL_HEADER]: '2', cookie: a.cookies.ann },
  );
  expect(web.status).toBe(200);
  expect(await stored()).toEqual([]);

  await ask('ann', { push: push('a') });
  await ask('ann', { push: push('c') });
  expect(await stored()).toEqual(['c']);
  // One device belongs to whoever used it last.
  await ask('bob', { push: push('c') });
  expect(reaches('ann')).toBe(false);
  expect(reaches('bob')).toBe(true);

  answers = ['gone'];
  await t.move('ann', x);
  expect(await heard()).toEqual(['c']);
  expect(await stored()).toEqual([]);
  expect(reaches('bob')).toBe(false);
});

it('stops with the flag and with the key', async () => {
  const x = await started();
  await ask('ann', { push: push('a') });
  await ask('bob', { push: push('b') });
  flags.some(FLAG, [a.ids.bob]);
  await t.move('ann', x);
  expect(await heard()).toEqual(['b']);
  L.waitMs = 300;
  await t.move('bob', x);
  await a.as('bob')('/auth/signout', {});
  expect(await heard()).toEqual([]);
  expect(await stored()).toEqual(['a']);
  expect(reaches('bob')).toBe(false);
});
