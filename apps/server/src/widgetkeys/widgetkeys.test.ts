import { createHash, randomBytes } from 'node:crypto';
import { afterEach, beforeEach, expect, it } from 'vitest';
import {
  isWidgetKey,
  LATEST_WIDGET,
  TERMS_VERSION,
  WIDGET_CONTRACT,
  WIDGET_PAIRING,
  type WidgetKey,
} from 'zolvery/platform';
import { cookieFrom, rewrite, signIn, signInFrom } from '../auth/testing';
import { defineFeature, PLAYERS } from '../core/app';
import { BUDGET } from '../core/config';
import { ALL } from '../flags/contract';
import { switchable } from '../flags/testing';
import { arena } from '../matches/testing';
import mobile from '../mobile';
import moderation from '../moderation';
import previews from '../previews';
import tables from '../tables';
import { beforeNextTx, probed, rally } from '../tables/testing';
import widgetkeys from '.';
import { WIDGET_KEYS } from './service';

const FLAG = 'zolvery-widget-matches';
const DAY = 86_400_000;
const L = BUDGET.widgetKeys;
const limits = { ...L };
const batchRows = BUDGET.db.batchRows;

let a: Awaited<ReturnType<typeof arena>>;
let flags: ReturnType<typeof switchable>;
let probe: ReturnType<typeof probed>;

// Stands in for the widget routes that read keys.
const reader = defineFeature({
  name: 'reader',
  after: ['widgetkeys'],
  setup: (app) =>
    app.route('GET /api/reader', async ({ req }) => ({
      holder: await app.services.get(WIDGET_KEYS).bearer(req),
    })),
});

beforeEach(async () => {
  flags = switchable({ [FLAG]: ALL });
  probe = probed(widgetkeys);
  a = await arena(
    { rally },
    ['ann', 'bob'],
    [tables, moderation, mobile, previews, flags.feature, probe.feature, reader],
  );
});
afterEach(async () => {
  Object.assign(L, limits);
  BUDGET.db.batchRows = batchRows;
  await a.close();
});

const ask = (who: string | null, body: unknown = {}) =>
  a.call(WIDGET_CONTRACT.keyPath, body, who ? { cookie: a.cookies[who] } : {});
const keyOf = async (who: string, body?: unknown): Promise<WidgetKey> => {
  const r = await ask(who, body);
  expect(r.status).toBe(200);
  return r.body;
};
const read = (key: string) => a.call('/api/reader', undefined, { authorization: `Bearer ${key}` });
const holder = async (key: string) => (await read(key)).body.holder?.actor.id ?? null;
const rows = () =>
  a.app.store.all<{ session: string; hash: string; player: string; expires: number }>(
    'SELECT * FROM widget_keys ORDER BY created',
  );
const offer = async (q = '') => (await a.call(`/api/app/catalog${q}`)).body.widget;
async function guest(name: string) {
  const res = await fetch(`${a.url}/api/tables/guest`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ game: 'rally', name, terms: TERMS_VERSION }),
  });
  a.cookies[name] = cookieFrom(res, 'session')!;
  a.ids[name] = (await a.as(name)('/session')).body.actor.id;
}

it('gives each session one key and keeps only its hash', async () => {
  expect((await ask(null)).status).toBe(401);
  const k = await keyOf('ann');
  expect(isWidgetKey(k.key)).toBe(true);
  const s = await a.app.store.get<{ expires: number }>(
    'SELECT expires FROM sessions WHERE player = ?',
    a.ids.ann,
  );
  expect(k.expires).toBe(s!.expires);
  const [r] = await rows();
  expect(r.player).toBe(a.ids.ann);
  expect(JSON.stringify(r)).not.toContain(k.key);

  const { holder: h } = (await read(k.key)).body;
  expect(h.actor).toEqual((await a.as('ann')('/session')).body.actor);
  expect(h.id).not.toContain(r.hash.slice(0, 10));
  expect((await a.call('/api/reader')).body).toEqual({ holder: null });

  expect(await keyOf('ann', { key: k.key })).toEqual(k);
  expect((await read(k.key)).body.holder.id).toBe(h.id);
});

it('replaces a key that is not held', async () => {
  const first = await keyOf('ann');
  expect(await holder(first.key)).toBe(a.ids.ann);
  const second = await keyOf('ann');
  expect(second.key).not.toBe(first.key);
  expect((await read(first.key)).status).toBe(401);

  // Another player's key is neither kept nor harmed.
  const bobs = await keyOf('bob', { key: second.key });
  expect(bobs.key).not.toBe(second.key);
  expect(await holder(second.key)).toBe(a.ids.ann);
  const third = await keyOf('ann', { key: 12 });
  expect((await read(second.key)).status).toBe(401);
  expect(await holder(third.key)).toBe(a.ids.ann);
  expect(await rows()).toHaveLength(2);
});

