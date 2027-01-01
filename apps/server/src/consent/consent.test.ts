import { X509Certificate } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { defineGame } from 'zolvery/guest';
import { IOS_APP_ID, IOS_BUNDLE, TERMS_VERSION } from 'zolvery/platform';
import { cookieFrom, signIn, signInFrom, visit } from '../auth/testing';
import { defineFeature, PLAYERS } from '../core/app';
import { BUDGET } from '../core/config';
import { JOURNAL_FILE } from '../core/journal';
import { type Email, MAIL } from '../mail/service';
import { arena } from '../matches/testing';
import moderation from '../moderation';
import { notificationsFeature } from '../notifications';
import tables from '../tables';
import { atTable, count, probed, rally } from '../tables/testing';
import { consentFeature } from '.';
import { APPLE_ROOT, appleVerifier, Unverified } from './apple';
import { fakeAppStore, rescind, transaction, unsigned } from './testing';

const apple = fakeAppStore();
const trust = { roots: [apple.root], bundle: IOS_BUNDLE, appId: IOS_APP_ID, unsigned: false };
const verifier = appleVerifier(trust);
const DAY = 86_400_000;

it('trusts Apple Root CA - G3', () => {
  expect(new X509Certificate(APPLE_ROOT).fingerprint256.replaceAll(':', '')).toBe(
    '63343ABFB89A6A03EBB57E9B3F5FA7BE7C4F5C756F3017B3A8C488C3653E9179',
  );
  const real = appleVerifier({ ...trust, roots: [APPLE_ROOT] });
  expect(() => real.install(apple.signed(transaction('1')))).toThrow(Unverified);
});

it('reads what the App Store signed', () => {
  expect(verifier.install(apple.signed(transaction('71134')))).toEqual({
    id: '71134',
    environment: 'Production',
  });
  expect(verifier.install(apple.signed(transaction(undefined, 'Sandbox')))).toEqual({
    id: null,
    environment: 'Sandbox',
  });
  const inner = apple.signed(transaction('7', 'Sandbox'));
  expect(verifier.notice(apple.signed(rescind(inner, 'Sandbox', 'n-1')))).toEqual({
    id: 'n-1',
    type: 'RESCIND_CONSENT',
    environment: 'Sandbox',
    rescinded: '7',
  });
});

it('refuses anything else', () => {
  const good = apple.signed(transaction('1'));
  const [h, p, s] = good.split('.');
  const forged = Buffer.from(JSON.stringify(transaction('2'))).toString('base64url');
  const bad: unknown[] = [
    null,
    42,
    'a.b',
    'a.b.c',
    unsigned(transaction('1')),
    `${h}.${forged}.${s}`,
    `${h}.${p}.`,
    apple.signed(transaction('1'), { alg: 'none', x5c: apple.x5c }),
    apple.signed(transaction('1'), { alg: 'ES256', x5c: apple.x5c.slice(1) }),
    apple.signed(transaction('1'), { alg: 'ES256', x5c: ['a', 'b', 'c'] }),
    fakeAppStore().signed(transaction('1')),
    apple.signed({ ...transaction('1'), bundleId: 'com.example' }),
    apple.signed({ ...transaction('1'), appAppleId: 1 }),
    apple.signed({ ...transaction('1'), appAppleId: undefined }),
    apple.signed(transaction('1', 'Xcode')),
    apple.signed(transaction('1', 'LocalTesting')),
    apple.signed({ ...transaction('1'), receiptCreationDate: Date.now() - 30 * DAY }),
    apple.signed({ ...transaction('1'), transactionId: '5' }),
    apple.signed(transaction('x'.repeat(200))),
  ];
  for (const jws of bad) expect(() => verifier.install(jws)).toThrow(Unverified);

  for (const o of [{ leaf: { mark: undefined } }, { issuer: { mark: undefined } }]) {
    const other = fakeAppStore(o);
    const v = appleVerifier({ ...trust, roots: [other.root] });
    expect(() => v.install(other.signed(transaction('1')))).toThrow('purpose');
  }
  const plain = fakeAppStore({ issuer: { ca: false } });
  expect(() =>
    appleVerifier({ ...trust, roots: [plain.root] }).install(plain.signed(transaction('1'))),
  ).toThrow('chain');

  const n = rescind(good);
  for (const notice of [
    rescind(apple.signed(transaction('1', 'Sandbox'))),
    rescind(unsigned(transaction('1'))),
    rescind(apple.signed(transaction(undefined))),
    { ...n, appData: { ...n.appData, appAppleId: 1 } },
    { ...n, appData: { ...n.appData, bundleId: 'com.example' } },
    { ...n, appData: undefined, data: n.appData },
    { ...n, appData: undefined },
    { ...n, notificationUUID: undefined },
  ])
    expect(() => verifier.notice(apple.signed(notice))).toThrow(Unverified);
});

