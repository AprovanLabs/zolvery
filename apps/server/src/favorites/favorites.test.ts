import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, expect, it } from 'vitest';
import { defineGame } from 'zolvery/guest';
import {
  type Actor,
  can,
  currentSlugs,
  FAVORITES_MAX,
  formerSlugs,
  type GameDetail,
  GUEST,
  readListing,
} from 'zolvery/platform';
import { auth, signIn } from '../auth/testing';
import { BUDGET } from '../core/config';
import { insertRows } from '../core/store';
import { testServer } from '../core/testing';
import { arena } from '../matches/testing';
import { fakeListings, fakePublishing } from '../publish/testing';
import favorites from '.';

const game = defineGame({
  name: 'Quick',
  setup: () => ({ done: false }),
  moves: {
    win(s) {
      s.done = true;
    },
  },
  end: (s) => (s.done ? { winners: [0] } : null),
});

let s: Awaited<ReturnType<typeof arena>> | undefined;
afterEach(async () => {
  await s?.close();
  s = undefined;
});

async function start() {
  const pub = fakePublishing();
  s = await arena(
    { one: game, two: game, three: game },
    ['ann', 'bo'],
    [pub.feature, fakeListings(async () => 1).feature, favorites],
  );
  const server = s;
  const as = (who: string) => {
    const call = server.as(who);
    const account = server.ids[who];
    return {
      list: async () => (await call('/favorites')).body.games as string[],
      set: (slug: string, on = true) => call(`/favorites/${slug}`, { account, on }),
      adopt: (games: unknown) => call('/favorites', { account, games }),
    };
  };
  const detail = async (slug: string) => (await server.app.catalog.get(slug))!;
  return { s: server, pub, ann: as('ann'), bo: as('bo'), detail };
}

it('keeps each account’s favorites, newest first, across devices', async () => {
  const { s, ann, bo } = await start();
  expect(await ann.list()).toEqual([]);
  expect((await ann.set('one')).body).toEqual({ account: s.ids.ann, games: ['one'] });
  await ann.set('two');
  await ann.set('one');
  const phone = await signIn(s, 'ann');
  expect((await s.call('/api/favorites', undefined, phone.headers)).body.games).toEqual([
    'two',
    'one',
  ]);
  expect(await bo.list()).toEqual([]);
  expect((await ann.set('two', false)).body.games).toEqual(['one']);
  expect((await ann.set('two', false)).body.games).toEqual(['one']);
});

it('refuses visitors, guests, other accounts, and malformed changes', async () => {
  const { s, ann } = await start();
  expect((await s.as(null)('/favorites')).status).toBe(401);
  expect((await s.as(null)('/favorites/one', { account: 'x', on: true })).status).toBe(401);
  const member: Actor = { id: 'a', name: 'A', maker: false, moderator: false };
  expect(can(member, 'game.favorite')).toBe(true);
  expect(can(GUEST, 'game.favorite')).toBe(false);
  expect(can({ ...member, guest: { until: 1 } }, 'game.favorite')).toBe(false);
  expect(can(member, 'game.favorite', { private: true, invited: true })).toBe(false);

  const call = s.as('ann');
  expect((await call('/favorites/one', { account: s.ids.bo, on: true })).status).toBe(409);
  expect((await call('/favorites/one', { account: s.ids.ann, on: 'yes' })).status).toBe(400);
  expect((await call('/favorites/one', [])).status).toBe(400);
  expect((await ann.set('nope')).status).toBe(404);
  expect((await ann.adopt('one')).status).toBe(400);
  expect((await ann.adopt(Array(FAVORITES_MAX + 1).fill('one'))).status).toBe(400);
});

it('adopts favorites from a device and skips those that are gone', async () => {
  const { ann } = await start();
  await ann.set('three');
  const got = await ann.adopt(['two', 'gone', 7, 'one', 'three', 'two']);
  expect(got.body.games).toEqual(['two', 'one', 'three']);
  expect((await ann.adopt(['two', 'one'])).body.games).toEqual(['two', 'one', 'three']);
});

