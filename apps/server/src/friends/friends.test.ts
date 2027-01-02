import { afterEach, beforeEach, expect, it } from 'vitest';
import {
  CLIENT_HEADER,
  FRIEND_REQUEST_DAYS,
  FRIENDS_FLAG,
  FRIENDS_MAX,
  type Friend,
  friendLink,
  profilePath,
  TERMS_VERSION,
} from 'zolvery/platform';
import { cookieFrom, signIn } from '../auth/testing';
import { PLAYERS } from '../core/app';
import { BUDGET } from '../core/config';
import { insertRows } from '../core/store';
import { ALL } from '../flags/contract';
import { switchable } from '../flags/testing';
import { arena } from '../matches/testing';
import moderation from '../moderation';
import { notificationsFeature } from '../notifications';
import { apnsMessage } from '../notifications/apns';
import { type Alert, NOTIFICATIONS } from '../notifications/service';
import privacy from '../privacy';
import tables from '../tables';
import { atTable, count, probed, rally } from '../tables/testing';
import friends from '.';

const L = BUDGET.friends;
const limits = { ...L };
const waitMs = BUDGET.notifications.waitMs;
let a: Awaited<ReturnType<typeof arena>>;
let t: ReturnType<typeof atTable>;
let flags: ReturnType<typeof switchable>;
let probe: ReturnType<typeof probed>;
let got: (Alert & { to: string })[];

beforeEach(async () => {
  got = [];
  BUDGET.notifications.waitMs = 5;
  flags = switchable({ [FRIENDS_FLAG]: ALL });
  probe = probed(friends);
  const push = notificationsFeature({
    accept: (o) => ({ endpoint: String(o.endpoint), keys: '' }),
    send: async (d, alert) => {
      got.push({ ...alert, to: d.endpoint });
      return 'sent';
    },
  });
  a = await arena(
    { rally },
    ['ann', 'bob', 'cy'],
    [flags.feature, moderation, tables, push, privacy, probe.feature],
  );
  t = atTable(a);
});
afterEach(async () => {
  Object.assign(L, limits);
  BUDGET.notifications.waitMs = waitMs;
  await a.close();
});

const act = (who: string, whom: string, what: 'ask' | 'accept' | 'remove') =>
  a.as(who)(`/friends/${a.ids[whom] ?? whom}/${what}`, {});
const list = async (who: string): Promise<Friend[]> => (await a.as(who)('/friends')).body;
const ties = async (who: string) => (await list(who)).map((f) => `${f.name} ${f.tie}`).sort();
const find = (who: string, text: unknown) => a.as(who)('/friends/find', { who: text });
const block = (who: string, whom: string, blocked = true) =>
  a.as(who)(`/blocks/${a.ids[whom]}`, { blocked });
const rows = () => count(a.app.store, 'friendships');
async function befriend(x: string, y: string) {
  expect((await act(x, y, 'ask')).body.tie).toBe('asked');
  expect((await act(y, x, 'accept')).body.tie).toBe('friends');
}
async function heard() {
  await a.app.services.get(NOTIFICATIONS).idle();
  return got.splice(0);
}

it('stays out of sight while the flag is off', async () => {
  await befriend('ann', 'bob');
  expect((await a.as(null)('/privacy')).body.friends).toBe(true);
  expect((await a.as('ann')('/session')).body.flags).toContain(FRIENDS_FLAG);
  flags.off(FRIENDS_FLAG);
  expect((await a.as('ann')('/friends')).status).toBe(404);
  expect((await a.as('ann')('/friends/recent')).status).toBe(404);
  expect((await find('ann', 'Bob')).status).toBe(404);
  expect((await act('ann', 'cy', 'ask')).status).toBe(404);
  expect((await a.as(null)('/privacy')).body.friends).toBeUndefined();
  const x = await t.open();
  expect((await a.as('ann')(`/tables/${x.id}/partners`)).body).toEqual([]);
  expect((await t.act('ann', x, 'invite', { player: a.ids.bob })).status).toBe(404);
  flags.on(FRIENDS_FLAG);
  expect(await ties('ann')).toEqual(['Bob friends']);
  flags.off(FRIENDS_FLAG);
  await a.remove('bob');
  expect(await rows()).toBe(0);
});

