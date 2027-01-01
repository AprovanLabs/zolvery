import { afterEach, expect, it, vi } from 'vitest';
import { defineGame } from 'zolvery/guest';
import { REVIEW_LIMITS } from 'zolvery/platform';
import { addDays, directRules, platformDay } from 'zolvery/runtime';
import { auth, signIn } from '../auth/testing';
import boards from '../boards';
import { ACCESS, type Feature } from '../core/app';
import type { Catalog } from '../core/catalog';
import { BUDGET } from '../core/config';
import type { StoreOptions } from '../core/db/store';
import { insertRows, StoreError } from '../core/store';
import { testServer } from '../core/testing';
import discovery from '../discovery';
import { DISCOVERY } from '../discovery/service';
import matches from '../matches';
import { MATCHES } from '../matches/service';
import publish from '../publish';
import { LISTINGS, PUBLISHING } from '../publish/service';
import { PASSED, seedGame } from '../publish/testing';
import stats from '../stats';
import usage from '../usage';
import { USAGE } from '../usage/service';
import review from '.';

// Without the queue in memory, only guards keep overlapping calls apart.
vi.mock('../core/shared', async (real) => ({
  ...(await real<typeof import('../core/shared')>()),
  serializer: () => (_: string, work: () => Promise<unknown>) => work(),
}));

const game = defineGame({
  name: 'Quick',
  description: 'Win.',
  setup: () => ({ done: false }),
  moves: {
    win(s) {
      s.done = true;
    },
  },
  end: (s) => (s.done ? { winners: [0] } : null),
});
const manifest = await directRules(game).call('describe', {});
const house = {
  slug: 'house',
  version: 'f'.repeat(32),
  author: 'Zolvery',
  ownerId: null,
  icon: null,
  manifest,
  frame: `/f/${'f'.repeat(32)}`,
  rules: '/rules.js',
  guide: null,
};
const catalog: Catalog = {
  list: async () => [house],
  get: async (slug) => (slug === 'house' ? house : null),
  rules: async () => null,
  frame: async () => null,
  icon: async () => null,
};

let s: Awaited<ReturnType<typeof testServer>> | undefined;
afterEach(async () => {
  await s?.close();
  s = undefined;
});

async function start(o: { db?: StoreOptions; review?: Feature; more?: Feature[] } = {}) {
  const sent: string[] = [];
  s = await testServer(
    [
      auth,
      boards,
      matches,
      publish,
      o.review ?? review,
      stats,
      usage,
      discovery,
      ...(o.more ?? []),
    ],
    { catalog, db: { onQuery: (q) => void sent.push(q), ...o.db } },
  );
  const ada = await signIn(s, 'ada', { name: 'Ada', maker: true });
  const { store, services } = s.app;
  return {
    s,
    sent,
    ada,
    store,
    listings: services.get(LISTINGS),
    publishing: services.get(PUBLISHING),
    seed: (slug: string, listed: number | null = null) =>
      seedGame(store, ada.id, slug, manifest, { listed }),
  };
}

/** Runs `work` in a transaction that then fails. */
const failing = (work: () => Promise<unknown>) =>
  expect(
    s!.app.store.tx(async () => {
      await work();
      throw new Error('Undone');
    }),
  ).rejects.toThrow('Undone');

/** Fails the first attempt with a conflict, so the transaction runs again. */
const once = () => {
  let left = true;
  return () => {
    if (!left) return;
    left = false;
    throw new StoreError('conflict', 'Again');
  };
};

it('lists the catalog in a constant number of statements', async () => {
  const { s, sent, seed, listings } = await start();
  const count = async () => {
    await s.call('/api/games');
    sent.length = 0;
    const r = await s.call('/api/games');
    expect(r.status).toBe(200);
    return { n: sent.length, games: r.body.length };
  };
  await seed('g0');
  await listings.approve('g0', 1);
  const few = await count();
  for (let i = 1; i < 12; i++) {
    await seed(`g${i}`);
    await listings.approve(`g${i}`, 1);
  }
  const many = await count();
  expect(many.games).toBe(13);
  expect(many.n).toBe(few.n);
  expect(many.n).toBeLessThanOrEqual(10);

  const version = (await s.app.catalog.get('g1'))!.version;
  await s.app.catalog.files!.urls(version);
  sent.length = 0;
  expect(await listings.listedAt('g1')).toBeGreaterThan(0);
  expect(await s.app.services.get(USAGE).since('house')).toBe(0);
  expect(await s.app.catalog.files!.urls(version)).toBeNull();
  expect(await s.app.catalog.files!.urls(house.version)).toBeNull();
  expect(sent).toEqual([]);
});

