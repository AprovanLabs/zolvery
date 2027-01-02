import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { defineGame } from 'zolvery/guest';
import {
  type AppCatalog,
  type AppListing,
  type GameDetail,
  LISTING_FILE,
  readListing,
  resolvePreset,
  TERMS_VERSION,
} from 'zolvery/platform';
import { cookieFrom } from '../auth/testing';
import { builtCatalog } from '../core/catalog';
import { appleTeam } from '../core/jwt';
import { testServer } from '../core/testing';
import favorites from '../favorites';
import { MATCHES } from '../matches/service';
import { arena } from '../matches/testing';
import moderation from '../moderation';
import tables from '../tables';
import { rally } from '../tables/testing';
import mobile from '.';
import { appCatalog, RECENT } from './catalog';

const group = defineGame({
  ...rally,
  name: 'Group',
  seats: [2, 4],
  settings: { goal: { type: 'number', label: 'Goal', min: 1, max: 5, default: 2 } },
} as any);
const solo = defineGame({
  name: 'Solo',
  seats: 1,
  setup: () => ({ done: false }),
  moves: {
    go(s) {
      s.done = true;
    },
  },
  end: (s) => (s.done ? { winners: [0] } : null),
});

let a: Awaited<ReturnType<typeof arena>>;
const games: Record<string, GameDetail> = {};
const admit = (slug: string, app: AppListing, more: Partial<GameDetail> = {}) =>
  Object.assign(games[slug], { ownerId: null, app }, more);

beforeEach(async () => {
  a = await arena({}, ['ann', 'bo'], [tables, moderation, favorites, mobile]);
  for (const [slug, g] of Object.entries({ rally, group, solo, outside: rally, made: rally }))
    games[slug] = await a.publish(slug, g);
  admit('rally', { chat: { order: 2 } }, { meta: { category: 'board', length: 'quick' } });
  admit('group', { chat: { sizes: [2, 3], settings: { goal: 4 }, order: 1 } });
  admit('solo', {}, { featured: true, meta: { category: 'logic' } });
  games.outside.ownerId = null;
  games.made.app = { chat: {} };
});
afterEach(() => a.close());

const catalog = async (q = ''): Promise<AppCatalog> => (await a.as(null)(`/app/catalog${q}`)).body;
const slugs = (list: { slug: string }[]) => list.map((g) => g.slug);

it('lists admitted first-party games for the app', async () => {
  const c = await catalog();
  expect(c).toMatchObject({ v: 1, terms: TERMS_VERSION, pages: { turns: '/tables' } });
  expect(slugs(c.games)).toEqual(['solo', 'rally', 'group']);
  expect(c.categories).toEqual([
    { id: 'logic', name: 'Logic' },
    { id: 'board', name: 'Board' },
  ]);
  expect(c.games[0]).toEqual({
    slug: 'solo',
    name: 'Solo',
    description: games.solo.manifest.description,
    category: 'logic',
    length: null,
    icon: null,
    cover: null,
    path: '/play/solo',
    quick: '/play/solo?mode=local',
    invite: null,
    seats: { min: 1, max: 1 },
    daily: false,
    realtime: false,
    featured: true,
    detail: '1 player',
  });
  expect(c.games[1].invite).toBe('/play/rally?mode=online');
  expect(c.games[1].chat).toEqual({
    players: 2,
    sizes: [2],
    firstMove: true,
    start: '/chat/rally',
  });
  games.rally.hidden = true;
  expect(slugs((await catalog()).games)).toEqual(['solo', 'group']);
});

it('lists chat games in their order and for a number of people', async () => {
  expect(slugs((await catalog('?for=chat')).games)).toEqual(['group', 'rally']);
  const three = await catalog('?for=chat&players=3');
  expect(three.games[0].detail).toBeUndefined();
  expect(three.games.map((g) => g.chat)).toEqual([
    { players: 3, sizes: [2, 3], firstMove: false, start: '/chat/group?players=3' },
  ]);
  expect((await catalog('?for=chat&players=9')).games).toEqual([]);
  expect(slugs((await catalog('?for=chat&people=2')).games)).toEqual(['group', 'rally']);
  admit('group', { chat: { sizes: [3], order: 1 } });
  expect(slugs((await catalog('?for=chat&people=2')).games)).toEqual(['rally', 'group']);
  for (const q of ['?for=tv', '?players=x', '?players=0', '?people=x'])
    expect((await a.as(null)(`/app/catalog${q}`)).status).toBe(400);
});

