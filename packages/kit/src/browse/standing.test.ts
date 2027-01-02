import { expect, it } from 'vitest';
import type { GameSummary } from 'zolvery/platform';
import { filterGroups } from './filters';
import { similar } from './likeness';
import { catalogWords, search } from './search';
import { arrange, browse, groups, offeredTags, overview, quick, readBrowse } from './shelves';
import { trendingCategories } from './standing';

const game = (i: number): GameSummary =>
  ({
    slug: `g${i}`,
    version: 'v',
    author: 'Zolvery',
    ownerId: null,
    icon: null,
    manifest: {
      name: `Tile ${i}`,
      description: 'Stack tiles',
      seats: { min: 1, max: 2 },
      boards: [],
    },
    meta:
      i < 24
        ? { category: 'board', tags: [] }
        : { category: 'cards', tags: [i < 34 ? 'solitaire' : 'drafting'] },
  }) as unknown as GameSummary;
const plain = Array.from({ length: 44 }, (_, i) => game(i));
const lively = plain.map((g, i) => ({
  ...g,
  ...(i >= 36 && i < 40 ? { trending: 40 - i } : {}),
  ...(i >= 10 && i < 14 ? { topRated: 14 - i, liked: 90 } : {}),
}));
const slugs = (list: GameSummary[]) => list.map((g) => g.slug);
const offered = (list: GameSummary[]) =>
  filterGroups(list, {}).flatMap((g) => g.options.map((o) => o.label));

it('falls back to the usual order while data is sparse', () => {
  const s = arrange(plain, '2027-01-01', []);
  expect(s.shelves.map((x) => x.title)).toEqual(['Popular']);
  expect(s.groups.some((g) => g.trending)).toBe(false);
  expect(offered(plain)).not.toContain('Trending');
  expect(offered(plain)).not.toContain('Top rated');
  expect(offered(plain)).not.toContain('Top rated only');
  expect(slugs(browse(plain, { sort: 'trending' }).games)).toEqual(slugs(plain));
  expect(slugs(browse(plain, { sort: 'rated' }).games)).toEqual(slugs(plain));
  expect(slugs(search(plain, 'best games'))).toEqual(slugs(plain));
  expect(search(plain, 'trending card games')[0].slug).toBe('g24');
});

it('shelves, sorts, and filters by trend and rating', () => {
  const s = arrange(lively, '2027-01-01', []);
  expect(s.shelves.map((x) => x.title)).toEqual(['Trending', 'Popular', 'Top rated']);
  expect(slugs(s.shelves[0].games)).toEqual(['g39', 'g38', 'g37']);
  expect(offered(lively)).toEqual(
    expect.arrayContaining(['Trending', 'Top rated', 'Top rated only']),
  );
  expect(browse(lively, readBrowse('sort=trending')).games[0].slug).toBe('g39');
  expect(browse(lively, readBrowse('sort=rated')).games[0].slug).toBe('g13');
  expect(slugs(browse(lively, readBrowse('rated=1')).games)).toEqual(['g13', 'g12', 'g11', 'g10']);
  const order = filterGroups(lively, { rated: true })[0].options;
  expect(order.find((o) => o.on)?.id).toBe('rated');
});

it('lifts trending categories and tags', () => {
  expect(trendingCategories(lively)).toEqual(['cards']);
  expect(groups(plain)[0].category).toBe('board');
  expect(groups(lively)[0]).toMatchObject({ category: 'cards', trending: true });
  expect(quick(lively)[1].id).toBe('cards');
  expect(offeredTags(lively)[0]).toBe('drafting');
  expect(arrange(lively, '2027-01-01', []).spots[0]).toMatchObject({
    tag: 'drafting',
    trending: true,
  });
  expect(slugs(overview(lively, { category: 'cards' })!.trending)).toEqual(['g39', 'g38', 'g37']);
  // One rising game doesn't carry its category.
  expect(trendingCategories(plain.map((g, i) => (i ? g : { ...g, trending: 1 })))).toEqual([]);
});

it('understands searches for popular games and prefers well liked equals', () => {
  expect(search(lively, 'trending')[0].slug).toBe('g39');
  expect(search(lively, 'top rated board games')[0].slug).toBe('g13');
  expect(search(lively, 'most popular games')[0].slug).toBe('g0');
  expect(search(lively, 'stack')[0].slug).toBe('g10');
  expect(search(lively, 'best tile 3')[0].slug).toBe('g3');
  expect(catalogWords(lively, 'trending card games')).toBe('trending cards');
  expect(similar(lively[0], lively)[0].slug).toBe('g10');
  const named = { ...plain[5], manifest: { ...plain[5].manifest, name: 'Best Hand' } };
  expect(slugs(search([...plain, named], 'best hand'))).toEqual(['g5']);
});