it('needs the flag on both sides', async () => {
  flags.some(FRIENDS_FLAG, [a.ids.ann, a.ids.bob]);
  await befriend('ann', 'bob');
  expect((await act('ann', 'cy', 'ask')).status).toBe(404);
  expect((await find('ann', 'Cy')).status).toBe(404);
  flags.some(FRIENDS_FLAG, [a.ids.ann]);
  expect(await ties('ann')).toEqual([]);
});

it('sends, accepts, and ends a friendship that only the two see', async () => {
  expect((await act('ann', 'bob', 'ask')).body).toMatchObject({ name: 'Bob', tie: 'asked' });
  expect((await act('ann', 'bob', 'ask')).body.tie).toBe('asked');
  expect(await ties('bob')).toEqual(['Ann asking']);
  expect((await act('ann', 'bob', 'accept')).status).toBe(404);
  expect((await act('bob', 'ann', 'accept')).body.tie).toBe('friends');
  expect(await ties('ann')).toEqual(['Bob friends']);
  expect(await ties('cy')).toEqual([]);
  expect(JSON.stringify((await a.as('cy')(`/players/${a.ids.ann}`)).body)).not.toContain('friend');
  expect((await act('cy', 'ann', 'remove')).body).toEqual({ id: a.ids.ann, name: '', tie: 'none' });
  expect(await rows()).toBe(1);
  expect((await act('bob', 'ann', 'remove')).body.tie).toBe('none');
  expect(await rows()).toBe(0);
  // Asking each other is enough.
  await act('ann', 'cy', 'ask');
  expect((await act('cy', 'ann', 'ask')).body.tie).toBe('friends');
});

it('declines quietly and keeps the request from coming back', async () => {
  await act('ann', 'bob', 'ask');
  await act('bob', 'ann', 'remove');
  expect(await ties('bob')).toEqual([]);
  expect(await ties('ann')).toEqual(['Bob asked']);
  expect((await act('bob', 'ann', 'accept')).status).toBe(404);
  await act('ann', 'bob', 'remove');
  expect(await ties('ann')).toEqual([]);
  expect((await act('ann', 'bob', 'ask')).body.tie).toBe('asked');
  expect(await ties('bob')).toEqual([]);
  // The one who declined may change their mind.
  expect((await act('bob', 'ann', 'ask')).body.tie).toBe('friends');
});

it('asks anew after a declined request was taken back', async () => {
  await act('ann', 'bob', 'ask');
  await act('bob', 'ann', 'remove');
  await act('ann', 'bob', 'remove');
  expect((await act('bob', 'ann', 'ask')).body.tie).toBe('asked');
  expect(await ties('ann')).toEqual(['Bob asking']);
  await act('bob', 'ann', 'remove');
  expect(await rows()).toBe(0);
});

it('lets requests expire', async () => {
  await befriend('ann', 'cy');
  await act('ann', 'bob', 'ask');
  await a.app.store.run('UPDATE friendships SET at = ?', Date.now() - FRIEND_REQUEST_DAYS * 864e5);
  expect(await ties('ann')).toEqual(['Cy friends']);
  expect((await act('bob', 'ann', 'accept')).status).toBe(404);
  expect((await act('bob', 'ann', 'ask')).body.tie).toBe('asked');
  await a.app.store.run('UPDATE friendships SET at = 0');
  await probe.sweep();
  expect(await rows()).toBe(1);
});

it('finds players by exact name or link', async () => {
  for (const text of [
    'bob',
    ' @Bob ',
    `https://zolvery.com${friendLink(a.ids.bob)}`,
    profilePath(a.ids.bob),
  ])
    expect((await find('ann', text)).body).toEqual({ id: a.ids.bob, name: 'Bob', tie: 'none' });
  expect((await find('ann', 'Bo')).status).toBe(404);
  expect((await find('ann', 'Ann')).status).toBe(400);
  expect((await find('ann', '')).status).toBe(400);
  expect((await find('ann', 7)).status).toBe(400);
  expect((await a.as('ann')(`/friends/${a.ids.bob}`)).body.tie).toBe('none');
  expect((await a.as('ann')(`/friends/${a.ids.ann}`)).status).toBe(404);
  expect((await act('ann', 'ann', 'ask')).status).toBe(404);
  expect((await act('ann', 'nobody', 'ask')).status).toBe(404);
});

