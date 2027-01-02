import { expect, it } from 'vitest';
import { WIDGET_CONTRACT as C, type GameSummary } from 'zolvery/platform';
import { listings, sectioned } from './listing';

const { shownGame, gameListing, latestListing, tableListing, shownListing } = listings(
  async (of) => `/preview/tile/${typeof of === 'string' ? of : of.version}.png`,
);
const g = { slug: 'race', version: 'abc', manifest: { name: 'Race' } } as GameSummary;
const table = (id: string, subtitle?: string) =>
  tableListing(g, { table: id, name: 'Race with Sam', path: `/table/${id}`, subtitle });

it('gives every item an icon', async () => {
  expect(await gameListing(g)).toEqual({
    slug: 'race',
    name: 'Race',
    icon: '/preview/tile/abc.png',
    path: '/play/race',
  });
  const told = { ...g, manifest: { ...g.manifest, description: 'Slide home.' } };
  expect((await gameListing(told)).subtitle).toBe('Slide home.');
  expect(await shownGame(told)).toEqual(await gameListing(g));
  expect(await latestListing()).toMatchObject({
    slug: '_latest',
    icon: '/preview/tile/latest.png',
    path: '/tables',
  });
  expect(await table('t1', 'Your turn')).toEqual({
    slug: '_table_t1',
    name: 'Race with Sam',
    icon: '/preview/tile/abc.png',
    path: '/table/t1',
    subtitle: 'Your turn',
  });
  expect((await table('t1', 'x'.repeat(200))).subtitle).toHaveLength(C.subtitle);
  expect(await table('t1', ' ')).not.toHaveProperty('subtitle');
});

it('describes what an answer shows', async () => {
  const at = { name: 'Race', path: '/table/t1' };
  expect(await shownListing('_latest', g, at)).toEqual({
    slug: '_latest',
    icon: '/preview/tile/latest.png',
    ...at,
  });
  expect((await shownListing('_latest', null, at)).icon).toContain('latest');
  expect((await shownListing('_table_t1', g, at)).icon).toBe('/preview/tile/abc.png');
  expect((await shownListing('_table_t1', null, at)).icon).toContain('plain');
});

it('heads sections only when there are entries, and bounds the list', async () => {
  const games = Array(50).fill(await gameListing(g));
  expect(sectioned([], games.slice(0, 2))).toEqual(games.slice(0, 2));
  const tables = await Promise.all(Array.from({ length: 15 }, (_, i) => table(`t${i}`)));
  const all = sectioned([await latestListing(), ...tables], games);
  expect(all).toHaveLength(C.listed);
  expect(all.filter((x) => x.section === 'Your games')).toHaveLength(C.tables + 1);
  expect(all[C.tables + 1].section).toBe('Against the computer');
});
