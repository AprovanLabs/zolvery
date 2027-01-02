import { expect, it, vi } from 'vitest';
import { GUEST } from 'zolvery/platform';
import {
  admits,
  clientIn,
  gameIn,
  internalIn,
  narrowed,
  offersHere,
  openWeb,
  platformOf,
  sells,
  shellOf,
} from './shell';

const around = (
  path: string,
  more: {
    referrer?: string;
    agent?: string;
    framed?: boolean;
    was?: boolean;
    app?: boolean;
    known?: boolean;
  } = {},
) => ({
  url: new URL(path, 'https://zolvery.com'),
  referrer: more.referrer ?? '',
  agent: more.agent ?? 'Mozilla/5.0',
  framed: more.framed ?? false,
  installed: !!more.app,
  remember: (now: boolean) => now || !!more.was,
  known: (now: boolean) => now || !!more.known,
});

const at = (...a: Parameters<typeof around>) => shellOf(around(...a));
const platform = (...a: Parameters<typeof around>) => platformOf(around(...a));

it('sells only on the open web', () => {
  expect(sells(at('/'))).toBe(true);
  expect(at('/', { referrer: 'android-app://com.slack/' })).toBe('web');
  expect(at('/?shell=android')).toBe('store');
  expect(at('/play/x?shell=web&shell=android')).toBe('store');
  expect(at('/', { referrer: 'android-app://app.aprovan.zolvery/' })).toBe('store');
  expect(at('/', { agent: 'Mozilla/5.0 Mobile/15E148 ZolveryApp/1' })).toBe('store');
  expect(at('/plans', { was: true })).toBe('store');
  expect(at('/t/x?shell=alert', { app: true, known: true })).toBe('store');
  expect(at('/t/x?shell=alert', { known: true })).toBe('web');
  expect(at('/t/x?shell=alert', { app: true })).toBe('web');
  // The installed web app shares storage with the Android app.
  expect(at('/', { app: true, known: true })).toBe('web');
  expect(at('/embed/x')).toBe('embed');
  expect(at('/plans', { framed: true })).toBe('embed');
  expect(sells('store') || sells('embed')).toBe(false);
});

it('knows which phone app limits what is offered', () => {
  expect(platform('/')).toBeNull();
  expect(platform('/?shell=android')).toBe('android');
  expect(platform('/', { referrer: 'android-app://app.aprovan.zolvery/' })).toBe('android');
  expect(platform('/t/x?shell=alert', { app: true, known: true })).toBe('android');
  expect(platform('/t/x?shell=alert', { known: true })).toBeNull();
  expect(platform('/', { app: true, known: true })).toBeNull();
  expect(platform('/embed/x?shell=android')).toBe('android');
  expect(platform('/embed/x?shell=android', { framed: true })).toBeNull();
  expect(platform('/', { agent: 'ZolveryApp/1' })).toBeNull();
  expect(platformOf(around('/'), 'ios')).toBe('ios');
});

it('narrows reads of the catalog and history', () => {
  expect(narrowed('/games', 'android')).toBe('/games?app=android');
  expect(narrowed('/games/chess', 'ios')).toBe('/games/chess?app=ios');
  expect(narrowed('/today', 'ios')).toBe('/today?app=ios');
  expect(narrowed('/players/p/matches?limit=10', 'ios')).toBe(
    '/players/p/matches?limit=10&app=ios',
  );
  expect(narrowed('/games/chess/boards', 'ios')).toBe('/games/chess/boards');
  expect(narrowed('/tables', 'ios')).toBe('/tables');
  expect(narrowed('/games', null)).toBe('/games');
  expect(narrowed('/games/chess', 'android', 'viewer')).toBe('/games/chess');
  expect(narrowed('/games', 'android', 'viewer')).toBe('/games?app=android');
  expect(narrowed('/games', 'android', 'page')).toBe('/games');
  expect(narrowed('/games/chess', 'android', false)).toBe('/games/chess?app=android');
  expect(gameIn('/games/a%20b')).toBe('a b');
  expect(gameIn('/games')).toBeNull();
  expect(gameIn('/games/%')).toBeNull();
});

it('offers only admitted games in a phone app', () => {
  const admitted = { ownerId: null, app: {} };
  expect(offersHere({ ownerId: null }, null)).toBe(true);
  expect(offersHere(admitted, 'android')).toBe(true);
  expect(offersHere({ ownerId: null }, 'android')).toBe(false);
  expect(offersHere({ ownerId: 'm', app: {} }, 'ios')).toBe(false);
});

it('keeps moderators tools for moderators in the Android app alone', () => {
  const mod = { ...GUEST, id: 'm', moderator: true };
  const player = { ...GUEST, id: 'p', maker: true };
  const guest = { ...mod, guest: { until: 1 } };
  expect(admits(true, GUEST, null)).toBe(true);
  expect(admits('staff', GUEST, null)).toBe(true);
  expect(admits(undefined, GUEST, 'ios')).toBe(true);
  expect(admits('staff', mod, 'android')).toBe(true);
  expect(admits(true, mod, 'android')).toBe(false);
  expect(admits('staff', mod, 'ios')).toBe(false);
  for (const who of [GUEST, player, guest, null])
    expect(admits('staff', who, 'android')).toBe(false);
});