it('refuses anything but a live key', async () => {
  const { key } = await keyOf('ann');
  for (const authorization of [
    '',
    'Bearer',
    `Basic ${key}`,
    'Bearer short',
    `Bearer ${'A'.repeat(43)}`,
  ])
    expect((await a.call('/api/reader', undefined, { authorization })).status).toBe(401);
  // A session's secret is no key.
  expect((await read(a.cookies.ann.split('=')[1])).status).toBe(401);
});

it('signs in nowhere else', async () => {
  const { key } = await keyOf('ann');
  const headers = { authorization: `Bearer ${key}` };
  expect((await a.call('/api/session', undefined, headers)).body.actor.id).toBe(null);
  expect((await a.call(WIDGET_CONTRACT.keyPath, {}, headers)).status).toBe(401);
  expect((await a.call('/api/tables', { game: 'rally' }, headers)).status).toBe(401);
});

it('is off until released, and then only for those it is released to', async () => {
  const { key } = await keyOf('ann');
  await guest('gus');
  expect(await offer()).toEqual({ keys: true });
  expect(await offer('?for=chat')).toEqual({ keys: true });
  await keyOf('gus');

  flags.some(FLAG, [a.ids.bob]);
  expect(await offer()).toEqual({ keys: true });
  expect((await ask('ann', { key })).status).toBe(404);
  expect((await ask('gus')).status).toBe(404);
  expect((await ask(null)).status).toBe(404);
  expect((await read(key)).status).toBe(401);
  expect(await holder((await keyOf('bob')).key)).toBe(a.ids.bob);

  flags.off(FLAG);
  expect(await offer()).toBeUndefined();
  expect(await offer('?for=chat')).toBeUndefined();
  expect((await ask('bob')).status).toBe(404);
  expect((await read(key)).status).toBe(401);
  await a.as('bob')('/auth/signout', {});
  expect((await rows()).map((r) => r.player).sort()).toEqual([a.ids.ann, a.ids.gus].sort());
});

it('ends with the session and the account', async () => {
  const players = a.app.services.get(PLAYERS);
  const ann = await keyOf('ann');
  await holder(ann.key);
  await a.as('ann')('/auth/signout', {});
  expect(await rows()).toEqual([]);
  expect((await read(ann.key)).status).toBe(401);

  const bob = await keyOf('bob');
  await holder(bob.key);
  await a.remove('bob');
  expect(await rows()).toEqual([]);
  expect((await read(bob.key)).status).toBe(401);

  const maker = await keyOf('maker');
  await holder(maker.key);
  await players.setHidden(a.ids.maker, true);
  expect(await rows()).toEqual([]);
  expect((await read(maker.key)).status).toBe(401);
  expect((await ask('maker')).status).toBe(403);
  await players.setHidden(a.ids.maker, false);

  const again = await keyOf('maker');
  await holder(again.key);
  await players.setSuspended(a.ids.maker, true);
  expect(await rows()).toEqual([]);
  expect((await read(again.key)).status).toBe(401);
});

it('ends when the key or its session expires', async () => {
  L.lastsMs = DAY;
  const k = await keyOf('ann');
  expect(k.expires).toBeLessThanOrEqual(Date.now() + DAY);
  await holder(k.key);
  await rewrite(a, 'UPDATE widget_keys SET expires = ?', Date.now() - 1);
  expect((await read(k.key)).status).toBe(401);
  const next = await keyOf('ann', { key: k.key });
  expect(next.key).not.toBe(k.key);

  await holder(next.key);
  await rewrite(a, 'UPDATE sessions SET expires = ? WHERE player = ?', Date.now() - 1, a.ids.ann);
  expect((await read(next.key)).status).toBe(401);
  await probe.sweep();
  expect(await rows()).toEqual([]);
});

it('follows a guest into an account', async () => {
  await guest('gus');
  const k = await keyOf('gus');
  expect(k.expires).toBeGreaterThan(Date.now() + 29 * DAY);
  expect(await holder(k.key)).toBe(a.ids.gus);
  a.cookies.gus = (await signInFrom(a, 'gus', a.cookies.gus)).cookie;
  const { holder: h } = (await read(k.key)).body;
  expect(h.actor.id).toBe(a.ids.gus);
  expect(h.actor.guest).toBeFalsy();

  await guest('hal');
  const hal = await keyOf('hal');
  await holder(hal.key);
  a.cookies.bob = (await signInFrom(a, 'bob', a.cookies.hal)).cookie;
  expect(await holder(hal.key)).toBe(a.ids.bob);
  expect((await keyOf('bob', { key: hal.key })).key).toBe(hal.key);
  await probe.sweep();
  expect(await rows()).toHaveLength(2);
});