const daily = defineGame({
  name: 'Daily',
  daily: {},
  setup: () => ({ done: false }),
  moves: {
    stop(s) {
      s.done = true;
    },
  },
  end: (s) => (s.done ? { winners: [0] } : null),
  boards: { best: { title: 'Best', period: 'day', score: () => 1 } },
});

let a: Awaited<ReturnType<typeof arena>>;
let probe: ReturnType<typeof probed>;
const limits = { ...BUDGET.consent };
beforeEach(async () => {
  vi.spyOn(console, 'log').mockImplementation(() => {});
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  probe = probed(consentFeature(trust));
  const push = notificationsFeature({
    accept: (o) => ({ endpoint: String(o.endpoint), keys: '' }),
    send: async () => 'sent',
  });
  a = await arena({ rally, daily }, ['ann', 'bob'], [tables, moderation, push, probe.feature]);
});
afterEach(async () => {
  Object.assign(BUDGET.consent, limits);
  vi.useRealTimers();
  vi.restoreAllMocks();
  await a.close();
});

const link = (who: string | null, id: string, env = 'Production') =>
  a.as(who)('/app/transaction', { jws: apple.signed(transaction(id, env)) });
const notify = (payload: object) =>
  a.as(null)('/app-store/notifications', { signedPayload: apple.signed(payload) });
const withdraw = (id: string, env = 'Production', uuid?: string) =>
  notify(rescind(apple.signed(transaction(id, env)), env, uuid));
const me = async (who: string) => (await a.as(who)('/session')).body.actor.id;
const people = () => a.app.services.get(PLAYERS);
const links = () =>
  a.app.store.all<{ install: string; player: string }>(
    'SELECT install, player FROM app_installs ORDER BY install, player',
  );
async function guest(name = 'gus') {
  const res = await fetch(`${a.url}/api/tables/guest`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ game: 'rally', name, terms: TERMS_VERSION }),
  });
  a.cookies[name] = cookieFrom(res, 'session')!;
  a.ids[name] = await me(name);
}
async function leave(code: string) {
  const res = await fetch(`${a.url}/api/auth/leave`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: '{}',
  });
  const state = new URL((await res.json()).to, a.url).searchParams.get('state');
  const done = await visit(
    a,
    `/api/auth/callback?state=${state}&code=${code}`,
    cookieFrom(res, 'flow'),
  );
  return done.headers.get('location');
}

it('links installs to players and keeps nothing else', async () => {
  expect((await link(null, '1')).status).toBe(401);
  expect((await link('ann', '1')).body).toEqual({ linked: true });
  expect((await link('ann', '1')).body).toEqual({ linked: true });
  expect(await a.app.store.all('SELECT * FROM app_installs')).toEqual([
    { environment: 'Production', install: '1', player: a.ids.ann, at: expect.any(Number) },
  ]);
  const post = (b: object) => a.as('ann')('/app/transaction', b);
  expect((await post({ jws: apple.signed(transaction(undefined)) })).body).toEqual({
    linked: false,
  });
  expect((await post({ jws: apple.signed(transaction('2')), age: 14 })).status).toBe(400);
  expect((await post({ jws: unsigned(transaction('2')) })).status).toBe(400);
  expect((await post({ jws: 'x'.repeat(40_000) })).status).toBe(413);
  expect(await links()).toHaveLength(1);

  // A new account links before accepting the terms.
  a.cookies.new = (await signIn(a, 'new', { terms: false })).cookie;
  expect((await link('new', '3')).status).toBe(200);
});

