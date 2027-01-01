import { afterEach, expect, it } from 'vitest';
import { browse, pagePath, readBrowse } from 'zolvery/browse';
import { defineGame } from 'zolvery/guest';
import type { AppBrowse, AppCatalog, AppChoice, GameMeta, GameSummary } from 'zolvery/platform';
import { BUDGET } from '../core/config';
import favorites from '../favorites';
import { arena } from '../matches/testing';
import mobile from '.';
import { appBrowser } from './browse';

const game = (slug: string, name: string, meta: GameMeta, max = 2, more: object = {}) =>
  ({
    slug,
    version: 'v',
    author: 'Zolvery',
    ownerId: null,
    icon: null,
    app: {},
    meta,
    manifest: {
      name,
      description: '',
      seats: { min: max === 1 ? 1 : 2, max },
      daily: null,
      hasBot: max > 1,
      boards: [],
    },
    ...more,
  }) as unknown as GameSummary;

const cards: GameMeta = { category: 'cards', tags: ['solitaire'], length: 'quick' };
const board: GameMeta = { category: 'board', tags: ['in-a-row', 'classic'], length: 'medium' };
const list = [
  game('klondike', 'Klondike', { ...cards, aliases: ['patience seven'] }, 1),
  ...['b', 'c', 'd'].map((s) => game(s, `Deal ${s}`, cards, 1)),
  ...['e', 'f', 'g'].map((s) =>
    game(s, `Table ${s}`, { category: 'cards', tags: ['trick-taking'], length: 'long' }, 6),
  ),
  ...['h', 'i', 'j', 'k', 'l'].map((s, i) => game(s, `Row ${s}`, board, 2, { listedAt: i + 1 })),
];
const ask = (q = '', loved: string[] = [], games = list) =>
  appBrowser().ask(games, new URLSearchParams(q), loved);
const pick = (from: AppChoice[] | undefined, id: string) => from!.find((c) => c.id === id)!;
const group = (a: AppBrowse, id: string) => a.filter!.groups.find((g) => g.id === id)?.choices;

it('finds games as the website does', () => {
  for (const q of ['klondkie', 'patience seven', 'patience', 'card games', '6 players', 'solo']) {
    const got = ask(`q=${encodeURIComponent(q)}`).games;
    expect(got.length, q).toBeGreaterThan(0);
    expect(got, q).toEqual(browse(list, { q }).games.map((g) => g.slug));
  }
  expect(ask('q=patience').ideas[0]).toMatchObject({
    id: 'solitaire',
    count: 4,
    to: 'tag=solitaire',
    fresh: true,
  });
});

it('describes filters that lead to one another', () => {
  const start = ask();
  expect(start.filters).toBe('');
  expect(start.tabs.map((t) => t.id)).toEqual(['all', 'cards', 'board']);
  expect(start.tabs[0].on).toBe(true);
  expect(start.ideas.length).toBeGreaterThan(0);
  expect(start.filter!.groups.map((g) => g.id)).toEqual([
    'sort',
    'category',
    'players',
    'length',
    'ways',
    'tag',
    'style',
  ]);
  expect(group(start, 'ways')!.map((c) => c.id)).not.toContain('offline');
  expect(start.filter!.clear).toBeUndefined();

  const inCards = ask(pick(start.tabs, 'cards').to);
  expect(inCards).toMatchObject({ filters: 'category=cards', title: '7 games' });
  expect(inCards.about).toBeTruthy();
  expect(inCards.ideas).toEqual([]);

  const narrow = ask(pick(inCards.narrow, 'solitaire').to);
  expect(narrow.games).toHaveLength(4);
  expect(narrow.chosen).toEqual([]);
  expect(pick(narrow.tabs, 'board').to).toBe('category=board');
  expect(pick(group(narrow, 'category'), 'board').to).toBe('category=board');
  expect(pick(group(narrow, 'category'), 'cards').to).toBe('');

  const quick = ask(pick(group(narrow, 'length'), 'quick').to);
  expect(quick.chosen.map((c) => c.label)).toEqual(['Under 5 min']);
  expect(readBrowse(quick.chosen[0].to)).toEqual({ category: 'cards', tag: 'solitaire' });
  expect(quick.filter).toMatchObject({ count: 2, done: 'Show 4 games', clear: { to: '' } });

  expect(ask('category=board&sort=newest').games[0]).toBe('l');
  const typed = ask('q=deal&category=cards');
  expect(group(typed, 'sort')![0]).toMatchObject({ id: 'best', on: true, to: 'category=cards' });
});

