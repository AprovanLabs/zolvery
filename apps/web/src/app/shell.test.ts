import { expect, it } from 'vitest';
import { gameIn, narrowed, offeredIn, offersHere, platformOf, sells, shellOf } from './shell';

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
  expect(at('/t/x', { app: true, known: true })).toBe('store');
  expect(at('/t/x', { known: true })).toBe('web');
  expect(at('/t/x', { app: true })).toBe('web');
  expect(at('/embed/x')).toBe('embed');
  expect(at('/plans', { framed: true })).toBe('embed');
  expect(sells('store') || sells('embed')).toBe(false);
});

it('offers what asks for money only on the open web', () => {
  const paid = { sells: true };
  const offered = (x: Parameters<typeof offeredIn>[0], where: ReturnType<typeof around>) =>
    offeredIn(x, shellOf(where), platformOf(where));
  expect(offered(paid, around('/'))).toBe(true);
  expect(offered(paid, around('/?shell=android'))).toBe(false);
  expect(offered(paid, around('/', { agent: 'ZolveryApp/1' }))).toBe(false);
  expect(offered(paid, around('/', { framed: true }))).toBe(false);
  expect(offeredIn(paid, shellOf({ ...around('/'), hosted: true }), null)).toBe(false);
  expect(offeredIn(paid, shellOf({ ...around('/'), hosted: true }), 'ios')).toBe(false);
  expect(offered({ webOnly: true }, around('/?shell=android'))).toBe(false);
  expect(offered({}, around('/?shell=android'))).toBe(true);
});

it('knows which phone app limits what is offered', () => {
  expect(platform('/')).toBeNull();
  expect(platform('/?shell=android')).toBe('android');
  expect(platform('/', { referrer: 'android-app://app.aprovan.zolvery/' })).toBe('android');
  expect(platform('/t/x', { app: true, known: true })).toBe('android');
  expect(platform('/t/x', { known: true })).toBeNull();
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