it('follows renamed games and lets go of removed ones', async () => {
  const { s, pub, ann, detail } = await start();
  await ann.set('one');
  await ann.set('two');
  const one = await detail('one');
  one.manifest = { ...one.manifest, name: 'Renamed' };
  expect(await ann.list()).toEqual(['two', 'one']);

  // Hidden and unlisted games step aside until they return.
  one.hidden = true;
  expect(await ann.list()).toEqual(['two']);
  expect((await ann.set('one')).status).toBe(404);
  delete one.hidden;
  one.private = true;
  expect(await ann.list()).toEqual(['two']);
  expect((await ann.set('one')).status).toBe(403);
  delete one.private;
  expect(await ann.list()).toEqual(['two', 'one']);

  s.unpublish('two');
  await pub.retire('two');
  expect(await ann.list()).toEqual(['one']);
  expect(await s.app.store.all('SELECT game FROM favorites')).toEqual([{ game: 'one' }]);

  await s.remove('ann');
  expect(await s.app.store.all('SELECT * FROM favorites')).toEqual([]);
});

it('bounds how many favorites and changes one account has', async () => {
  const { s, ann } = await start();
  const fill = s.app.store;
  for (let i = 0; i < FAVORITES_MAX; i++)
    await fill.run('INSERT INTO favorites (player, game) VALUES (?, ?)', s.ids.ann, `old-${i}`);
  // Games out of reach make room.
  expect((await ann.set('one')).body.games).toEqual(['one']);
  expect(await fill.get('SELECT COUNT(*) AS n FROM favorites')).toEqual({ n: FAVORITES_MAX });

  await fill.run('DELETE FROM favorites');
  for (let i = 0; i < FAVORITES_MAX; i++) {
    await s.publish(`g${i}`, game);
    await fill.run('INSERT INTO favorites (player, game) VALUES (?, ?)', s.ids.ann, `g${i}`);
  }
  const full = await ann.set('one');
  expect(full.status).toBe(409);
  expect(full.body.error).toMatch(/Remove one/);
  expect((await ann.set('g0')).status).toBe(200);
  expect((await ann.adopt(['one'])).body.games).toHaveLength(FAVORITES_MAX);

  let status = 200;
  for (let i = 0; i <= BUDGET.favorites.perMinute && status === 200; i++)
    status = (await ann.set('g0', false)).status;
  expect(status).toBe(429);
});

it('moves favorites to the new slug of a renamed first-party game', async () => {
  expect(readListing('{"formerly":["old-name","old-name"]}').formerly).toEqual(['old-name']);
  expect(() => readListing('{"formerly":["No Good"]}')).toThrow(/formerly/);
  expect(() => readListing('{"formerly":"old"}')).toThrow(/formerly/);
  const former = formerSlugs([{ slug: 'new', formerly: ['old', 'live'] }, { slug: 'live' }]);
  expect(currentSlugs(['old', 'live', 'new'], former)).toEqual(['new', 'live']);

  const dataDir = await mkdtemp(join(tmpdir(), 'zolvery-fav-'));
  const serve = (g: Partial<GameDetail>) => {
    const d = { version: 'v', author: 'Zolvery', ownerId: null, icon: null, ...g } as GameDetail;
    return testServer([auth, favorites], {
      dataDir,
      catalog: {
        list: async () => [d],
        get: async (slug) => (slug === d.slug ? d : null),
        rules: async () => null,
        frame: async () => null,
        icon: async () => null,
      },
    });
  };
  let t = await serve({ slug: 'before' });
  try {
    const { id, headers } = await signIn(t, 'ann');
    await t.call('/api/favorites/before', { account: id, on: true }, headers);
    // Another account already keeps the game under its new slug.
    const bob = await signIn(t, 'bob');
    for (const slug of ['before', 'after'])
      await t.app.store.run('INSERT INTO favorites (player, game) VALUES (?, ?)', bob.id, slug);
    await t.close();
    t = await serve({ slug: 'after', formerly: ['before'] });
    expect((await t.call('/api/favorites', undefined, headers)).body.games).toEqual(['after']);
    expect(await t.app.store.all('SELECT game FROM favorites')).toEqual([
      { game: 'after' },
      { game: 'after' },
    ]);
    const off = await t.call('/api/favorites/before', { account: id, on: false }, headers);
    expect(off.body.games).toEqual([]);
    const again = await t.call('/api/favorites', { account: id, games: ['before'] }, headers);
    expect(again.body.games).toEqual(['after']);
  } finally {
    await t.close();
    await rm(dataDir, { recursive: true, force: true });
  }
});

