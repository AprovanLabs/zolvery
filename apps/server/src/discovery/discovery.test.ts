import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, expect, it } from 'vitest';
import { defineGame } from 'zolvery/guest';
import {
  type GameSummary,
  LISTING_FILE,
  metaProblem,
  readListing,
  tidyMeta,
} from 'zolvery/platform';
import { arena } from '../matches/testing';
import { fakeListings, fakePublishing } from '../publish/testing';
import stats from '../stats';
import usage from '../usage';
import { playedTogether } from '../usage/score';
import discovery from '.';
import { DISCOVERY } from './service';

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

async function start(more = [] as any[]) {
  const pub = fakePublishing();
  s = await arena(
    { one: game, two: game },
    ['ann'],
    [pub.feature, stats, usage, discovery, ...more],
  );
  pub.add('d1', s.ids.maker, { slug: 'one' });
  pub.add('d2', s.ids.maker, { slug: null, live: null });
  const svc = s.app.services.get(DISCOVERY);
  const seen = async (slug = 'one') =>
    ((await s!.as(null)('/games')).body as GameSummary[]).find((g) => g.slug === slug)!;
  return { s, pub, svc, seen, maker: s.as('maker'), mod: s.as('mod') };
}

it('validates metadata', () => {
  expect(metaProblem({})).toBeNull();
  expect(metaProblem({ category: 'word', tags: ['classic'], length: 'quick' })).toBeNull();
  for (const bad of [
    null,
    [],
    { category: 'shooter' },
    { category: 'toString' },
    { length: 'epic' },
    { tags: ['race', 'capture', 'territory', 'paths'] },
    { tags: ['classic', 'relaxing', 'strategy', 'original'] },
    { group: [2, 8] },
    { group: { min: 8, max: 2 } },
    { group: { min: 1, max: 1 } },
    { group: { min: 2, max: 500 } },
    { group: { min: 2.5, max: 6 } },
    { tags: ['nope'] },
    { aliases: ['see https://x.test'] },
    { aliases: ['a'.repeat(41)] },
    { aliases: ['  '] },
    { featured: true },
  ])
    expect(metaProblem(bad), JSON.stringify(bad)).toBeTruthy();
  // Listings written before the longer tag list stay valid.
  expect(metaProblem({ tags: ['classic', 'historical', 'strategy'] })).toBeNull();
  expect(metaProblem({ tags: ['cooperative', 'bluffing', 'trick-taking'] })).toBeNull();
  expect(
    metaProblem({
      tags: ['in-person', 'clue-giving', 'teams', 'classic', 'original'],
      group: { min: 2, max: 8 },
    }),
  ).toBeNull();
  expect(
    tidyMeta({
      tags: ['classic', 'race', 'capture', 'race'],
      group: { max: 8, min: 2 },
      aliases: [' Ur  game', 'ur game'],
    }),
  ).toEqual({
    tags: ['race', 'capture', 'classic'],
    group: { min: 2, max: 8 },
    aliases: ['Ur game'],
  });
  expect(() => readListing('{"standalone":true}')).toThrow(/standalone/);
  expect(() => readListing('{')).toThrow(/JSON/);
});

it('accepts the listing of every first-party game that has one', () => {
  const dir = fileURLToPath(new URL('../../../../games', import.meta.url));
  for (const slug of readdirSync(dir)) {
    const file = join(dir, slug, LISTING_FILE);
    if (existsSync(file)) expect(() => readListing(readFileSync(file, 'utf8')), slug).not.toThrow();
  }
});