it('suggests people played with lately', async () => {
  await t.started();
  expect((await a.as('ann')('/friends/recent')).body).toEqual([
    { id: a.ids.bob, name: 'Bob', tie: 'none' },
  ]);
  await act('ann', 'bob', 'ask');
  expect((await a.as('ann')('/friends/recent')).body).toEqual([]);
});

it('lets a player turn friend requests off', async () => {
  const set = (requests: unknown) => a.as('bob')('/friends/settings', { requests });
  const settings = async () => (await a.as('bob')('/friends/settings')).body;
  const seen = async () => (await a.as('ann')(`/friends/${a.ids.bob}`)).body;
  await t.started();
  await befriend('bob', 'cy');
  await act('ann', 'bob', 'ask');
  expect(await settings()).toEqual({ requests: true });
  expect((await set('no')).status).toBe(400);
  expect((await set(false)).body).toEqual({ requests: false });
  expect(await settings()).toEqual({ requests: false });
  expect(await ties('bob')).toEqual(['Cy friends']);
  expect((await act('bob', 'ann', 'accept')).status).toBe(404);
  // The sender isn't told, and can't ask again.
  expect(await ties('ann')).toEqual(['Bob asked']);
  await act('ann', 'bob', 'remove');
  expect((await act('ann', 'bob', 'ask')).status).toBe(403);
  expect((await seen()).closed).toBe(true);
  expect((await find('ann', 'Bob')).body.closed).toBe(true);
  expect((await a.as('ann')('/friends/recent')).body).toEqual([]);
  expect((await act('bob', 'ann', 'ask')).body.tie).toBe('asked');
  await act('bob', 'ann', 'remove');
  await set(true);
  expect((await seen()).closed).toBeUndefined();
  expect((await act('ann', 'bob', 'ask')).body.tie).toBe('asked');
  await set(false);
  await a.remove('bob');
  expect(await count(a.app.store, 'friends_closed')).toBe(0);
});

it('is only for accounts, and asking needs the terms', async () => {
  expect((await a.as(null)('/friends')).status).toBe(401);
  const x = await t.open();
  const res = await fetch(`${a.url}/api/tables/${x.id}/guest`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ name: 'Gus', terms: TERMS_VERSION }),
  });
  a.cookies.gus = cookieFrom(res, 'session')!;
  expect((await a.as('gus')('/friends')).status).toBe(403);
  expect((await act('gus', 'ann', 'ask')).status).toBe(403);
  expect((await find('bob', 'Gus')).status).toBe(404);
  expect((await a.as('ann')('/friends/recent')).body).toEqual([]);

  const p = await signIn(a, 'dee', { terms: false });
  a.cookies.dee = p.cookie;
  a.ids.dee = p.id;
  await act('ann', 'dee', 'ask');
  expect(await ties('dee')).toEqual(['Ann asking']);
  expect((await find('dee', 'Bob')).status).toBe(200);
  expect((await act('dee', 'ann', 'accept')).body.code).toBe('terms');
  expect((await act('dee', 'ann', 'remove')).status).toBe(200);
});

it('ends everything between two players when one blocks the other', async () => {
  await befriend('ann', 'bob');
  await act('cy', 'ann', 'ask');
  await block('ann', 'bob');
  await block('ann', 'cy');
  expect(await rows()).toBe(0);
  expect((await act('bob', 'ann', 'ask')).status).toBe(404);
  expect((await find('bob', 'Ann')).status).toBe(404);
  expect((await find('ann', 'Bob')).status).toBe(404);
  await block('ann', 'bob', false);
  expect(await ties('ann')).toEqual([]);
});

