import { expect, it } from 'vitest';
import type { GameSummary, Tag } from 'zolvery/platform';
import { search, topics } from './search';
import {
  active,
  arrange,
  browse,
  browsePath,
  browsing,
  byline,
  choices,
  extras,
  groups,
  MANY,
  narrowing,
  overview,
  pagePath,
  quick,
  readBrowse,
  readPage,
  spotOrder,
  topicOf,
} from './shelves';

const game = (i: number, min = 2, max = 2, daily: object | null = null) =>
  ({
    slug: `g${i}`,
    version: 'v',
    author: 'Zolvery',
    ownerId: null,
    icon: null,
    manifest: { name: `Game ${i}`, description: '', seats: { min, max }, daily, boards: [] },
  }) as unknown as GameSummary;
const catalog = (n: number, make = (i: number) => game(i, i % 2 ? 1 : 2, 2)) =>
  Array.from({ length: n }, (_, i) => make(i));

const slugs = (list: GameSummary[]) => list.map((g) => g.slug);
const inPerson = (g: GameSummary, max: number, scoring: 'players' | 'teams' = 'players') => ({
  ...g,
  manifest: { ...g.manifest, group: { min: 2, max, start: 4, scoring: [scoring] } },
});
const withMeta = (g: GameSummary, meta: GameSummary['meta']) => ({ ...g, meta });

it('offers ways to play when no game in a long catalog has a category', () => {
  expect(quick(catalog(MANY))).toEqual([]);
  expect(quick(catalog(MANY + 1, (i) => game(i)))).toEqual([]);
  const mixed = catalog(24, (i) => (i < 4 ? game(i, 1, 1, { attempts: 1 }) : game(i)));
  const tabs = quick(mixed);
  expect(tabs.map((f) => [f.label, browse(mixed, f.to({})).games.length])).toEqual([
    ['All', 24],
    ['Solo', 4],
    ['Multiplayer', 20],
    ['Daily', 4],
  ]);
  expect(tabs[3].to(tabs[1].to({}))).toEqual({ daily: true, players: undefined });
});

it('offers the categories present, largest first', () => {
  const list = catalog(12, (i) =>
    i < 2
      ? withMeta(game(i), { category: 'word' })
      : i < 6
        ? withMeta(game(i), { category: 'dice' })
        : game(i),
  );
  expect(quick(list).map((t) => t.label)).toEqual(['All', 'Dice', 'Word']);
  expect(choices(list).lengths).toEqual([]);
});

it('keeps filters in the address and ignores unknown ones', () => {
  const b = {
    q: 'five cards',
    category: 'cards',
    players: '4',
    length: 'long',
    tag: 'trick-taking',
    daily: true,
    collection: 'Rainy & grey',
    sort: 'az',
  } as const;
  expect(readBrowse(browsePath(b).slice(1))).toEqual(b);
  expect(readBrowse('?category=toString&sort=x&daily=0&players=9')).toEqual({});
  expect(browsing(readBrowse('?all=1'))).toBe(true);
  expect(browsePath({})).toBe('/');
  expect(browsing({ q: '  ' })).toBe(false);
  expect(active({ length: 'quick', offline: true }).map((a) => a.label)).toEqual([
    'Under 5 min',
    'Works offline',
  ]);
});

it('filters and sorts', () => {
  const a = { ...withMeta(game(3, 2, 6), { length: 'long', tags: ['bluffing'] }), listedAt: 5 };
  const b = { ...withMeta(game(1, 1, 1), { length: 'quick' }), listedAt: 9 };
  const c = game(2);
  const list = [a, b, c];
  expect(slugs(browse(list, { players: '5' }).games)).toEqual(['g3']);
  expect(slugs(browse(list, { players: '2' }).games)).toEqual(['g3', 'g2']);
  expect(slugs(browse(list, { length: 'quick' }).games)).toEqual(['g1']);
  expect(slugs(browse(list, { tag: 'bluffing' }).games)).toEqual(['g3']);
  expect(slugs(browse(list, { sort: 'newest' }).games)).toEqual(['g1', 'g3', 'g2']);
  expect(slugs(browse(list, { sort: 'az' }).games)).toEqual(['g1', 'g2', 'g3']);
  expect(slugs(browse(list, { q: 'game', sort: 'popular' }).games)).toEqual(['g3', 'g1', 'g2']);
});