it('shows a maker’s proposal only once a moderator confirms it', async () => {
  const { s, maker, mod, seen, svc } = await start();
  const before = await seen();
  expect(before.meta).toBeUndefined();
  expect(before.listedAt).toBeGreaterThan(0);

  const meta = { category: 'cards', tags: ['bluffing'] };
  expect((await s.as('ann')('/discovery/games/d1', { meta })).status).toBe(404);
  expect((await s.as('ann')('/discovery/games/d1')).status).toBe(404);
  expect((await maker('/discovery/games/d1', { meta: { category: 'x' } })).status).toBe(400);
  expect((await maker('/discovery/games/d1', { meta })).body).toMatchObject({
    meta: {},
    proposed: meta,
  });
  expect((await seen()).meta).toBeUndefined();
  expect((await maker('/discovery/curate/d1', { meta })).status).toBe(403);

  expect((await mod('/discovery/proposals')).body).toMatchObject([
    { id: 'd1', author: 'Maker', proposed: meta },
  ]);
  expect((await mod('/discovery/curate/d1', { meta, seen: { category: 'dice' } })).status).toBe(
    409,
  );
  await mod('/discovery/curate/d1', { meta, seen: meta });
  const after = await seen();
  expect(after.meta).toEqual(meta);
  expect(after.version).toBe(before.version);
  expect((await s.as(null)('/games/one')).body.meta).toEqual(meta);
  expect((await mod('/discovery/proposals')).body).toEqual([]);

  await maker('/discovery/games/d1', { meta: { category: 'dice' } });
  await mod('/discovery/curate/one', { decline: true });
  expect(await svc.get('one')).toMatchObject({ meta, proposed: null });

  await maker('/discovery/games/d2', { meta });
  expect((await mod('/discovery/proposals')).body).toEqual([]);
  await s.remove('maker');
  expect(await s.app.store.all('SELECT 1 FROM discovery_games')).toEqual([]);
});

it('lets moderators feature games, separate remixes, and fill collections', async () => {
  const { s, pub, mod, seen } = await start();
  const parent = { slug: 'two', name: 'Two', author: 'Maker' };
  pub.add('d1', s.ids.maker, { slug: 'one', parent });
  Object.assign(await s.publish('one', game), { parent });
  await mod('/discovery/curate/one', {
    curation: { featured: true, standalone: true, collections: ['Rainy days'] },
  });
  await mod('/discovery/curate/one', { curation: { featured: false } });
  const g = await seen();
  expect(g).toMatchObject({ standalone: true, collections: ['Rainy days'] });
  expect(g.featured).toBeUndefined();

  Object.assign(await s.publish('house', game), {
    ownerId: null,
    meta: { category: 'word' },
    featured: true,
  });
  expect(await seen('house')).toMatchObject({ meta: { category: 'word' }, featured: true });
  expect((await mod('/discovery/games/house')).body.fixed).toBe(true);
  expect((await mod('/discovery/curate/house', { meta: {} })).status).toBe(400);
  await mod('/discovery/curate/house', { curation: { featured: false } });
  expect((await seen('house')).featured).toBeUndefined();

  await pub.retire('one');
  expect((await seen()).collections).toBeUndefined();
});

it('keeps private games bare and confirms only the proposal a reviewer saw', async () => {
  const listings = fakeListings(async () => null);
  const { s, maker, mod, svc, seen } = await start([listings.feature]);
  const g = await s.publish('one', game);
  g.private = true;
  const meta = { category: 'logic' };
  await maker('/discovery/games/d1', { meta });
  await mod('/discovery/curate/d1', { curation: { featured: true } });
  expect((await mod('/discovery/proposals')).body).toEqual([]);
  const bare = (await s.app.catalog.get('one'))!;
  expect(bare.featured).toBeUndefined();
  expect(bare.listedAt).toBeUndefined();
  delete g.private;
  await listings.change('one', true);
  expect(await svc.get('d1')).toMatchObject({ meta: {}, proposed: meta });
  await expect(svc.confirm('d1', undefined)).rejects.toThrow(/changed/);
  await expect(svc.confirm('d1', { category: 'dice' })).rejects.toThrow(/changed/);
  await svc.confirm('d1', meta);
  expect(await svc.get('d1')).toMatchObject({ meta, proposed: null });
  expect(await seen()).toMatchObject({ meta, featured: true });
});

it('pairs games only when enough players share them', () => {
  const plays = (n: number, ...games: string[]) =>
    Array.from({ length: n }, (_, i) => games.map((game) => ({ game, player: `p${i}` }))).flat();
  expect(playedTogether(plays(9, 'a', 'b'), 10, 5).size).toBe(0);
  expect(playedTogether(plays(10, 'a', 'b'), 10, 5).get('a')).toEqual(['b']);
});
