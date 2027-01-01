import { expect, it } from 'vitest';
import type { GameSummary, WidgetListing } from 'zolvery/platform';
import { choices, chosenIn, chosenPath, readable } from './choices';

const item = (slug: string, more: Partial<WidgetListing> = {}): WidgetListing => ({
  slug,
  name: slug,
  icon: `/preview/tile/${slug}-1.png`,
  path: `/play/${slug}`,
  ...more,
});
const game = (slug: string, icon: string | null = '/g.svg') =>
  ({ slug, icon, manifest: { name: slug } }) as GameSummary;

it('drops bad items and bad extras', () => {
  expect(readable(null)).toEqual([]);
  const list = readable([
    null,
    item('../x'),
    item('a', { icon: 'https://elsewhere.test/a.png', subtitle: 4 as never, section: '' }),
    item('a', { name: 'Again' }),
    item('b', { subtitle: 'x'.repeat(200) }),
  ]);
  expect(list.map((g) => g.slug)).toEqual(['a', 'b']);
  expect(list[0]).toMatchObject({ name: 'a', icon: null });
  expect(list[0].subtitle).toBeUndefined();
  expect(list[0].section).toBeUndefined();
  expect(list[1].subtitle).toHaveLength(80);
});

it('keeps entries and unknown games apart and follows the order of the list', () => {
  const mine = { section: 'Your games' };
  const cpu = { section: 'Against the computer' };
  const c = choices(
    [item('_latest', mine), item('b', cpu), item('a', cpu), item('c', cpu)],
    [game('a', null), game('z'), game('b')],
  );
  expect(c.sections.map((s) => [s.title, s.games.map((g) => g.slug)])).toEqual([
    ['Your games', ['_latest']],
    ['Against the computer', ['c']],
  ]);
  expect(c.games.map((g) => [g.slug, g.icon])).toEqual([
    ['b', '/g.svg'],
    ['a', '/preview/tile/a-1.png'],
  ]);
  expect(c.title).toBe('Against the computer');
});

it('takes a long list and gives games of several kinds one heading', () => {
  const long = Array.from({ length: 250 }, (_, i) => item(`g${i}`));
  expect(readable(long)).toHaveLength(200);
  const c = choices(
    [item('a', { section: 'Board' }), item('b', { section: 'Cards' })],
    [game('a'), game('b')],
  );
  expect(c.title).toBe('Against the computer');
});

it('reads the choice back from its address', () => {
  expect(chosenIn(chosenPath('_table_x1'))).toBe('_table_x1');
  for (const p of ['/widget/pick', '/widget/pick/', '/widget/pick/a/b', '/widget/a'])
    expect(chosenIn(p)).toBeNull();
});