it('folds remixes under their original unless only the remix matches', () => {
  const remix = { ...game(2), parent: { slug: 'g1', name: 'Game 1', author: 'Zolvery' } };
  const list = [game(1), remix];
  const all = browse(list, {});
  expect(slugs(all.games)).toEqual(['g1']);
  expect(all.count.get('g1')).toBe(1);
  expect(slugs(browse(list, { q: 'game 2' }).games)).toEqual(['g2']);
  expect(slugs(browse(list, { remixes: 'g1' }).games)).toEqual(['g2']);
  expect(slugs(browse([game(1), { ...remix, standalone: true }], {}).games)).toEqual(['g1', 'g2']);
});

it('never lists private or hidden games', () => {
  const list = [
    game(1),
    { ...game(2), private: true as const },
    { ...game(3), hidden: true },
  ] as GameSummary[];
  expect(slugs(browse(list, {}).games)).toEqual(['g1']);
  expect(arrange(list.slice(1), '2026-12-30', []).lead).toBeNull();
});

it('arranges a long catalog in shelves that show each game once', () => {
  const now = Date.parse('2026-12-30');
  const list = catalog(40, (i) => {
    const g = i < 8 ? game(i, 1, 1, { attempts: 1 }) : game(i);
    return {
      ...g,
      ...(i < 20 ? { meta: { category: 'board' as const } } : {}),
      ...(i >= 20 && i < 26
        ? { meta: { category: 'cards' as const, tags: ['classic' as const] } }
        : {}),
      ...(i === 5 ? { featured: true as const } : {}),
      ...(i === 30 ? { listedAt: now - 1000 } : {}),
      ...(i === 31 || i === 32 ? { collections: ['Rainy days'] } : {}),
    };
  });
  const s = arrange(list, '2026-12-30', ['g7', 'g21'], true, { now });
  expect(s.lead?.slug).toBe('g5');
  expect(slugs(s.today)).toEqual(['g7', 'g0', 'g1']);
  expect(s.moreToday).toBe(true);
  expect(slugs(s.again)).toEqual(['g21']);
  expect(s.picks.length).toBeGreaterThan(0);
  const titles = s.shelves.map((x) => x.title);
  expect(titles).toEqual(['Popular', 'New']);
  expect(s.groups.map((g) => [g.category, g.count])).toEqual([
    ['board', 20],
    ['cards', 6],
  ]);
  expect(s.total).toBe(40);
  expect(extras(list).collections).toEqual([{ name: 'Rainy days', count: 2 }]);
  expect(extras(list).styles).toEqual(['classic']);
  const every = slugs([
    s.lead!,
    ...s.today,
    ...s.again,
    ...s.picks.map((p) => p.game),
    ...s.shelves.flatMap((x) => x.games),
  ]);
  expect(new Set(every).size).toBe(every.length);
  expect(browse(list, s.shelves[0].more!).games).toHaveLength(40);

  const plain = arrange(
    list.map((g) => ({ ...g, meta: undefined })),
    '2026-12-30',
    [],
    true,
    { now },
  );
  expect(plain.groups).toEqual([]);
  expect(plain.total).toBe(0);
  expect(plain.shelves.map((x) => x.title)).toEqual(['Popular', 'New', 'Rainy days', 'More games']);
});

const days = (n: number) =>
  Array.from({ length: n }, (_, i) =>
    new Date(Date.UTC(2027, 0, 1 + i)).toISOString().slice(0, 10),
  );

it('features another tag each day and gives every tag a turn', () => {
  const tags: Tag[] = ['solitaire', 'capture', 'paths', 'numbers', 'arcade'];
  expect(spotOrder([], '2027-01-01')).toEqual([]);
  expect(spotOrder(['paths'], '2027-01-01')).toEqual(['paths']);
  const spotOf = (t: Tag[], d: string) => spotOrder(t, d)[0];
  const run = days(60).map((d) => spotOf(tags, d));
  expect(days(60).map((d) => spotOf([...tags].reverse(), d))).toEqual(run);
  for (let i = 1; i < run.length; i++) expect(run[i]).not.toBe(run[i - 1]);
  expect(new Set(run.slice(0, 10)).size).toBe(5);
  for (const d of days(10)) expect([...spotOrder(tags, d)].sort()).toEqual([...tags].sort());
  // The next in line is tomorrow's, until the round ends.
  const ahead = days(10).filter((d, i) => spotOrder(tags, d)[1] === run[i + 1]);
  expect(ahead.length).toBeGreaterThanOrEqual(7);

  const list = catalog(12, (i) =>
    withMeta(game(i, i % 2 ? 1 : 2, i % 2 ? 1 : 4), {
      category: i < 6 ? 'cards' : 'board',
      tags: [i < 6 ? 'solitaire' : 'capture', 'classic'],
    }),
  );
  const { spots } = arrange(list, '2027-01-01', []);
  const [spot] = spots;
  expect(spots.map((x) => x.tag).sort()).toEqual(['capture', 'solitaire']);
  expect(arrange(list, '2027-01-02', []).spots[0].tag).toBe(spots[1].tag);
  expect(spot).toMatchObject({ count: 6, players: { min: 1, max: 4 } });
  expect(spot.games).toHaveLength(6);
  expect(arrange(catalog(12), '2027-01-01', []).spots).toEqual([]);
});

