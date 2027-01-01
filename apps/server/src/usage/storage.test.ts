import { afterEach, expect, it } from 'vitest';
import { defineGame } from 'zolvery/guest';
import type { GameDetail } from 'zolvery/platform';
import { addDays, directRules, platformDay } from 'zolvery/runtime';
import { auth, signIn } from '../auth/testing';
import boards from '../boards';
import { BUDGET } from '../core/config';
import { insertRows } from '../core/store';
import { testServer } from '../core/testing';
import matches from '../matches';
import { drainsOf, fakeListings, fakePublishing } from '../publish/testing';
import stats from '../stats';
import { usageFeature } from '.';
import { USAGE } from './service';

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

const MANY = BUDGET.db.batchRows * 2 + 7;
const today = platformDay();
const range = (n: number) => Array.from({ length: n }, (_, i) => i);

let s: Awaited<ReturnType<typeof testServer>> | undefined;
afterEach(async () => {
  await s?.close();
  s = undefined;
});

async function start(o: { listed?: () => number | null; page?: number } = {}) {
  const games: GameDetail[] = ['one', 'two', 'three'].map((slug, i) => ({
    slug,
    version: String(i).repeat(32),
    author: 'Maker',
    ownerId: 'maker',
    icon: null,
    manifest,
    frame: '/f',
    rules: '/r',
    guide: null,
  }));
  const pub = fakePublishing();
  const drains = drainsOf();
  const listings = fakeListings(async () => o.listed?.() ?? null);
  const sent: string[] = [];
  s = await testServer(
    [
      auth,
      drains.feature,
      boards,
      matches,
      pub.feature,
      listings.feature,
      stats,
      usageFeature({ page: o.page }),
    ],
    {
      catalog: {
        list: async () => games,
        get: async (slug) => games.find((g) => g.slug === slug) ?? null,
        rules: async () => null,
        frame: async () => null,
        icon: async () => null,
      },
      db: { queue: false, onQuery: (q) => void sent.push(q) },
    },
  );
  const { store } = s.app;
  const count = async (table: string, where = '1 = 1') =>
    (await store.get<{ n: number }>(`SELECT count(*) AS n FROM ${table} WHERE ${where}`))!.n;
  const played = (game: string, players: string[], day = today, at = 10) =>
    insertRows(
      store,
      'usage_days',
      players.map((player) => ({ game, player, day, served: 1, testing: 0, at })),
    );
  const rated = async (game: string, players: string[], at = 10) => {
    await insertRows(
      store,
      'usage_ratings',
      players.map((player) => ({ game, player, up: 1, at })),
    );
    await insertRows(
      store,
      'usage_asked',
      players.map((player) => ({ game, player, at })),
    );
  };
  return {
    s,
    store,
    pub,
    drains,
    listings,
    sent,
    count,
    played,
    rated,
    svc: s.app.services.get(USAGE),
  };
}
const crowd = range(MANY).map((i) => `p${i}`);

it('clears expired and outdated play in batches', async () => {
  let listed: number | null = null;
  const t = await start({ listed: () => listed });
  await t.played('one', crowd, addDays(today, -200));
  await t.played('two', crowd);
  await t.rated('two', crowd);
  await t.played('three', ['kept'], today, 100);
  listed = 50;
  await t.svc.recompute();
  expect(await t.count('usage_days')).toBe(1);
  expect(await t.count('usage_ratings')).toBe(0);
  expect(await t.count('usage_asked')).toBe(0);
});

it('clears the play of relisted and retired games beyond one transaction', async () => {
  let listed: number | null = null;
  const t = await start({ listed: () => listed });
  const lots = range(BUDGET.db.txRows + 10).map((i) => `p${i}`);
  await t.played('one', lots);
  await t.rated('one', crowd);
  await t.store.run(
    "INSERT INTO usage_days (game, player, day, served, testing, at) VALUES ('one', 'tester', ?, 1, 1, 10)",
    today,
  );
  listed = 50;
  await t.store.tx(() => t.listings.change('one', true));
  expect(await t.count('usage_days')).toBe(1);
  expect(await t.count('usage_ratings')).toBe(0);
  expect(await t.count('usage_asked')).toBe(0);
  expect(await t.svc.since('one')).toBe(50);

  await t.played('two', lots, today, 100);
  await t.rated('two', crowd, 100);
  await t.store.tx(() => t.pub.retire('two'));
  expect(await t.count('usage_days', "game = 'two'")).toBe(0);
  expect(await t.count('usage_ratings')).toBe(0);
  expect(await t.count('usage_asked')).toBe(0);
  listed = null;
  expect(await t.svc.since('two')).toBeNull();
});

