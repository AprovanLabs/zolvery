import { expect, it } from 'vitest';
import type { GameSummary } from 'zolvery/platform';
import { filters, MANY, search } from './shelves';

const game = (i: number, min = 2, max = 2, daily: object | null = null) =>
  ({
    slug: `g${i}`,
    version: 'v',
    author: 'Zolvery',
    ownerId: null,
    icon: null,
    manifest: { name: `Game ${i}`, description: '', seats: { min, max }, daily },
  }) as unknown as GameSummary;
const catalog = (n: number, make = (i: number) => game(i, i % 2 ? 1 : 2, 2)) =>
  Array.from({ length: n }, (_, i) => make(i));

it('offers filters only for a long, mixed catalog', () => {
  expect(filters(catalog(MANY))).toEqual([]);
  expect(filters(catalog(MANY + 1, (i) => game(i)))).toEqual([]);
  const mixed = catalog(24, (i) => (i < 4 ? game(i, 1, 1, { attempts: 1 }) : game(i)));
  expect(filters(mixed).map((f) => [f.title, f.games.length])).toEqual([
    ['All', 24],
    ['Solo', 4],
    ['Multiplayer', 20],
    ['Daily', 4],
  ]);
});

it('puts an exact name first in search', () => {
  expect(search([game(12), game(1)], ' game  1 ').map((g) => g.slug)).toEqual(['g1', 'g12']);
});
