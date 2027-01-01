import { afterEach, expect, it } from 'vitest';
import { defineGame } from 'zolvery/guest';
import { directRules } from 'zolvery/runtime';
import { MIGRATIONS as AUTH } from '../auth/players';
import { auth, signIn } from '../auth/testing';
import boards from '../boards';
import { BUDGET } from '../core/config';
import { testStore } from '../core/db/teststore';
import { insertRows, openStore } from '../core/store';
import { testServer } from '../core/testing';
import matches from '../matches';
import publish from '.';
import { MIGRATIONS, makerDb } from './db';
import { memo } from './memo';
import { LISTINGS, PUBLISHING } from './service';
import { drainsOf, seedGame } from './testing';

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
const manifest = await directRules(game).call('describe', {});

let s: Awaited<ReturnType<typeof testServer>> | undefined;
afterEach(async () => {
  await s?.close();
  s = undefined;
});

async function start() {
  const drains = drainsOf();
  s = await testServer([auth, drains.feature, boards, matches, publish], {
    db: { queue: false },
  });
  const ada = await signIn(s, 'ada', { name: 'Ada', maker: true });
  const bob = await signIn(s, 'bob', { name: 'Bob', maker: true });
  return {
    ada,
    bob,
    drains,
    store: s.app.store,
    pub: s.app.services.get(PUBLISHING),
    listings: s.app.services.get(LISTINGS),
  };
}

const drafts = (owner: string, n: number, parent: string | null = null) =>
  Array.from({ length: n }, (_, i) => ({
    id: `${owner}-${parent}-${i}`,
    owner,
    name: 'd',
    files: '{}',
    digest: 'd',
    created: 0,
    updated: 0,
    parent_slug: parent,
    parent: parent && JSON.stringify({ slug: parent, name: 'P', author: '' }),
  }));

it('keeps the signing key when its table gets a primary key', async () => {
  const db = openStore(':memory:');
  await db.migrate('auth', AUTH);
  await db.migrate('publish', MIGRATIONS.slice(0, 5));
  const key = await makerDb(db).key();
  await db.migrate('publish', MIGRATIONS);
  expect(await makerDb(db).key()).toBe(key);
  await expect(db.run('INSERT INTO maker_key (key) VALUES (?)', key)).rejects.toThrow();
  await db.close();
});

it('holds the cap on games per maker under concurrent calls', async () => {
  const { ada, store, pub } = await start();
  await insertRows(store, 'maker_games', drafts(ada.id, 49));
  // Gives overlapping transactions time to read the same count.
  const get = store.get;
  store.get = async (sql, ...params) => {
    const row = await get(sql, ...params);
    if (sql.includes('COUNT(*)')) await new Promise((r) => setTimeout(r, 30));
    return row as never;
  };
  const done = await Promise.allSettled(
    [1, 2, 3].map((i) => pub.create(ada.actor, { 'game.tsx': `// ${i}` })),
  );
  expect(done.filter((d) => d.status === 'fulfilled')).toHaveLength(1);
  expect(await pub.games(ada.id)).toHaveLength(50);
});

it('finds used files across more than one statement', async () => {
  const { ada, store } = await start();
  await seedGame(store, ada.id, 'one', manifest);
  const asked = Array.from({ length: BUDGET.db.params / 4 + 10 }, (_, i) => `none${i}`);
  asked[0] = 'one-source';
  asked[asked.length - 1] = 'one-frame';
  expect([...(await makerDb(store).used(asked))].sort()).toEqual(['one-frame', 'one-source']);
});

it("removes a maker's games in stages", async () => {
  const { ada, bob, store, drains, pub, listings } = await start();
  for (const slug of ['one', 'two']) await seedGame(store, ada.id, slug, manifest, { listed: 5 });
  await insertRows(store, 'maker_games', drafts(ada.id, 2));
  await insertRows(store, 'maker_games', drafts(bob.id, BUDGET.db.batchRows + 5, 'one'));
  const retired: string[] = [];
  pub.onRetire(async (slug) => void retired.push(slug));
  expect(await listings.listedAt('one')).toBe(5);

  await drains.drain(ada.id);
  await drains.drain(ada.id);
  expect(await pub.games(ada.id)).toEqual([]);
  expect(new Set(retired)).toEqual(new Set(['one', 'two']));
  expect(await listings.listedAt('one')).toBeNull();
  expect(await store.all('SELECT slug FROM maker_retired ORDER BY slug')).toEqual([
    { slug: 'one' },
    { slug: 'two' },
  ]);
  expect(await store.all('SELECT id FROM maker_games WHERE parent_slug IS NOT NULL')).toEqual([]);
  expect((await pub.game(`${bob.id}-one-0`))!.parent).toMatchObject({ name: 'a removed game' });
});

it('never remembers a value read before a write committed', async () => {
  const db = await testStore();
  let value = 1;
  let release = () => {};
  let wait: Promise<void> | null = null;
  let reads = 0;
  const m = memo(
    db,
    10,
    async (keys) => {
      reads++;
      const v = value;
      await wait;
      return new Map(keys.map((k) => [k, v]));
    },
    0,
  );
  wait = new Promise((r) => {
    release = r;
  });
  const slow = m.get('a');
  value = 2;
  m.forget();
  wait = null;
  release();
  expect(await slow).toBe(1);
  expect(await m.get('a')).toBe(2);
  expect(await m.get('a')).toBe(2);
  expect(reads).toBe(2);
  await db.close();
});