it('suspends every linked player when consent is withdrawn', async () => {
  const t = atTable(a);
  const x = await t.started();
  await a.as('ann')('/notifications', { endpoint: 'phone' });
  await a.as('bob')('/notifications', { endpoint: 'other' });
  a.cookies.laptop = (await signIn(a, 'ann', { terms: false })).cookie;
  await guest();
  await a.visitor('visitor', 'daily');
  for (const who of ['ann', 'gus', 'visitor']) expect((await link(who, '1')).status).toBe(200);
  await link('bob', '2');

  expect((await withdraw('1')).status).toBe(200);
  expect(await me('ann')).toBeNull();
  expect(await me('laptop')).toBeNull();
  expect(await me('gus')).toBeNull();
  expect(await me('bob')).toBe(a.ids.bob);
  expect((await link('visitor', '1')).status).toBe(401);
  expect(await a.app.store.all('SELECT player FROM push_devices')).toEqual([{ player: a.ids.bob }]);
  expect((await t.see('bob', x)).status).toBe('over');
  expect((await a.as(null)(`/players/${a.ids.ann}`)).status).toBe(404);
  const ann = (await people().suspended(10)).find((s) => s.id === a.ids.ann)!;
  expect((await signInFrom(a, 'ann', '')).to).toBe(
    `/signin?error=suspended&until=${ann.at + 30 * DAY}`,
  );
  expect(await people().suspended(10)).toHaveLength(3);
});

it('ends API tokens, holds back roles, and spares moderators', async () => {
  expect((await a.as('maker')('/tokens', { scope: 'drafts' })).status).toBe(200);
  await link('maker', '1');
  await link('mod', '1');
  expect((await withdraw('1')).status).toBe(200);
  expect(await count(a.app.store, 'api_tokens')).toBe(0);
  expect(await people().get(a.ids.maker)).toMatchObject({ hidden: true, maker: false });
  expect(await me('mod')).toBe(a.ids.mod);
  expect(await people().get(a.ids.mod)).toMatchObject({ moderator: true });
  expect(console.log).toHaveBeenCalledWith(
    'Consent withdrawn in Production: 1 suspended, 1 exempt',
  );
});

it('handles each notice once and keeps environments apart', async () => {
  await link('ann', '1', 'Sandbox');
  await link('bob', '1');
  const test = {
    notificationType: 'TEST',
    notificationUUID: 'test-1',
    signedDate: Date.now(),
    data: { bundleId: IOS_BUNDLE, environment: 'Sandbox' },
  };
  expect((await notify(test)).status).toBe(200);
  expect((await notify({ ...test, notificationType: 'DID_RENEW' })).status).toBe(200);
  expect((await a.as(null)('/app-store/notifications', { signedPayload: 'x' })).status).toBe(400);
  expect(await count(a.app.store, 'app_store_notices')).toBe(0);

  await withdraw('1', 'Sandbox', 'n-1');
  expect(await me('ann')).toBeNull();
  expect(await me('bob')).toBe(a.ids.bob);

  expect((await a.as('bob')('/suspensions')).status).toBe(403);
  expect((await a.as('bob')(`/suspensions/${a.ids.ann}/lift`, {})).status).toBe(403);
  const [{ at }] = await people().suspended(1);
  expect((await a.as('mod')('/suspensions')).body).toEqual({
    players: [{ id: a.ids.ann, name: 'Ann', guest: false, at, until: at + 30 * DAY }],
    held: null,
  });
  expect((await a.as('mod')(`/suspensions/${a.ids.ann}/lift`, {})).status).toBe(200);
  await withdraw('1', 'Sandbox', 'n-1');
  a.cookies.ann = (await signIn(a, 'ann', { terms: false })).cookie;
  expect(await me('ann')).toBe(a.ids.ann);

  vi.useFakeTimers({ toFake: ['Date'], now: Date.now() + 31 * DAY });
  await probe.sweep();
  expect(await count(a.app.store, 'app_store_notices')).toBe(0);
});

it('deletes suspended players after 30 days unless restored', async () => {
  const start = Date.now();
  vi.useFakeTimers({ toFake: ['Date'], now: start });
  await guest();
  for (const who of ['ann', 'bob', 'gus']) await link(who, '1');
  await withdraw('1');
  expect((await a.as('mod')(`/suspensions/${a.ids.bob}/lift`, {})).status).toBe(200);
  const gone: string[] = [];
  people().onDelete(async (id) => () => void gone.push(id));

  vi.setSystemTime(start + 30 * DAY - 1);
  await probe.sweep();
  expect(gone).toEqual([]);
  vi.setSystemTime(start + 30 * DAY);
  await probe.sweep();
  expect(gone.sort()).toEqual([a.ids.ann, a.ids.gus].sort());
  expect(await people().get(a.ids.ann)).toBeNull();
  expect(await people().get(a.ids.bob)).not.toBeNull();
  expect(await links()).toEqual([{ install: '1', player: a.ids.bob }]);
  expect(await count(a.app.store, 'suspensions')).toBe(0);
  const journal = await readFile(join(a.app.config.dataDir, JOURNAL_FILE), 'utf8');
  expect(journal).toContain(a.ids.ann);
  expect(journal).not.toContain('identity');
});