it('bounds keys and clears dead ones', async () => {
  L.perPlayer = 2;
  const first = await keyOf('bob');
  await rewrite(a, 'UPDATE widget_keys SET created = created - 1000');
  for (let i = 0; i < 2; i++) {
    a.cookies.bob = (await signIn(a, 'bob', { terms: false })).cookie;
    await keyOf('bob');
  }
  expect(await rows()).toHaveLength(2);
  expect((await read(first.key)).status).toBe(401);
  await keyOf('ann');

  BUDGET.db.batchRows = 1;
  await rewrite(a, 'DELETE FROM sessions WHERE player = ?', a.ids.bob);
  Object.assign(L, { total: 3, guestsBelow: 3 });
  await keyOf('mod');
  expect(await rows()).toHaveLength(2);
  await keyOf('maker');
  expect((await ask('ann')).status).toBe(200);
  await guest('gus');
  expect((await ask('gus')).status).toBe(503);
  await rewrite(a, 'UPDATE widget_keys SET expires = 1');
  await probe.sweep();
  expect(await rows()).toEqual([]);

  L.total = 10;
  L.guestsBelow = 1;
  await keyOf('ann');
  expect((await ask('gus')).status).toBe(503);
  await keyOf('mod');
});

it('issues no key for a session that ended meanwhile', async () => {
  beforeNextTx(a.app.store, () => a.as('ann')('/auth/signout', {}));
  expect((await ask('ann')).status).toBe(401);
  expect(await rows()).toEqual([]);
});

const secret = () => randomBytes(32).toString('base64url');
const challengeOf = (v: string) => createHash('sha256').update(v).digest('base64url');
const cookie = (who: string | null): Record<string, string> =>
  who ? { cookie: a.cookies[who] } : {};
const pairing = async (who: string | null) =>
  (await a.call(WIDGET_PAIRING.approvePath, undefined, cookie(who))).body;
const approve = (who: string | null, challenge: unknown) =>
  a.call(WIDGET_PAIRING.approvePath, { challenge }, cookie(who));
const claim = (code: unknown, verifier: unknown) =>
  a.call(WIDGET_PAIRING.claimPath, { code, verifier });
async function approved(who: string) {
  const verifier = secret();
  const r = await approve(who, challengeOf(verifier));
  expect(r.status).toBe(200);
  return { code: r.body.code as string, verifier };
}

it('gives a key to the app whose pairing the player approved', async () => {
  const { code, verifier } = await approved('ann');
  expect(await rows()).toEqual([]);
  const r = await claim(code, verifier);
  expect(r.status).toBe(200);
  expect(isWidgetKey(r.body.key)).toBe(true);
  expect(await holder(r.body.key)).toBe(a.ids.ann);
  expect((await claim(code, verifier)).status).toBe(403);

  // Pairing again replaces the session's key, and signing out ends it.
  const next = await approved('ann');
  const again = (await claim(next.code, next.verifier)).body.key;
  expect((await read(r.body.key)).status).toBe(401);
  await a.as('ann')('/auth/signout', {});
  expect((await read(again)).status).toBe(401);

  await guest('gus');
  const g = await approved('gus');
  expect(await holder((await claim(g.code, g.verifier)).body.key)).toBe(a.ids.gus);
});

it('refuses a pairing without its secret or its session', async () => {
  expect((await approve(null, challengeOf(secret()))).status).toBe(401);
  expect((await approve('ann', 'short')).status).toBe(400);
  expect((await claim('short', secret())).status).toBe(400);
  expect((await claim(secret(), secret())).status).toBe(403);

  const wrong = await approved('ann');
  expect((await claim(wrong.code, secret())).status).toBe(403);
  expect((await claim(wrong.code, wrong.verifier)).status).toBe(403);

  const left = await approved('ann');
  await a.as('ann')('/auth/signout', {});
  expect((await claim(left.code, left.verifier)).status).toBe(401);

  const off = await approved('bob');
  flags.some(FLAG, [a.ids.maker]);
  expect((await claim(off.code, off.verifier)).status).toBe(404);
  expect((await approve('bob', challengeOf(secret()))).status).toBe(404);
  expect(await rows()).toEqual([]);
});

it('offers pairing only where keys are given', async () => {
  for (const who of [null, 'ann']) {
    const p = await pairing(who);
    expect(p.open).toBe(!!who);
    expect(p.entry.slug).toBe(LATEST_WIDGET);
    expect(p.entry.section).toBeTruthy();
    expect(p.rest).toBeTruthy();
  }
  flags.some(FLAG, [a.ids.bob]);
  expect(await pairing(null)).toEqual({ open: false });
  expect(await pairing('ann')).toEqual({ open: false });
  expect((await pairing('bob')).open).toBe(true);
  flags.off(FLAG);
  expect(await pairing('bob')).toEqual({ open: false });
  expect((await claim(secret(), secret())).status).toBe(404);
});
