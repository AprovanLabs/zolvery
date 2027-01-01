import { expect, it } from 'vitest';
import type { AppGame, Category } from 'zolvery/platform';
import { groups } from './groups';

const game = (name: string, category: Category | null, description = '') =>
  ({ slug: name.toLowerCase(), name, category, description }) as AppGame;

const catalog = {
  categories: [
    { id: 'word' as const, name: 'Word' },
    { id: 'board' as const, name: 'Board' },
  ],
  games: [
    game('Loose', null),
    game('Zed', 'board'),
    game('Kōnane', 'board', 'Jump over stones.'),
    game('Odd', 'dice'),
    game('Alpha', 'word'),
  ],
};
const names = (c: typeof catalog, q?: string) =>
  groups(c, q).map((g) => [g.name, g.games.map((x) => x.name)]);

it('lists every game once, by category and name', () => {
  expect(names(catalog)).toEqual([
    ['Word', ['Alpha']],
    ['Board', ['Kōnane', 'Zed']],
    ['Other games', ['Loose', 'Odd']],
  ]);
  expect(names({ categories: [], games: [game('B', null), game('A', null)] })).toEqual([
    ['All games', ['A', 'B']],
  ]);
});

it('finds games by name, description, or category', () => {
  expect(names(catalog, 'konane')).toEqual([['Board', ['Kōnane']]]);
  expect(names(catalog, 'board stones')).toEqual([['Board', ['Kōnane']]]);
  expect(names(catalog, 'nothing')).toEqual([]);
});