it("removes a player's rows in stages", async () => {
  const t = await start();
  const lots = range(BUDGET.db.txRows + 10).map((i) => `g${i}`);
  await insertRows(
    t.store,
    'usage_days',
    lots.map((game) => ({ game, player: 'ann', day: today, served: 1, at: 1 })),
  );
  await insertRows(
    t.store,
    'usage_ratings',
    lots.map((game) => ({ game, player: 'ann', up: 1, at: 1 })),
  );
  await insertRows(
    t.store,
    'usage_asked',
    lots.map((game) => ({ game, player: 'ann', at: 1 })),
  );
  await t.played('one', ['bob']);
  await t.drains.drain('ann');
  await t.drains.drain('ann');
  expect(await t.count('usage_days')).toBe(1);
  expect(await t.count('usage_ratings')).toBe(0);
  expect(await t.count('usage_asked')).toBe(0);
});

it('reads every row across pages', async () => {
  const t = await start({ page: 4 });
  const ids = range(30).map((i) => `x${i}`);
  await insertRows(
    t.store,
    'players',
    ids.map((id) => ({ id, subject: id, email: '', name: id, name_key: id, created: 0 })),
  );
  await t.played('one', ids);
  await t.played('two', ids, addDays(today, -1));
  await t.played('three', ids.slice(0, 5), addDays(today, -2));
  t.sent.length = 0;
  await t.svc.recompute();
  expect(t.sent.filter((q) => q.includes('(day, game, player) <')).length).toBeGreaterThan(10);
  // A spike of 30 shows only when every page was read.
  expect(
    await t.store.all('SELECT game, surge FROM usage_games WHERE held IS NOT NULL ORDER BY game'),
  ).toEqual([
    { game: 'one', surge: 30 },
    { game: 'two', surge: 30 },
  ]);
  const near = await t.svc.together(5, 5);
  expect(near.get('one')!.sort()).toEqual(['three', 'two']);
  expect(near.get('three')!.sort()).toEqual(['one', 'two']);
  expect((await t.svc.together(30, 5)).get('one')).toEqual(['two']);
});

it('holds the daily caps under concurrent calls', async () => {
  const t = await start();
  const ann = await signIn(t.s, 'ann');
  const act = (slug: string, kind: string) =>
    t.s.call(`/api/games/${slug}/activity`, { kind }, ann.headers);
  await insertRows(
    t.store,
    'usage_days',
    range(BUDGET.usage.gamesPerDay - 1).map((i) => ({
      game: `g${i}`,
      player: ann.id,
      day: today,
      served: 0,
      at: Date.now(),
    })),
  );
  const slugs = ['one', 'two', 'three'];
  for (const g of slugs) await act(g, 'start');
  await Promise.all(slugs.map((g) => act(g, 'finish')));
  expect(await t.count('usage_days')).toBe(BUDGET.usage.gamesPerDay);
  // A game already counted still updates at the cap.
  await t.store.run('DELETE FROM usage_days WHERE game IN (?)', slugs);
  await t.store.run("UPDATE usage_days SET game = 'one', served = 1, at = 5 WHERE game = 'g0'");
  await act('one', 'start');
  await act('one', 'finish');
  expect(await t.count('usage_days', "game = 'one' AND served = 1 AND at > 5")).toBe(1);

  await t.store.run('DELETE FROM usage_days');
  for (const g of slugs) await t.played(g, [ann.id], today, Date.now());
  const asked = await Promise.all(
    slugs.map((g) => t.s.call(`/api/games/${g}/rating/ask`, {}, ann.headers)),
  );
  expect(asked.filter((r) => r.body.ask)).toHaveLength(1);
});