it('offers a way out of an empty list', () => {
  const none = ask('q=zzzzzz');
  expect(none.empty).toMatchObject({
    text: 'Nothing matches “zzzzzz”.',
    action: { label: 'Clear search', to: '', fresh: true },
  });
  expect(none.empty!.ways!.choices.map((c) => c.id)).toEqual(['cards', 'board']);
  const tight = ask('category=board&players=solo');
  expect(tight.empty!.action).toEqual({ id: 'clear', label: 'Clear filters', to: '' });
  expect(tight.filter!.done).toBe('No games match');
});

it('offers favorites, collections, and similar games', () => {
  const mine = ask('', ['c', 'gone']);
  expect(mine.tabs[1]).toMatchObject({ id: 'favorites', to: 'favorites=1' });
  const only = ask('favorites=1', ['c', 'b']);
  expect(only.games).toEqual(['c', 'b']);
  expect(only.filter!.count).toBe(0);
  expect(group(only, 'sort')![0].label).toBe('Last added');
  expect(ask('favorites=1').empty).toMatchObject({
    title: 'No favorites yet',
    action: { label: 'See all games', to: '' },
  });
  expect(appBrowser().ask(list, new URLSearchParams('favorites=1'), null).filters).toBe('');

  const picked = list.map((g, i) => (i < 2 ? { ...g, collections: ['Old & new'] } : g));
  const set = ask(pick(group(ask('', [], picked), 'collection'), 'Old & new').to, [], picked);
  expect(set.games).toEqual(['klondike', 'b']);
  expect(set.chosen[0]).toMatchObject({ label: 'Old & new', to: '' });

  const alike = ask('like=klondike');
  expect(alike.title).toBe('Games like Klondike');
  expect(alike.chosen[0]).toMatchObject({ label: 'Like Klondike', to: '' });
});

it('opens the lists that pages of the site link to', () => {
  const [under] = appBrowser().finder(list).links!;
  const follow = (page: string) => ask(`page=${encodeURIComponent(page)}`);
  expect(pagePath({ tag: 'solitaire' }).startsWith(under)).toBe(true);
  expect(follow(pagePath({ tag: 'solitaire' })).chosen[0]).toMatchObject({
    label: 'Solitaire',
    to: '',
  });
  expect(follow(pagePath({ category: 'cards' }, { tag: 'solitaire' })).filters).toBe(
    'tag=solitaire&category=cards',
  );
  expect(follow('/browse/nope').filters).toBe('');
  expect(follow('/play/cards').filters).toBe('');
  expect(ask('category=cards', [], list.slice(0, 5)).chosen[0]).toMatchObject({
    label: 'Cards',
    to: '',
  });
});

it('ignores what it does not know and follows a changed catalog', () => {
  expect(ask('all=1&sort=popular&remixes=b&offline=1&color=red&tag=nope&q=%20').filters).toBe('');
  const short = ask('', [], list.slice(0, 5));
  expect(short).toMatchObject({ tabs: [], ideas: [] });
  expect(short.filter).toBeUndefined();

  const b = appBrowser();
  const q = new URLSearchParams('q=klondike');
  expect(b.ask(list, q).games).toEqual(['klondike']);
  expect(b.ask(list.slice(1), q).games).toEqual([]);
  for (let i = 0; i <= BUDGET.discovery.browseAnswers; i++)
    b.ask(list, new URLSearchParams(`collection=x${i}`));
  expect(b.finder(list).start.games).toHaveLength(list.length);
});

let a: Awaited<ReturnType<typeof arena>> | undefined;
afterEach(async () => {
  await a?.close();
  a = undefined;
});

it('serves searches over admitted games, with the player’s favorites', async () => {
  const one = defineGame({
    name: 'One',
    seats: 1,
    setup: () => ({ done: false }),
    moves: {
      go(s) {
        s.done = true;
      },
    },
    end: (s) => (s.done ? { winners: [0] } : null),
  });
  a = await arena({}, ['ann'], [favorites, mobile]);
  for (let i = 0; i < 13; i++) {
    const g = await a.publish(`g${i}`, one);
    Object.assign(g, { ownerId: null, meta: i % 2 ? cards : board });
    if (i < 12) g.app = {};
  }
  const catalog: AppCatalog = (await a.as(null)('/app/catalog')).body;
  expect(catalog.browse!.start.games).toHaveLength(12);
  expect((await a.as(null)('/app/catalog?for=chat')).body.browse).toBeUndefined();

  const path = catalog.browse!.path.replace('/api', '');
  const ann = a.as('ann');
  expect((await ann('/favorites/g3', { account: a.ids.ann, on: true })).status).toBe(200);
  expect((await ann(`${path}?favorites=1`)).body.games).toEqual(['g3']);
  expect((await a.as(null)(`${path}?favorites=1`)).body.filters).toBe('');
});