it('honors a block of an anonymous author once it takes effect', async () => {
  await befriend('ann', 'bob');
  await a.app.store.run(
    'INSERT INTO mod_blocks (viewer, player, at, alias, veil) VALUES (?, ?, ?, ?, ?)',
    a.ids.ann,
    a.ids.bob,
    Date.now(),
    '~x',
    Date.now() + 60_000,
  );
  expect(await ties('bob')).toEqual(['Ann friends']);
  await a.app.store.run('UPDATE mod_blocks SET veil = 1');
  expect(await ties('bob')).toEqual([]);
  expect((await act('bob', 'ann', 'ask')).status).toBe(404);
  await block('ann', 'bob', false);
  expect(await rows()).toBe(0);
});

it('keeps friendships out of sight while a player is hidden', async () => {
  await befriend('ann', 'bob');
  await act('cy', 'bob', 'ask');
  const players = a.app.services.get(PLAYERS);
  await players.setHidden(a.ids.bob, true);
  expect(await ties('ann')).toEqual([]);
  expect(await rows()).toBe(1);
  expect((await act('cy', 'bob', 'ask')).status).toBe(404);
  expect((await act('bob', 'cy', 'ask')).status).toBe(403);
  await players.setHidden(a.ids.bob, false);
  expect(await ties('ann')).toEqual(['Bob friends']);
});

it('goes with a deleted account', async () => {
  await befriend('ann', 'bob');
  await act('cy', 'bob', 'ask');
  await probe.drain(a.ids.bob);
  expect(await rows()).toBe(0);
  await befriend('ann', 'bob');
  await act('cy', 'bob', 'ask');
  await a.remove('bob');
  expect(await rows()).toBe(0);
});

it('bounds requests and friends', async () => {
  L.sent = 1;
  L.received = 1;
  L.declined = 1;
  await act('ann', 'bob', 'ask');
  expect((await act('ann', 'cy', 'ask')).status).toBe(409);
  expect((await act('cy', 'bob', 'ask')).status).toBe(409);
  await act('bob', 'ann', 'remove');
  await a.app.store.run('UPDATE friendships SET at = at - 1000');
  await act('cy', 'bob', 'ask');
  await act('bob', 'cy', 'remove');
  expect(await rows()).toBe(1);
  await insertRows(
    a.app.store,
    'friendships',
    Array.from({ length: FRIENDS_MAX }, (_, i) => ({
      pair: `p${i}`,
      sender: a.ids.maker,
      recipient: `x${i}`,
      state: 'friends',
      at: 1,
    })),
  );
  expect((await act('maker', 'ann', 'ask')).status).toBe(409);
  expect((await act('bob', 'maker', 'ask')).status).toBe(409);
  await a.app.store.run("DELETE FROM friendships WHERE pair = 'p0'");
  await act('bob', 'maker', 'ask');
  await insertRows(a.app.store, 'friendships', [
    { pair: 'more', sender: a.ids.maker, recipient: 'y', state: 'friends', at: 1 },
  ]);
  expect((await act('maker', 'bob', 'accept')).status).toBe(409);
});

it('invites friends who never played together, each to a table of their own', async () => {
  await befriend('ann', 'bob');
  await befriend('ann', 'cy');
  const x = await t.open('ann', { with: a.ids.bob });
  expect((await a.as('ann')(`/tables/${x.id}/partners`)).body).toContainEqual({
    id: a.ids.bob,
    name: 'Bob',
    invited: false,
    friend: true,
  });
  expect((await t.act('ann', x, 'invite', { player: a.ids.bob })).status).toBe(200);
  expect((await t.open('ann', { with: a.ids.bob })).id).toBe(x.id);
  const y = await t.open('ann', { with: a.ids.cy, players: 2 });
  expect(y.id).not.toBe(x.id);
  await t.act('ann', y, 'invite', { player: a.ids.cy });
  expect((await t.open('ann', { with: a.ids.cy, players: 2 })).id).toBe(y.id);
  expect((await t.open('ann', { with: a.ids.bob, players: 2 })).id).not.toBe(y.id);
  await act('bob', 'ann', 'remove');
  expect((await a.as('bob')('/table-invites')).body).toEqual([]);
  expect((await a.as('cy')('/table-invites')).body).toHaveLength(1);
});