it("leads a chat's list with the player's favorites and recent games", async () => {
  for (const [i, slug] of ['third', 'fourth'].entries()) {
    games[slug] = await a.publish(slug, rally);
    admit(slug, { chat: { order: 3 + i } });
  }
  const ann = a.as('ann');
  const mine = async (who: string | null = 'ann'): Promise<AppCatalog> =>
    (await a.as(who)('/app/catalog?for=chat')).body;
  const parts = (c: AppCatalog) => c.sections!.map((s) => [s.title, ...s.games]);
  const everyone = [['Most popular', 'group', 'rally', 'third', 'fourth']];
  expect(parts(await mine())).toEqual(everyone);

  const matches = a.app.services.get(MATCHES);
  const play = (slug: string, player = a.ids.ann) =>
    matches.create({
      game: games[slug],
      casual: true,
      seats: [
        { player, name: 'One' },
        { player: a.ids.mod, name: 'Two' },
      ],
    });
  for (const slug of ['third', 'fourth', 'third', 'rally', 'outside']) await play(slug);
  await ann('/favorites/rally', { account: a.ids.ann, on: true });
  await ann('/favorites/solo', { account: a.ids.ann, on: true });

  const c = await mine();
  expect(parts(c)).toEqual([
    ['Favorites', 'rally'],
    ['Recently played', 'third', 'fourth'],
    ['Most popular', 'group'],
  ]);
  expect(slugs(c.games)).toEqual(['rally', 'third', 'fourth', 'group']);
  expect(slugs(c.games.filter((g) => g.favorite))).toEqual(['rally']);
  expect(parts(await mine('bo'))).toEqual(everyone);
  expect(parts(await mine(null))).toEqual(everyone);
  expect((await ann('/app/catalog')).body.sections).toBeUndefined();

  const res = await fetch(`${a.url}/api/tables/guest`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ game: 'fourth', preset: 'chat', name: 'Gus', terms: TERMS_VERSION }),
  });
  a.cookies.gus = cookieFrom(res, 'session')!;
  expect(parts(await mine('gus'))[0]).toEqual(['Recently played', 'fourth']);
});

it('ranks chat games by popularity and caps recent ones', () => {
  const many = Array.from({ length: RECENT + 3 }, (_, i) => ({
    ...games.rally,
    slug: `g${i}`,
    app: { chat: { order: i } },
  }));
  const all = slugs(many);
  let asked: string[] = [];
  const c = appCatalog(many, new URLSearchParams('for=chat'), {
    rank: (list, prior) => {
      asked = prior;
      return [...list].reverse();
    },
    recent: all,
  });
  expect(asked).toEqual(all);
  expect(c.sections!.map((s) => s.games)).toEqual([
    all.slice(0, RECENT),
    all.slice(RECENT).reverse(),
  ]);
});

it('filters the ordinary catalog when the app asks', async () => {
  games.rally.also = ['group', 'outside'];
  const ann = a.as('ann');
  expect(slugs((await ann('/games')).body)).toContain('made');
  const list = (await ann('/games?app=ios')).body;
  expect(slugs(list)).toEqual(['rally', 'group', 'solo']);
  expect(list[0].also).toEqual(['group']);
  expect((await ann('/games?app=android')).body).toEqual(list);
  expect((await ann('/games/rally?app=ios')).status).toBe(200);
  for (const slug of ['outside', 'made'])
    expect((await ann(`/games/${slug}?app=ios`)).status).toBe(404);
  expect((await ann('/games?app=tv')).status).toBe(400);
  expect((await ann('/today?app=ios')).status).toBe(200);
  expect((await ann(`/players/${a.ids.ann}/matches?app=ios`)).status).toBe(200);
});

it('opens a chat table from its preset', async () => {
  const ann = a.as('ann');
  const open = (o: object) => ann('/tables', { preset: 'chat', ...o });
  const one = await open({ game: 'rally', casual: false, direct: true, pace: 'live' });
  expect(one.body).toMatchObject({
    casual: true,
    direct: false,
    pace: 'unhurried',
    status: 'playing',
    invitation: { players: 2, open: [1] },
  });
  const three = await open({ game: 'group', players: 3, settings: { goal: 1 } });
  expect(three.body).toMatchObject({
    status: 'waiting',
    settings: { goal: 4 },
    invitation: { players: 3 },
  });
  for (const o of [
    { game: 'outside' },
    { game: 'made' },
    { game: 'solo' },
    { game: 'group', players: 4 },
  ])
    expect((await open(o)).status).toBe(400);
  expect((await ann('/tables', { game: 'rally', preset: 'tv' })).status).toBe(400);
  expect((await a.as(null)('/tables', { game: 'rally', preset: 'chat' })).status).toBe(401);

  const guest = (o: object) =>
    a.as(null)('/tables/guest', { name: 'Gus', terms: TERMS_VERSION, preset: 'chat', ...o });
  expect((await guest({ game: 'outside' })).status).toBe(400);
  expect((await guest({ game: 'group' })).body).toMatchObject({
    settings: { goal: 4 },
    invitation: { players: 2 },
  });
});