it('keeps caches in step with failed and retried changes', async () => {
  const { s, ada, store, listings, publishing, seed } = await start();
  const version = await seed('one');
  const usage = s.app.services.get(USAGE);
  const found = s.app.services.get(DISCOVERY);
  const state = async () => ({
    listed: (await listings.listedAt('one')) !== null,
    since: (await usage.since('one')) !== null,
    closed: !!(await s.app.catalog.files!.urls(version)),
    away: !!(await listings.withheld('one')),
    houseAway: !!(await s.app.catalog.files!.urls(house.version)),
    meta: (await s.app.catalog.get('one'))?.meta ?? null,
  });
  const before = await state();
  expect(before).toEqual({
    listed: false,
    since: false,
    closed: true,
    away: false,
    houseAway: false,
    meta: null,
  });

  const meta = { category: 'logic' };
  await s.call('/api/discovery/games/one', { meta }, ada.headers);
  await failing(async () => {
    await listings.approve('one', 1);
    await found.confirm('one', meta);
    await listings.setUnlisted('house', true);
    // The transaction itself sees its writes.
    expect(await listings.listedAt('one')).not.toBeNull();
    expect(await usage.since('one')).not.toBeNull();
    expect(await s.app.catalog.files!.urls(version)).toBeNull();
    expect(await listings.withheld('house')).not.toBeNull();
  });
  expect(await state()).toEqual(before);

  let retry = once();
  await store.tx(async () => {
    await listings.approve('one', 1);
    await found.confirm('one', meta);
    retry();
  });
  const listed = { ...before, listed: true, since: true, closed: false, meta };
  expect(await state()).toEqual(listed);

  await failing(async () => {
    await listings.setUnlisted('one', true);
    await listings.setUnlisted('house', true);
  });
  await failing(() => listings.unlist('one', true));
  expect(await state()).toEqual(listed);

  let broken = true;
  listings.onUnlist(async () => {
    if (broken) throw new Error('Broken');
  });
  await expect(listings.setUnlisted('house', true)).rejects.toThrow('Broken');
  expect(await state()).toEqual(listed);
  broken = false;

  retry = once();
  await store.tx(async () => {
    await listings.setUnlisted('one', true);
    await listings.setUnlisted('house', true);
    retry();
  });
  const away = { ...listed, closed: true, away: true, houseAway: true, meta: null };
  expect(await state()).toEqual(away);

  retry = once();
  await store.tx(async () => {
    await listings.unlist('one', true);
    retry();
  });
  expect(await state()).toEqual({ ...before, since: true, houseAway: true });

  let stop = true;
  publishing.onRetire(async () => {
    if (stop) throw new Error('Kept');
  });
  expect((await s.call('/api/maker/games/one/delete', {}, ada.headers)).status).toBe(500);
  expect(await state()).toEqual({ ...before, since: true, houseAway: true });
  stop = false;
  expect((await s.call('/api/maker/games/one/delete', {}, ada.headers)).status).toBe(200);
  expect(await state()).toEqual({ ...before, closed: false, houseAway: true });
});

it('holds the cap on unlisted games under concurrent calls', async () => {
  const { store, listings, seed } = await start({ db: { queue: false } });
  await insertRows(
    store,
    'unlisted_games',
    Array.from({ length: BUDGET.review.unlisted - 1 }, (_, i) => ({ slug: `x${i}`, at: 1 })),
  );
  const slugs = ['a', 'b', 'c'];
  for (const slug of slugs) await seed(slug, 5);
  const done = await Promise.allSettled(slugs.map((g) => listings.setUnlisted(g, true)));
  expect(done.filter((d) => d.status === 'fulfilled')).toHaveLength(1);
  expect(await listings.unlisted()).toHaveLength(BUDGET.review.unlisted);
});