it('groups categories with their tags', () => {
  const list = catalog(12, (i) => ({
    ...withMeta(game(i), {
      category: i < 8 ? 'cards' : 'board',
      tags: [i < 4 ? 'solitaire' : i < 8 ? 'social-deduction' : 'capture'],
    }),
    icon: `/i${i}`,
    ...(i === 10 ? { slug: 'chess' } : {}),
  }));
  const g = groups(list);
  expect(g.map((x) => [x.category, x.count, x.face.slug])).toEqual([
    ['cards', 8, 'g0'],
    ['board', 4, 'chess'],
  ]);
  // Party is absent, so its tag joins the category that holds its games.
  expect([...g[0].tags].sort()).toEqual(['social-deduction', 'solitaire']);
  expect(groups(list, [list[8]])[0].category).toBe('cards');
  expect(groups(list, [list[8], list[9]])[0].category).toBe('board');
});

it('opens a large category with a game to start with and shelves by tag', () => {
  const list = catalog(20, (i) =>
    withMeta(game(i), {
      category: 'cards',
      tags: i < 6 ? ['solitaire'] : i < 12 ? ['drafting'] : [],
    }),
  );
  const o = overview(list, { category: 'cards' })!;
  expect(o.lead.slug).toBe('g0');
  expect(o.shelves.map((x) => [x.tag, x.games.length]).sort()).toEqual([
    ['drafting', 3],
    ['solitaire', 3],
  ]);
  const every = slugs([o.lead, ...o.shelves.flatMap((x) => x.games), ...o.rest]);
  expect(new Set(every).size).toBe(20);
  expect(overview(list, { category: 'cards' }, 2)!.shelves.map((x) => x.games.length)).toEqual([
    4, 4,
  ]);
  expect(overview(list.slice(0, 12), { category: 'cards' })).toBeNull();
  expect(overview(list, { tag: 'solitaire' })).toBeNull();
});

it('features an approved game even when it has no daily match', () => {
  const list = catalog(12, (i) => (i < 3 ? game(i, 1, 1, { attempts: 1 }) : game(i)));
  list[9] = { ...list[9], featured: true };
  const s = arrange(list, '2026-12-30', []);
  expect([s.lead?.slug, s.daily, s.shelves[0].title]).toEqual(['g9', false, 'Today']);
});

it('finds games by other names, categories, and tags', () => {
  const list = [
    game(1),
    withMeta(game(2), {
      category: 'logic',
      tags: ['trick-taking'],
      aliases: ['Noughts and crosses'],
    }),
  ];
  expect(slugs(search(list, 'noughts'))).toEqual(['g2']);
  expect(slugs(search(list, 'puzzle'))).toEqual(['g2']);
  expect(slugs(search(list, 'trick taking'))).toEqual(['g2']);
});

it('puts an exact name first in search', () => {
  expect(search([game(12), game(1)], ' game  1 ').map((g) => g.slug)).toEqual(['g1', 'g12']);
});

it('features turn-based games ahead of real-time ones', () => {
  const daily = { attempts: 1, optional: true };
  const arcade = (i: number, d: object | null = daily) => {
    const g = game(i, 1, 1, d);
    return { ...g, manifest: { ...g.manifest, realtime: { rate: 60, maxSteps: 600 } } };
  };
  const list = [arcade(0), game(1, 1, 1, daily), arcade(2), game(3, 1, 1, daily)];
  const leads = new Set<string>();
  for (let d = 10; d < 20; d++) {
    const s = arrange(list, `2026-12-${d}`, [], true);
    leads.add(s.lead!.slug);
    expect(s.today.map((g) => g.slug)).toEqual(expect.arrayContaining(['g0', 'g2']));
  }
  expect([...leads].sort()).toEqual(['g1', 'g3']);
  expect(arrange([arcade(0, null), game(1)], '2026-12-30', []).lead?.slug).toBe('g1');
  expect(arrange([arcade(0)], '2026-12-30', [], true).lead?.slug).toBe('g0');
});