it('invites a friend again after they declined or the invitation expired', async () => {
  await befriend('ann', 'bob');
  const inbox = async () => (await a.as('bob')('/table-invites')).body;
  for (const o of [{ pace: 'live' }, { players: 2 }]) {
    const invite = async () => {
      const x = await t.open('ann', { ...o, with: a.ids.bob });
      expect((await t.act('ann', x, 'invite', { player: a.ids.bob })).status).toBe(200);
      expect(await inbox()).toHaveLength(1);
      return x;
    };
    const x = await invite();
    await a.as('bob')(`/table-invites/${x.id}/decline`, {});
    expect(await inbox()).toEqual([]);
    expect((await invite()).id).toBe(x.id);
    await a.app.store.run('UPDATE table_invites SET at = 0');
    expect(await inbox()).toEqual([]);
    expect((await invite()).id).toBe(x.id);
    await t.act('ann', x, 'leave');
  }
});

it('notifies about requests and acceptances once', async () => {
  await a.as('ann')('/notifications', { endpoint: 'ann' });
  await a.as('bob')('/notifications', { endpoint: 'bob' });
  await act('ann', 'bob', 'ask');
  const [asked] = await heard();
  expect(asked).toMatchObject({
    to: 'bob',
    kind: 'friend',
    title: 'Ann sent you a friend request',
  });
  expect(new URL(asked.url).pathname).toBe('/friends');
  expect(apnsMessage(asked).zolvery).toEqual({ kind: 'friend', path: '/friends' });
  await act('ann', 'bob', 'remove');
  await act('ann', 'bob', 'ask');
  expect(await heard()).toEqual([]);
  await act('bob', 'ann', 'accept');
  expect((await heard()).map((g) => `${g.to}: ${g.title}`)).toEqual([
    'ann: Bob accepted your friend request',
  ]);
  // News that no longer holds stays unsent.
  BUDGET.notifications.waitMs = 100;
  await act('cy', 'bob', 'ask');
  await block('bob', 'cy');
  expect(await heard()).toEqual([]);
});

/** Asks as `who` from another client. */
const from = (client: string, who: string, path: string, body?: unknown, agent = 'test') =>
  a.call(`/api${path}`, body, {
    cookie: a.cookies[who],
    [CLIENT_HEADER]: client,
    'user-agent': agent,
  });
/** Gives `who` another device, signed in apart. */
async function device(who: string, name: string, client: string, transport = 'web') {
  a.app.services.get(NOTIFICATIONS).transport('apns') ??
    a.app.services.get(NOTIFICATIONS).carry('apns', {
      accept: (o) => ({ endpoint: String(o.endpoint), keys: '' }),
      send: async (d, alert) => {
        got.push({ ...alert, to: d.endpoint });
        return 'sent';
      },
    });
  a.cookies[name] = (await signIn(a, who)).cookie;
  expect((await from(client, name, '/notifications', { endpoint: name, transport })).status).toBe(
    200,
  );
}

