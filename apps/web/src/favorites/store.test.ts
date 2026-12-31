import { expect, it } from 'vitest';
import { FAVORITES_FULL, FAVORITES_MAX, type Favorites } from 'zolvery/platform';
import { createFavorites, toggled } from './store';

function world(local?: unknown) {
  const w = {
    local,
    blocked: false,
    down: false,
    account: 'ann',
    server: { ann: [] as string[], bo: [] as string[] } as Record<string, string[]>,
    calls: [] as string[],
  };
  const answer = async (call: string, change?: (l: string[]) => string[]): Promise<Favorites> => {
    w.calls.push(call);
    await Promise.resolve();
    if (w.down) throw new Error('Offline');
    if (change) w.server[w.account] = change(w.server[w.account]);
    return { account: w.account, games: w.server[w.account] };
  };
  const f = createFavorites({
    read: () => w.local,
    write: (games) => {
      if (!w.blocked) w.local = games.length ? [...games] : undefined;
    },
    get: () => answer('get'),
    adopt: (_, games) => answer('adopt', (l) => [...games.filter((g) => !l.includes(g)), ...l]),
    set: (_, slug, on) => answer(`${on ? '+' : '-'}${slug}`, (l) => [...toggled(l, slug, on)]),
    explain: (e) => (e as Error).message,
  });
  const settle = async () => {
    for (let i = 0; i < 20; i++) await Promise.resolve();
  };
  return { w, f, settle };
}

it('keeps favorites on the device without an account', () => {
  const { w, f } = world(['a', 7, 'a', '../x']);
  f.open(null);
  expect(f.get()).toMatchObject({ who: null, ready: true, games: ['a'] });
  f.set('b', true);
  expect(w.local).toEqual(['b', 'a']);
  f.set('a', false);
  f.set('b', false);
  expect(w.local).toBeUndefined();
  w.local = ['c'];
  f.reread();
  expect(f.get().games).toEqual(['c']);
  expect(w.calls).toEqual([]);
});

it('holds favorites in memory when the browser refuses storage', () => {
  const { w, f } = world();
  w.blocked = true;
  f.open(null);
  f.set('a', true);
  f.set('b', true);
  expect(f.get().games).toEqual(['b', 'a']);
});

it('follows renamed games and stops at the limit', () => {
  const { w, f } = world(['old', 'new', 'b']);
  f.open(null);
  f.learn([{ slug: 'new', formerly: ['old'] }]);
  expect(f.get().games).toEqual(['new', 'b']);
  expect(w.local).toEqual(['new', 'b']);
  w.local = Array.from({ length: FAVORITES_MAX }, (_, i) => `g${i}`);
  f.reread();
  f.set('more', true);
  expect(f.get().problem).toBe(FAVORITES_FULL);
  expect(f.get().games).toHaveLength(FAVORITES_MAX);
  f.dismiss();
  expect(f.get().problem).toBeNull();
});

it('carries device favorites into the account on signing in', async () => {
  const { w, f, settle } = world(['a', 'b']);
  w.server.ann = ['c'];
  f.open(null);
  f.open('ann');
  expect(f.get().ready).toBe(false);
  await settle();
  expect(f.get()).toMatchObject({ who: 'ann', ready: true, games: ['a', 'b', 'c'] });
  expect(w.local).toBeUndefined();
  expect(w.calls).toEqual(['adopt']);
  f.open(null);
  expect(f.get().games).toEqual([]);
});

it('keeps device favorites until they are carried over', async () => {
  const { w, f, settle } = world(['a']);
  w.down = true;
  f.open('ann');
  await settle();
  expect(f.get()).toMatchObject({ ready: true, failed: true });
  expect(w.local).toEqual(['a']);
  w.down = false;
  f.set('a', false);
  await settle();
  expect(w.calls).toEqual(['adopt', 'adopt', '-a']);
  expect(f.get()).toMatchObject({ failed: false, games: [] });
  expect(w.local).toBeUndefined();
});

it('shows changes at once, sends them in order, and undoes failures', async () => {
  const { w, f, settle } = world();
  f.open('ann');
  await settle();
  f.set('a', true);
  f.set('b', true);
  f.set('a', false);
  expect(f.get().games).toEqual(['b']);
  await settle();
  expect(w.calls).toEqual(['get', '+a', '+b', '-a']);
  expect(f.get().games).toEqual(['b']);

  w.down = true;
  f.set('c', true);
  await settle();
  expect(f.get()).toMatchObject({ games: ['b'], problem: 'Offline', failed: false });
  await f.load();
  expect(f.get()).toMatchObject({ games: ['b'], failed: false });

  w.down = false;
  w.server.ann = ['d', 'b'];
  await f.load();
  expect(f.get().games).toEqual(['d', 'b']);
});

it('never shows one account the favorites of another', async () => {
  const { w, f, settle } = world();
  w.server.ann = ['a'];
  w.server.bo = ['b'];
  f.open('ann');
  f.set('x', true);
  w.account = 'bo';
  f.open('bo');
  await settle();
  expect(f.get()).toMatchObject({ who: 'bo', games: ['b'] });
  expect(w.server.bo).toEqual(['b']);

  // Another tab signed in elsewhere.
  w.account = 'ann';
  await f.load();
  expect(f.get().games).toEqual(['b']);
  f.set('y', true);
  await settle();
  expect(f.get().problem).toMatch(/another account/);
});
