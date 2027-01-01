import { expect, it } from 'vitest';
import type { WidgetListing } from 'zolvery/platform';
import { inviting, toApp } from './pairing';

const item = (slug: string, section?: string): WidgetListing => ({
  slug,
  name: slug,
  icon: null,
  path: '/tables',
  section,
});

it('leads a list without entries to pairing', () => {
  const offer = { open: false, entry: item('_latest', 'Mine'), rest: 'Others' };
  expect(inviting([item('a')], offer).map((g) => [g.slug, g.section])).toEqual([
    ['_latest', 'Mine'],
    ['a', 'Others'],
  ]);
  const paired = [item('_table_1', 'Mine'), item('a')];
  expect(inviting(paired, offer)).toBe(paired);
  const plain = [item('a')];
  expect(inviting(plain, { open: false })).toBe(plain);
  expect(inviting(plain, null)).toBe(plain);
});

it('addresses only the Android app', () => {
  expect(toApp('paired', { code: 'abc' })).toBe(
    'intent://widget/paired?code=abc#Intent;scheme=app.aprovan.zolvery;package=app.aprovan.zolvery;end',
  );
  expect(toApp('cancel')).toMatch(/^intent:\/\/widget\/cancel#Intent;/);
});