it('labels every game with a daily match', () => {
  const both = { attempts: 1, optional: true };
  expect(byline(game(0, 1, 1, { attempts: 1 }))).toBe('Daily');
  expect(byline(game(0, 1, 1, both))).toBe('Daily');
  expect(byline(game(0, 1, 4, both))).toBe('Daily · 1–4 players');
  expect(byline(game(0, 1, 1))).toBe('1 player');
  expect(byline({ ...game(0, 1, 1, both), ownerId: 'a', author: 'Ada' })).toBe('Daily · by Ada');
  expect(byline(withMeta(game(0), { length: 'medium' }), 2)).toBe(
    '2 players · 5–20 min · 2 remixes',
  );
});

it('puts favorites on a shelf of their own', () => {
  const list = catalog(20);
  const day = '2026-12-30';
  expect(arrange(list, day, []).favorites).toBeNull();
  const lead = arrange(list, day, []).lead!.slug;
  const [a, b] = slugs(list).filter((s) => s !== lead);
  const s = arrange(list, day, [a], false, { favorites: [b, 'gone', a, lead] });
  expect(slugs(s.favorites!.games)).toEqual([b, a, lead]);
  expect(s.favorites!.more).toBeUndefined();
  const elsewhere = slugs([...s.today, ...s.again, ...s.shelves.flatMap((x) => x.games)]);
  expect(elsewhere).not.toContain(a);
  expect(elsewhere).not.toContain(b);

  const many = arrange(list, day, [], false, { favorites: slugs(list.slice(0, 9)) });
  expect(many.favorites!.games).toHaveLength(5);
  expect(many.favorites!.more).toEqual({ favorites: true });

  const few = arrange(catalog(4), day, [], false, { favorites: ['g1'] });
  expect(few.shelves.map((x) => x.title)).toEqual(['More games']);
});

it('browses, searches, and sorts favorites', () => {
  const list = [
    withMeta(game(1), { category: 'cards' }),
    withMeta(game(2), { category: 'cards' }),
    { ...game(3), formerly: ['old'] },
    { ...game(4), private: true } as GameSummary,
  ];
  const mine = ['old', 'g2', 'g4', 'gone', 'g1'];
  const b = readBrowse('?favorites=1');
  expect(b).toEqual({ favorites: true });
  expect(browsing(b)).toBe(true);
  expect(browsePath(b)).toBe('/?favorites=1');
  const find = (more = {}) => slugs(browse(list, { ...b, ...more }, mine).games);
  expect(find()).toEqual(['g3', 'g2', 'g1']);
  expect(find({ sort: 'popular' })).toEqual(['g1', 'g2', 'g3']);
  expect(find({ category: 'cards' })).toEqual(['g2', 'g1']);
  expect(find({ q: 'game 2' })).toEqual(['g2']);
  expect(active(b)[0].label).toBe('Favorites');
});

it('offers a Favorites tab to players who have some', () => {
  const list = catalog(12, (i) => withMeta(game(i), { category: 'cards' }));
  expect(quick(list, {}, ['gone']).map((t) => t.id)).toEqual(['all', 'cards']);
  const tabs = quick(list, {}, ['g1']);
  expect(tabs.map((t) => t.id)).toEqual(['all', 'favorites', 'cards']);
  const on = tabs[1].to({ category: 'cards' });
  expect(tabs.filter((t) => t.is(on)).map((t) => t.id)).toEqual(['favorites']);
  expect(browsing(tabs[0].to(on))).toBe(false);
  expect(tabs[2].to(on).favorites).toBeUndefined();
  expect(quick(list, { favorites: true }).map((t) => t.id)).toContain('favorites');
  const plain = catalog(12, (i) => game(i));
  expect(quick(plain, {}, ['g1']).map((t) => t.id)).toEqual(['all', 'favorites']);
});

const named = (g: GameSummary, name: string, description = '') => ({
  ...g,
  manifest: { ...g.manifest, name, description },
});

it('understands everyday searches', () => {
  const list = [
    withMeta(named(game(1, 4, 8), 'Harbor Lights'), {
      category: 'party',
      tags: ['social-deduction'],
      length: 'long',
    }),
    withMeta(named(game(2, 1, 1, { attempts: 1 }), 'Sudoku'), {
      category: 'logic',
      length: 'quick',
    }),
    withMeta(inPerson(named(game(3, 1, 1), 'Act It Out'), 10), {
      category: 'party',
      tags: ['in-person'],
    }),
    withMeta(named(game(4), 'Hearts'), { category: 'cards', tags: ['trick-taking'] }),
  ];
  const find = (q: string) => slugs(search(list, q));
  expect(find('party games')).toEqual(['g1', 'g3']);
  expect(find('hidden roles')).toEqual(['g1']);
  expect(find('in person')).toEqual(['g3']);
  expect(find('daily')).toEqual(['g2']);
  expect(find('quick puzzles')).toEqual(['g2']);
  expect(find('solo')).toEqual(['g2']);
  expect(find('games for 4 players')).toEqual(['g1', 'g3']);
  expect(find('two player card game')).toEqual(['g4']);
  expect(find('9 players')).toEqual(['g3']);
  expect(find('sudko')).toEqual(['g2']);
  expect(find('heart')).toEqual(['g4']);
  expect(find('zzzzzz')).toEqual([]);
});