it('counts only an ordinary browser as the open web', () => {
  const open = (...a: Parameters<typeof around>) => openWeb(around(...a), false, (now) => now);
  expect(open('/')).toBe(true);
  expect(open('/play/x?mode=daily', { referrer: 'android-app://com.slack/' })).toBe(true);
  expect(open('/', { known: true })).toBe(true);
  expect(open('/', { app: true })).toBe(true);
  expect(open('/signin?next=/')).toBe(true);
  expect(openWeb(around('/'), true, (now) => now)).toBe(false);
  expect(openWeb(around('/'), false, () => true)).toBe(false);
  expect(open('/?shell=android')).toBe(false);
  expect(open('/?shell=other')).toBe(false);
  expect(open('/t/x?shell=alert')).toBe(false);
  expect(open('/', { was: true })).toBe(false);
  expect(open('/', { agent: 'Mozilla/5.0 Mobile/15E148 ZolveryApp/1' })).toBe(false);
  expect(open('/', { referrer: 'android-app://app.aprovan.zolvery/' })).toBe(false);
  expect(open('/', { referrer: 'android-app://com.aprovan.zolvery/' })).toBe(false);
  expect(open('/', { app: true, known: true })).toBe(false);
  expect(open('/', { agent: 'Mozilla/5.0 (Linux; Android 15; Pixel; wv) Chrome/140' })).toBe(false);
  expect(open('/widget/pick')).toBe(false);
  expect(open('/widget')).toBe(false);
  expect(open('/chat/x')).toBe(false);
  expect(open('/play/x?from=widget')).toBe(false);
  expect(open('/signin?error=expired')).toBe(false);
  expect(open('/embed/x')).toBe(false);
  expect(open('/', { framed: true })).toBe(false);
});

it('names the client release flags are judged for', () => {
  const of = (...a: Parameters<typeof around>) => clientIn(around(...a), null, false, (n) => n);
  const web = { platform: 'web' };
  const other = { platform: 'other' };
  expect(of('/')).toEqual(web);
  expect(of('/', { known: true })).toEqual(web);
  expect(of('/t/x?shell=alert')).toEqual(web);
  expect(of('/signin?error=expired')).toEqual(web);
  expect(of('/?shell=android')).toEqual({ platform: 'android' });
  expect(of('/t/x?shell=alert', { app: true, known: true })).toEqual({ platform: 'android' });
  expect(of('/', { app: true, known: true })).toEqual({ platform: 'android' });
  expect(of('/', { agent: 'Mobile/15E148 ZolveryApp/1' })).toEqual({ platform: 'ios' });
  expect(of('/?shell=alert&shell=other')).toEqual(other);
  expect(of('/widget/pick')).toEqual(other);
  expect(of('/', { framed: true })).toEqual(other);
  expect(clientIn(around('/'), null, true, (n) => n)).toEqual(other);
  const app = { surface: 'app', platform: 'ios' as const, version: '1.2' };
  expect(clientIn(around('/'), app, true, (n) => n)).toEqual({ platform: 'ios', version: '1.2' });
  expect(clientIn(around('/'), { ...app, surface: 'chat' }, true, (n) => n)).toEqual(other);
});

it('names the channel of internal builds alone', () => {
  const channel = 'internal';
  const app = { surface: 'app', platform: 'ios' as const, version: '1.1' };
  const inside = around('/', { agent: 'Mobile/15E148 ZolveryApp/2 ZolveryChannel/internal' });
  expect(clientIn(inside, app, true, (n) => n)).toEqual({
    platform: 'ios',
    version: '1.1',
    channel,
  });
  expect(clientIn(inside, { ...app, surface: 'chat' }, true, (n) => n)).toEqual({
    platform: 'other',
  });
  const of = (path: string, more = {}) =>
    clientIn({ ...around(path, more), internal: true }, null, false, (n) => n);
  expect(of('/?shell=android')).toEqual({ platform: 'android', channel });
  expect(of('/', { app: true, known: true })).toEqual({ platform: 'android', channel });
  expect(of('/', { known: true })).toEqual({ platform: 'web' });
  expect(of('/widget/pick?shell=android', { framed: true })).toEqual({ platform: 'other' });

  const kept = new Map<string, string>();
  vi.stubGlobal('localStorage', {
    getItem: (k: string) => kept.get(k) ?? null,
    setItem: (k: string, v: string) => kept.set(k, v),
    removeItem: (k: string) => kept.delete(k),
  });
  const opens = (path: string) => internalIn(new URL(path, 'https://zolvery.com'));
  expect(opens('/?channel=internal')).toBe(false);
  expect(opens('/?shell=android&channel=internal')).toBe(true);
  expect(opens('/friends')).toBe(true);
  // The next launch of a store build forgets it.
  expect(opens('/?shell=android')).toBe(false);
  expect(opens('/friends')).toBe(false);
  vi.unstubAllGlobals();
});