it('reads the app field of a listing', () => {
  const read = (app: unknown) => readListing(JSON.stringify({ category: 'board', app }));
  expect(read(true)).toMatchObject({ meta: { category: 'board' }, app: {} });
  expect(read({ chat: true }).app).toEqual({ chat: {} });
  expect(read({ chat: { sizes: [3, 2, 3] } }).app).toEqual({ chat: { sizes: [2, 3] } });
  expect(readListing('{}').app).toBeUndefined();
  for (const bad of [
    false,
    { tv: 1 },
    { chat: 1 },
    { chat: { players: 1 } },
    { chat: { players: 2, sizes: [3] } },
    { chat: { settings: { a: [] } } },
    { chat: { order: 'x' } },
  ])
    expect(() => read(bad)).toThrow(/^listing.json: /);

  const m = games.group.manifest;
  expect(resolvePreset(m, {})).toEqual({ players: 2, sizes: [2], settings: {} });
  expect(() => resolvePreset(m, { players: 5 })).toThrow(/seat 5/);
  expect(() => resolvePreset(m, { settings: { goal: 9 } })).toThrow();
  expect(() => resolvePreset(games.solo.manifest, {})).toThrow(/turn-based/);
});

it('declares the text and drawings games take from players', () => {
  const dir = fileURLToPath(new URL('../../../../games', import.meta.url));
  for (const slug of readdirSync(dir)) {
    const file = join(dir, slug, LISTING_FILE);
    const made = existsSync(file) && readListing(readFileSync(file, 'utf8')).playerContent;
    if (!made) continue;
    const views = readdirSync(join(dir, slug)).filter((f) => f.endsWith('.tsx'));
    for (const f of views) {
      const view = readFileSync(join(dir, slug, f), 'utf8');
      if (/<Entry(Field|Form)\b/.test(view)) expect(made.words, slug).toBe('free');
      if (/<SketchPad\b/.test(view)) expect(made.images, slug).toBe('free');
    }
  }
});

it('carries the listing through the built catalog and names icons', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'zolvery-app-'));
  const v = 'a'.repeat(32);
  mkdirSync(join(dir, v));
  writeFileSync(join(dir, v, 'icon'), '<svg/>');
  writeFileSync(
    join(dir, 'index.json'),
    JSON.stringify([
      {
        ...games.rally,
        version: v,
        playerContent: {},
        iconType: 'image/svg+xml',
        frameHeaders: {},
      },
    ]),
  );
  const s = await testServer([mobile], { catalog: await builtCatalog(dir, null) });
  const { games: list } = (await s.call('/api/app/catalog')).body;
  expect(list[0].icon).toMatch(new RegExp(`^/preview/icon/${v}-[0-9a-f]{16}\\.png$`));
  expect(list[0].cover).toBe(list[0].icon.replace('/icon/', '/game/'));
  expect((await s.call('/api/games')).body[0].playerContent).toEqual({});
  expect((await s.call('/api/games/rally')).body.playerContent).toEqual({});
  await s.close();
  rmSync(dir, { recursive: true });
});

it('serves universal links for the configured team', async () => {
  const path = '/.well-known/apple-app-site-association';
  expect((await a.call(path)).status).toBe(404);
  const s = await testServer([mobile], { env: { APPLE_TEAM_ID: 'ABCDE12345' } });
  const res = await fetch(s.url + path, { redirect: 'manual' });
  expect(res.status).toBe(200);
  expect(res.headers.get('content-type')).toBe('application/json');
  expect(await res.json()).toEqual({
    applinks: {
      details: [
        {
          appIDs: ['ABCDE12345.app.aprovan.zolvery'],
          components: ['/table/*', '/t/*', '/play/*', '/tables'].map((p) => ({ '/': p })),
        },
      ],
    },
  });
  await s.close();
  expect(() => appleTeam('team')).toThrow(/APPLE_TEAM_ID/);
});