it('holds the cap on invited players under concurrent calls', async () => {
  const { s, ada, store, seed, sent } = await start({ db: { queue: false } });
  await seed('one');
  await insertRows(
    store,
    'review_players',
    Array.from({ length: REVIEW_LIMITS.players - 1 }, (_, i) => ({
      game: 'one',
      player: `x${i}`,
      owner: ada.id,
      at: 1,
    })),
  );
  const { link } = (await s.call('/api/games/one/invites/link', { on: true }, ada.headers)).body;
  const people: (typeof ada)[] = [];
  for (const name of ['ann', 'bob', 'cat']) people.push(await signIn(s, name));
  const matches = s.app.services.get(MATCHES);
  matches.partners = async () => people.map((p) => p.id);
  const access = s.app.services.get(ACCESS);
  sent.length = 0;
  const got = await Promise.all([
    s.call(`/api/join/${link}`, {}, people[0].headers).then((r) => r.status === 200),
    s
      .call('/api/games/one/invites', { player: people[1].id }, ada.headers)
      .then((r) => r.status === 200),
    access.grant('one', ada.actor, people[2].id),
  ]);
  expect(got.filter(Boolean)).toHaveLength(1);
  expect(await access.players('one')).toHaveLength(REVIEW_LIMITS.players);
  expect(sent).toContain('guard');
});

it('holds the cap on open submissions under concurrent calls', async () => {
  const stubbed: Feature = {
    ...review,
    async setup(app) {
      const real = app.services.get(LISTINGS);
      real.prepare = async (id) => ({ report: PASSED, version: await real.version(id) });
      await review.setup(app);
    },
  };
  const { s, ada, store, seed, sent } = await start({ db: { queue: false }, review: stubbed });
  const slugs = ['a', 'b', 'c', 'd'];
  for (const slug of slugs) await seed(slug);
  const done = await Promise.all(
    slugs.map((g) => s.call(`/api/maker/games/${g}/submit`, { number: 1 }, ada.headers)),
  );
  expect(done.map((d) => d.status).sort()).toEqual([200, 200, 409, 409]);
  expect(await store.all("SELECT id FROM review_submissions WHERE status = 'open'")).toHaveLength(
    REVIEW_LIMITS.open,
  );
  expect(sent).toContain('guard');
});

it('holds the cap on held content and drops stale days game by game', async () => {
  const timers: (() => unknown)[] = [];
  const timed: Feature = {
    ...review,
    async setup(app) {
      const every = app.every;
      app.every = (_, fn) => void timers.push(fn);
      await review.setup(app);
      app.every = every;
    },
  };
  const { s, ada, store, seed } = await start({ db: { queue: false }, review: timed });
  await seed('one', 5);
  await seed('two', 5);
  const today = platformDay();
  const held = (game: string, n: number, from: number) =>
    insertRows(
      store,
      'review_held',
      Array.from({ length: n }, (_, i) => ({
        game,
        series: 'daily',
        key: addDays(today, from + i),
        content: '1',
        added: 1,
      })),
    );
  await held('one', REVIEW_LIMITS.days - 1, 1);
  const hold = s.app.services.get(MATCHES).content.held!;
  const g = (await s.app.catalog.get('one'))!;
  const done = await Promise.allSettled(
    [200, 201, 202].map((d) => hold.keep(ada.actor, g, addDays(today, d), 1)),
  );
  expect(done.filter((d) => d.status === 'fulfilled')).toHaveLength(1);
  expect(await hold.list('one', today, '9999-12-31')).toHaveLength(REVIEW_LIMITS.days);

  await held('one', 3, -10);
  await held('two', 3, -10);
  for (const t of timers) await t();
  expect(await store.all('SELECT key FROM review_held WHERE key < ?', today)).toEqual([]);
  expect(await hold.list('one', today, '9999-12-31')).toHaveLength(REVIEW_LIMITS.days);
});