function catalogOf(...games: Partial<GameDetail>[]) {
  const all = games.map(
    (g) => ({ version: 'v', author: 'Zolvery', ownerId: null, icon: null, ...g }) as GameDetail,
  );
  return {
    list: async () => all,
    get: async (slug: string) => all.find((g) => g.slug === slug) ?? null,
    rules: async () => null,
    frame: async () => null,
    icon: async () => null,
  };
}
const rows = (n: number, game: string) =>
  Array.from({ length: n }, (_, i) => ({ player: `p${i}`, game }));

it('moves and clears many favorites in batches, resuming after a restart', async () => {
  const dataDir = await mkdtemp(join(tmpdir(), 'zolvery-fav-'));
  const batch = BUDGET.db.batchRows;
  BUDGET.db.batchRows = 4;
  let sent: string[] = [];
  let pub = fakePublishing();
  const serve = (...games: Partial<GameDetail>[]) => {
    pub = fakePublishing();
    return testServer([auth, pub.feature, favorites], {
      dataDir,
      catalog: catalogOf(...games),
      db: { onQuery: (q) => void sent.push(q) },
    });
  };
  let t = await serve({ slug: 'before' });
  const count = async () =>
    (await t.app.store.get<{ n: number }>('SELECT count(*) AS n FROM favorites'))!.n;
  const deletes = () => sent.filter((q) => q.startsWith('DELETE FROM favorites WHERE seq')).length;
  try {
    await insertRows(t.app.store, 'favorites', [...rows(10, 'before'), ...rows(3, 'after')]);
    await t.close();
    sent = [];
    t = await serve({ slug: 'after', formerly: ['before'] });
    expect(await t.app.store.all('SELECT DISTINCT game FROM favorites')).toEqual([
      { game: 'after' },
    ]);
    expect(await count()).toBe(10);
    expect(sent.filter((q) => q.includes('UPDATE favorites')).length).toBeGreaterThan(2);

    sent = [];
    await t.app.store.tx(() => pub.retire('after'));
    expect(await count()).toBe(0);
    expect(deletes()).toBeGreaterThan(2);
    expect(await t.app.store.all('SELECT * FROM favorites_retired')).toEqual([]);

    // As if the server stopped right after the game was deleted.
    await insertRows(t.app.store, 'favorites', rows(10, 'gone'));
    await t.app.store.run("INSERT INTO favorites_retired (game) VALUES ('gone')");
    await t.close();
    t = await serve({ slug: 'after' });
    expect(await count()).toBe(0);
  } finally {
    BUDGET.db.batchRows = batch;
    await t.close();
    await rm(dataDir, { recursive: true, force: true });
  }
});

it('holds the limit when changes arrive together', async () => {
  const full = Array.from({ length: FAVORITES_MAX - 1 }, (_, i) => `g${i}`);
  const more = ['one', 'two', 'three'];
  const t = await testServer([auth, favorites], {
    catalog: catalogOf(...[...full, ...more].map((slug) => ({ slug }))),
    db: { queue: false },
  });
  try {
    const { id, headers } = await signIn(t, 'ann');
    await insertRows(
      t.app.store,
      'favorites',
      full.map((game) => ({ player: id, game })),
    );
    const got = await Promise.all(
      more.map((slug) => t.call(`/api/favorites/${slug}`, { account: id, on: true }, headers)),
    );
    expect(got.map((r) => r.status).sort()).toEqual([200, 409, 409]);
  } finally {
    await t.close();
  }
});