it('gives a later suspension its full 30 days and bounds each sweep', async () => {
  vi.spyOn(console, 'error').mockImplementation(() => {});
  const start = Date.now();
  vi.useFakeTimers({ toFake: ['Date'], now: start });
  await people().setSuspended(a.ids.ann, true);
  vi.setSystemTime(start + 1000);
  await people().setSuspended(a.ids.bob, true);
  await people().setSuspended(a.ids.ann, false);
  vi.setSystemTime(start + 2000);
  await people().setSuspended(a.ids.ann, true);
  expect(await people().removeSuspended(start, 10, 10)).toBe(0);

  let down = true;
  people().onDelete(async (id) => {
    if (down && id === a.ids.bob) throw new Error('down');
  });
  expect(await people().removeSuspended(start + 2000, 1, 10)).toBe(0);
  expect(await people().removeSuspended(start + 2000, 10, 10)).toBe(1);
  expect(await people().get(a.ids.ann)).toBeNull();
  down = false;
  expect(await people().removeSuspended(start + 2000, 10, 10)).toBe(1);
});

it('keeps a player restored while their deletion waited', async () => {
  await people().setSuspended(a.ids.ann, true);
  await people().setSuspended(a.ids.bob, true);
  const all = a.app.store.all.bind(a.app.store);
  // Restored after the sweep chose who to delete.
  const spy = vi.spyOn(a.app.store, 'all').mockImplementation(async (sql, ...p) => {
    const rows = await all(sql, ...p);
    if (sql.includes('FROM suspensions s')) await people().setSuspended(a.ids.bob, false);
    return rows;
  });
  expect(await people().removeSuspended(Date.now(), 10, 10)).toBe(1);
  spy.mockRestore();
  expect(await people().get(a.ids.bob)).not.toBeNull();
});

async function withMail() {
  await a.close();
  const sent: Email[] = [];
  const mailbox = defineFeature({
    name: 'mail',
    setup: (app) => app.services.provide(MAIL, { send: async (e) => void sent.push(e) }),
  });
  probe = probed(consentFeature(trust));
  a = await arena({ rally }, ['ann', 'bob', 'cat'], [tables, moderation, mailbox, probe.feature], {
    ZOLVERY_REPORT_EMAIL: 'help@example.com',
  });
  return sent;
}

it('emails moderators how many players were suspended', async () => {
  const sent = await withMail();
  await link('mod', '9');
  await withdraw('9');
  await guest();
  for (const who of ['ann', 'bob', 'gus']) await link(who, '1');
  await withdraw('1');
  await vi.waitFor(() => expect(sent).toHaveLength(1));
  expect(sent[0].to).toBe('help@example.com');
  expect(sent[0].subject).toBe('3 players suspended on Zolvery after withdrawn consent');
  expect(sent[0].text).toContain('2 accounts and 1 guest were suspended');
  expect(sent[0].text).toContain(`${a.app.config.origin}/moderation`);
  expect(JSON.stringify(sent)).not.toMatch(/Ann|Bob|gus/);
});

it('holds back too many deletions in a day until a moderator approves', async () => {
  Object.assign(BUDGET.consent, { removalsPerDay: 2 });
  const now = Date.now();
  const start = now - 30 * DAY;
  vi.useFakeTimers({ toFake: ['Date'], now });
  const sent = await withMail();
  const since = async (who: string, at: number) => {
    await people().setSuspended(a.ids[who], true);
    await a.app.store.run('UPDATE suspensions SET at = ? WHERE player = ?', at, a.ids[who]);
  };
  const H = 3600_000;
  await since('maker', start);
  for (const who of ['ann', 'bob']) await since(who, start + H);
  await since('cat', start + 2 * H);

  await probe.sweep();
  expect(await people().get(a.ids.maker)).toBeNull();
  expect((await a.as('mod')('/suspensions/release', { through: start })).status).toBe(409);

  // One went today, so two more would pass the limit.
  vi.setSystemTime(now + H);
  await probe.sweep();
  await vi.waitFor(() => expect(sent).toHaveLength(1));
  expect(sent[0].subject).toBe('Deletion of 2 suspended accounts on hold on Zolvery');
  const held = { count: 2, through: start + H };
  expect((await a.as('mod')('/suspensions')).body.held).toEqual(held);

  // The hold outlasts the day, with a reminder.
  await people().setSuspended(a.ids.bob, false);
  vi.setSystemTime(now + 2 * DAY);
  await probe.sweep();
  expect(await people().get(a.ids.ann)).not.toBeNull();
  await vi.waitFor(() => expect(sent).toHaveLength(2));

  const release = (through: unknown) => a.as('mod')('/suspensions/release', { through });
  expect((await release(Date.now())).status).toBe(400);
  expect((await release('x')).status).toBe(400);
  // Only what the moderator saw is approved. The later one is held again.
  Object.assign(BUDGET.consent, { removalsPerDay: 0 });
  expect((await release(held.through)).status).toBe(200);
  await vi.waitFor(async () =>
    expect((await a.as('mod')('/suspensions')).body.held).toEqual({
      count: 1,
      through: start + 2 * H,
    }),
  );
  expect(await people().get(a.ids.ann)).toBeNull();
  expect((await release(start + 2 * H)).status).toBe(200);
  await vi.waitFor(async () => expect(await people().suspended(10)).toEqual([]));
});