it('offers matching categories and tags', () => {
  const list = catalog(6, (i) =>
    withMeta(game(i), {
      category: i < 4 ? 'cards' : 'party',
      tags: i < 3 ? ['solitaire'] : i === 3 ? ['social-deduction'] : [],
    }),
  );
  const find = (q: string) => topics(list, q).map((t) => [t.name, t.count]);
  expect(find('card games')).toEqual([['Cards', 4]]);
  expect(find('patience')).toEqual([['Solitaire', 3]]);
  expect(find('solitare')).toEqual([['Solitaire', 3]]);
  // Too few games carry this tag to offer it.
  expect(find('social deduction')).toEqual([]);
  expect(find('games')).toEqual([]);
});

it('gives each category and tag a page', () => {
  expect(topicOf('cards')).toEqual({ category: 'cards' });
  expect(topicOf('solitaire')).toEqual({ tag: 'solitaire' });
  expect(topicOf('nothing')).toBeNull();
  const page = { tag: 'solitaire' } as const;
  expect(pagePath(page)).toBe('/browse/solitaire');
  const to = pagePath(page, { ...page, players: 'solo' });
  expect(to).toBe('/browse/solitaire?players=solo');
  expect(readPage(page, '?players=solo&tag=race')).toEqual({ ...page, players: 'solo' });
  expect(readBrowse('?tag=race')).toEqual({ tag: 'race' });

  const list = catalog(8, (i) =>
    withMeta(game(i, i < 4 ? 1 : 3, i < 4 ? 1 : 4), {
      category: 'cards',
      tags: [i < 4 ? 'solitaire' : 'trick-taking'],
    }),
  );
  expect(narrowing(list, { category: 'cards' }).map((t) => t.label)).toEqual([
    'All',
    'Solitaire',
    'Trick-taking',
  ]);
  const mixed = list.map((g) => withMeta(g, { tags: ['drafting'] }));
  expect(narrowing(mixed, { tag: 'drafting' }).map((t) => t.label)).toEqual([
    'All',
    'Solo',
    '3 players',
    '4 players',
  ]);
});

it('browses by group size and likeness', () => {
  const party = withMeta(inPerson(game(1, 1, 1), 8), {
    category: 'party',
    tags: ['in-person'],
  });
  const other = withMeta(inPerson(game(2, 1, 1), 8), { ...party.meta });
  const list = [party, game(3, 1, 1), other];
  expect(byline(party)).toBe('In person · Group · 2–8 players');
  const bare = inPerson(game(4, 1, 1), 8, 'teams');
  expect(byline(bare)).toBe('In person · Team · 2–8 players');
  expect(slugs(search([game(3, 1, 1), bare], 'in person'))).toEqual(['g4']);
  expect(slugs(search([game(3, 1, 1), bare], 'team games'))).toEqual(['g4']);
  expect(slugs(browse(list, { players: 'solo' }).games)).toEqual(['g3']);
  expect(slugs(browse(list, { players: '5' }).games)).toEqual(['g1', 'g2']);
  expect(slugs(browse(list, { like: 'g1' }).games)).toEqual(['g2']);
  expect(browse(list, { like: 'gone' }).games).toEqual([]);
});

it('fills whole rows of shelves drawn in several columns', () => {
  const list = catalog(60, (i) => (i < 12 ? game(i, 1, 1, { attempts: 1 }) : game(i)));
  const favorites = slugs(list.slice(40, 52));
  const recent = slugs(list.slice(30, 38));
  for (const columns of [2, 3]) {
    const s = arrange(list, '2027-01-01', recent, false, { favorites, columns });
    for (const shelf of [s.favorites!.games, s.today, s.again, ...s.shelves.map((x) => x.games)]) {
      expect(shelf.length).toBeGreaterThan(0);
      expect(shelf.length % columns).toBe(0);
    }
  }
  const one = arrange(list, '2027-01-01', recent, false, { favorites, columns: 1 });
  expect(one).toEqual(arrange(list, '2027-01-01', recent, false, { favorites }));
  expect(one.today).toHaveLength(3);
});
