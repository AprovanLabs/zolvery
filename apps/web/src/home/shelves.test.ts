import { expect, it } from 'vitest';
import type { GameSummary } from 'zolvery/platform';
import { arrange, byline, filters, MANY, search } from './shelves';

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
});