it('ends a hold once every held player is restored', async () => {
  for (const who of ['ann', 'bob']) await people().setSuspended(a.ids[who], true);
  const now = Date.now();
  expect(await people().removeSuspended(now, 10, 1)).toBe(0);
  expect(await people().heldSuspensions(now)).toMatchObject({ count: 2 });
  for (const who of ['ann', 'bob']) await people().setSuspended(a.ids[who], false);
  expect(await people().removeSuspended(now, 10, 1)).toBe(0);
  await people().setSuspended(a.ids.ann, true);
  const [{ at }] = await people().suspended(1);
  expect(await people().removeSuspended(at, 10, 1)).toBe(1);
});

it('asks for a retry when a suspension fails', async () => {
  vi.spyOn(console, 'error').mockImplementation(() => {});
  await link('ann', '1');
  await link('bob', '1');
  const real = people().setSuspended;
  people().setSuspended = async (id, on) => {
    if (id === a.ids.ann) throw new Error('down');
    return real(id, on);
  };
  expect((await withdraw('1', 'Production', 'n-1')).status).toBe(500);
  expect(await me('bob')).toBeNull();
  people().setSuspended = real;
  expect((await withdraw('1', 'Production', 'n-1')).status).toBe(200);
  expect(await me('ann')).toBeNull();
});

it('stays apart from moderation', async () => {
  await people().setHidden(a.ids.ann, true);
  await people().setSuspended(a.ids.ann, true);
  await people().setHidden(a.ids.ann, false);
  expect((await people().get(a.ids.ann))?.hidden).toBe(true);
  await people().setHidden(a.ids.ann, true);
  await people().setSuspended(a.ids.ann, false);
  expect((await people().get(a.ids.ann))?.hidden).toBe(true);
  await people().setHidden(a.ids.ann, false);
  expect((await people().get(a.ids.ann))?.hidden).toBeUndefined();
});

it('follows guests into accounts and goes with the player', async () => {
  await guest();
  await link('gus', '1');
  await link('ann', '1');
  await link('ann', '2');
  await signInFrom(a, 'bob', a.cookies.gus);
  expect(await links()).toContainEqual({ install: '1', player: a.ids.bob });
  expect(await links()).toHaveLength(3);
  await a.remove('ann');
  expect(await links()).toEqual([{ install: '1', player: a.ids.bob }]);

  expect(await leave('bob')).toBe('/signin?error=kept');
  await withdraw('1');
  expect(await leave('bob')).toBe('/signin?done=deleted');
  expect(await links()).toEqual([]);
  expect(await people().get(a.ids.bob)).toBeNull();
});

it('bounds the links kept', async () => {
  Object.assign(BUDGET.consent, { perPlayer: 2, perInstall: 1 });
  const start = Date.now();
  vi.useFakeTimers({ toFake: ['Date'], now: start });
  for (const [i, id] of ['1', '2', '3'].entries()) {
    vi.setSystemTime(start + i * 1000);
    await link('ann', id);
  }
  expect((await links()).map((l) => l.install)).toEqual(['2', '3']);
  vi.setSystemTime(start + 5000);
  await link('bob', '3');
  expect(await links()).toContainEqual({ install: '3', player: a.ids.bob });
  expect(await links()).toHaveLength(2);
});

it('accepts unsigned data on a development server', () => {
  const dev = appleVerifier({ ...trust, unsigned: true });
  const t = unsigned({ bundleId: IOS_BUNDLE, appTransactionId: 'sim-1', receiptType: 'Xcode' });
  expect(dev.install(t)).toEqual({ id: 'sim-1', environment: 'Xcode' });
});
