import { expect, it } from 'vitest';
import { sells, shellOf } from './shell';

const at = (
  path: string,
  more: {
    referrer?: string;
    agent?: string;
    framed?: boolean;
    was?: boolean;
    app?: boolean;
    known?: boolean;
  } = {},
) =>
  shellOf({
    url: new URL(path, 'https://zolvery.com'),
    referrer: more.referrer ?? '',
    agent: more.agent ?? 'Mozilla/5.0',
    framed: more.framed ?? false,
    installed: !!more.app,
    remember: (now) => now || !!more.was,
    known: (now) => now || !!more.known,
  });

it('sells only on the open web', () => {
  expect(sells(at('/'))).toBe(true);
  expect(at('/', { referrer: 'android-app://com.slack/' })).toBe('web');
  expect(at('/?shell=android')).toBe('store');
  expect(at('/play/x?shell=web&shell=android')).toBe('store');
  expect(at('/', { referrer: 'android-app://app.aprovan.zolvery/' })).toBe('store');
  expect(at('/', { agent: 'Mozilla/5.0 Mobile/15E148 ZolveryApp/1' })).toBe('store');
  expect(at('/plans', { was: true })).toBe('store');
  expect(at('/t/x', { app: true, known: true })).toBe('store');
  expect(at('/t/x', { known: true })).toBe('web');
  expect(at('/t/x', { app: true })).toBe('web');
  expect(at('/embed/x')).toBe('embed');
  expect(at('/plans', { framed: true })).toBe('embed');
  expect(sells('store') || sells('embed')).toBe(false);
});