it('stays on the website while the apps go without', async () => {
  await befriend('ann', 'bob');
  const x = await t.open();
  for (const [client, agent] of [
    ['ios/1.1', 'test'],
    ['android', 'test'],
    ['other', 'test'],
    ['web', 'Zolvery/1.1 ZolveryApp/2'],
  ]) {
    const ask = (path: string, body?: unknown) => from(client, 'ann', path, body, agent);
    expect((await ask('/session')).body.flags ?? []).not.toContain(FRIENDS_FLAG);
    expect((await ask('/friends')).status).toBe(404);
    expect((await ask('/friends/recent')).status).toBe(404);
    expect((await ask('/friends/find', { who: 'Cy' })).status).toBe(404);
    expect((await ask(`/friends/${a.ids.cy}/ask`, {})).status).toBe(404);
    expect((await ask(`/friends/${a.ids.bob}/remove`, {})).status).toBe(404);
    expect((await ask(`/tables/${x.id}/partners`)).body).toEqual([]);
    expect((await ask(`/tables/${x.id}/invite`, { player: a.ids.bob })).status).toBe(404);
    expect((await ask('/privacy')).body).toMatchObject({ friends: true, friendsOnWeb: true });
  }
  expect(await ties('ann')).toEqual(['Bob friends']);
  expect((await t.act('ann', x, 'invite', { player: a.ids.bob })).status).toBe(200);
  // A table meant for a friend is an ordinary one in the apps.
  const again = { game: 'rally', pace: 'unhurried', with: a.ids.cy };
  expect((await from('android', 'ann', '/tables', again)).body.id).toBe(x.id);

  flags.onAt(FRIENDS_FLAG, 'web', 'ios@1.2');
  expect((await from('ios/1.2', 'ann', '/friends')).status).toBe(200);
  expect((await from('ios/1.1', 'ann', '/friends')).status).toBe(404);
  expect((await from('ios/1.2', 'ann', `/tables/${x.id}/partners`)).body).toHaveLength(1);
  expect((await a.as(null)('/privacy')).body.friendsOnWeb).toBeUndefined();
});

it('notifies only devices where friends lists are offered', async () => {
  await device('bob', 'browser', 'web');
  await device('bob', 'phone', 'ios/1.2', 'apns');
  await device('bob', 'chrome', 'android');
  await device('bob', 'older', 'other');
  // Chrome shares a device with the Android app, and an older device is learned later.
  await from('web', 'chrome', '/notifications');
  await from('web', 'chrome', '/notifications', { endpoint: 'chrome' });
  await from('web', 'older', '/notifications');
  await act('ann', 'bob', 'ask');
  const first = await heard();
  expect(first.map((g) => g.to).sort()).toEqual(['browser', 'older']);
  expect(first[0].webOnly).toBe(true);

  flags.onAt(FRIENDS_FLAG, 'web', 'ios@1.2');
  await act('cy', 'bob', 'ask');
  const next = await heard();
  expect(next.map((g) => g.to).sort()).toEqual(['browser', 'older', 'phone']);
  expect(next[0].webOnly).toBeUndefined();
});

it('reaches internal builds of the apps and leaves store builds out', async () => {
  const inside = 'Zolvery/1.1 ZolveryApp/2 ZolveryChannel/internal';
  flags.onAt(FRIENDS_FLAG, 'web', 'ios-internal', 'android-internal');
  expect((await from('ios-internal/1.1', 'ann', '/friends', undefined, inside)).status).toBe(200);
  expect((await from('android-internal', 'ann', '/friends')).status).toBe(200);
  expect(
    (await from('ios/1.1', 'ann', '/friends', undefined, 'Zolvery/1.1 ZolveryApp/2')).status,
  ).toBe(404);
  expect((await from('android', 'ann', '/friends')).status).toBe(404);
  for (const c of ['web', 'android', 'ios/1.1'])
    expect((await from(c, 'ann', '/privacy')).body.friendsOnWeb).toBe(true);
  expect((await from('android-internal', 'ann', '/privacy')).body).toMatchObject({ friends: true });
  expect((await from('android-internal', 'ann', '/privacy')).body.friendsOnWeb).toBeUndefined();

  await device('bob', 'browser', 'web');
  await device('bob', 'phone', 'ios/1.1', 'apns');
  await device('bob', 'chrome', 'android');
  await device('bob', 'store', 'android');
  await from('ios-internal/1.1', 'phone', '/notifications', undefined, inside);
  await from('android-internal', 'chrome', '/notifications');
  await act('ann', 'bob', 'ask');
  const first = await heard();
  expect(first.map((g) => g.to).sort()).toEqual(['browser', 'chrome', 'phone']);
  expect(first.filter((g) => g.webOnly).map((g) => g.to)).toEqual(['browser']);

  // A device that moved to a store build stops hearing.
  await from('android', 'chrome', '/notifications');
  await act('cy', 'bob', 'ask');
  expect((await heard()).map((g) => g.to).sort()).toEqual(['browser', 'phone']);
});
