import { describe, expect, it } from 'vitest';
import type { GameDetail } from 'zolvery/platform';
import { createLibrary, LIBRARY } from './library';
import { type FrameStored, LIMITS, ONLINE_ONLY } from './shared';
import { createWorker, kindOf } from './worker';

const ORIGIN = 'https://zolvery.test';
const pathOf = (r: RequestInfo | URL) =>
  new URL(r instanceof Request ? r.url : String(r), ORIGIN).pathname;

function memoryCaches() {
  const all = new Map<string, Map<string, Response>>();
  const open = async (name: string) => {
    if (!all.has(name)) all.set(name, new Map());
    const m = all.get(name)!;
    return {
      match: async (r: RequestInfo) => m.get(pathOf(r))?.clone(),
      put: async (r: RequestInfo, res: Response) => {
        m.delete(pathOf(r));
        m.set(pathOf(r), res);
      },
      delete: async (r: RequestInfo) => m.delete(pathOf(r)),
      keys: async () => [...m.keys()].map((k) => new Request(ORIGIN + k)),
    };
  };
  const store = {
    open,
    keys: async () => [...all.keys()],
    delete: async (n: string) => all.delete(n),
  } as unknown as CacheStorage;
  return { store, all };
}

const hash = (n: number) => n.toString(16).padStart(32, '0');
const game = (slug: string, n: number, more: object = {}) =>
  ({
    slug,
    version: hash(n),
    author: 'Zolvery',
    ownerId: null,
    icon: null,
    manifest: { name: slug, seats: { min: 1, max: 1 }, hasBot: false, daily: null },
    frame: `/f/${hash(n)}`,
    rules: `/g/${hash(n)}/rules.js`,
    guide: null,
    ...more,
  }) as unknown as GameDetail;

function world() {
  const w = {
    up: true,
    build: 'a',
    frames: null as string | null,
    policy: '',
    games: [game('one', 1)],
    /** Games only the signed-in viewer receives. */
    closed: [] as GameDetail[],
    control: 'public, max-age=31536000, immutable',
    calls: [] as { path: string; credentials?: string }[],
  };
  const fetch = async (input: Request | string, init?: RequestInit) => {
    if (!w.up) throw new TypeError('offline');
    const path = pathOf(input);
    w.calls.push({ path, credentials: init?.credentials });
    const mine = init?.credentials === 'omit' ? {} : { secret: 'private' };
    if (path === '/')
      return new Response(`<meta content="${w.build}" />`, {
        headers: w.policy
          ? { 'content-type': 'text/html', 'content-security-policy': w.policy }
          : {},
      });
    if (path === '/api/session')
      return Response.json({
        actor: { id: 'ada' },
        ...(w.frames ? { frameOrigin: w.frames } : {}),
      });
    if (path === '/api/games') return Response.json(w.games.map((g) => ({ ...g, ...mine })));
    if (path.startsWith('/api/games/')) {
      const seen = init?.credentials === 'omit' ? w.games : [...w.games, ...w.closed];
      const g = seen.find((x) => x.slug === path.split('/')[3]);
      return g ? Response.json({ ...g, ...mine }) : Response.json({}, { status: 404 });
    }
    if (path.endsWith('/data.json'))
      return Response.json({ 'maps/europe': [1, 2] }, { headers: { 'cache-control': w.control } });
    return new Response(path, {
      headers: {
        'cache-control': w.control,
        'content-security-policy': "sandbox allow-scripts; default-src 'none'",
      },
    });
  };
  return { w, fetch };
}

const req = (path: string, mode = 'cors', destination = '') => {
  const r = new Request(ORIGIN + path);
  Object.defineProperty(r, 'mode', { value: mode });
  Object.defineProperty(r, 'destination', { value: destination });
  return r;
};

function setup() {
  const { store, all } = memoryCaches();
  const { w, fetch } = world();
  const reached: boolean[] = [];
  const stale = { n: 0 };
  const make = (id = 'a') =>
    createWorker({
      build: { id, precache: [`/assets/${id}.js`], lazy: [] },
      origin: ORIGIN,
      caches: store,
      fetch,
      reach: (o) => reached.push(o),
      stale: () => void stale.n++,
      activate: async () => {},
    });
  return { store, all, w, fetch, reached, stale, make, worker: make() };
}

describe('routing', () => {
  const kind = (path: string, mode?: string, dest?: string, method = 'GET') =>
    kindOf(
      { url: new URL(path, ORIGIN).href, method, mode: mode ?? 'cors', destination: dest ?? '' },
      ORIGIN,
      new Set(),
    );

  it('leaves private and unrelated requests alone', () => {
    for (const p of ['/api/account', '/api/matches/1', '/api/games/one/today', '/api/games?x=1'])
      expect(kind(p)).toBeNull();
    expect(kind('/api/games', 'cors', '', 'POST')).toBeNull();
    expect(kind('https://elsewhere.test/api/games')).toBeNull();
    for (const p of ['/api/auth/signin', '/embed/one', '/health', '/robots.txt', '/f/x'])
      expect(kind(p, 'navigate', 'document')).toBeNull();
    expect(kind(`/f/${hash(1)}?embed=1`, 'navigate', 'iframe')).toBeNull();
  });

  it('handles pages, the catalog, and game files', () => {
    expect(kind(`/g/${hash(1)}/icon`)).toBe('file');
    expect(kind(`/g/${hash(1)}/icon/${'a'.repeat(16)}`)).toBe('file');
    expect(kind('/play/one?mode=local', 'navigate', 'document')).toBe('page');
    expect(kind('/api/games/one')).toBe('api');
    expect(kind('/api/games?app=android')).toBe('api');
    expect(kind('/api/games/one?app=ios')).toBe('api');
    for (const p of ['/api/games?app=tv', '/api/games?app=ios&x=1', '/api/session?app=ios'])
      expect(kind(p)).toBeNull();
    expect(kind(`/f/${hash(1)}`, 'navigate', 'iframe')).toBe('file');
  });
});

describe('worker', () => {
  it("keeps a saved game's data for offline play", async () => {
    const { worker, w, all } = setup();
    w.games = [game('one', 1, { data: true })];
    await worker.install();
    await worker.activate();
    expect((await worker.answer({ type: 'save', slug: 'one' })).ok).toBe(true);
    w.up = false;
    const res = await worker.handle(req(`/g/${hash(1)}/data/maps/europe`));
    expect(await res!.json()).toEqual([1, 2]);
    await expect(worker.handle(req(`/g/${hash(1)}/data/daily/2027-01-05`))).rejects.toThrow();
    await worker.answer({ type: 'remove', slug: 'one' });
    expect([...all.get(LIBRARY)!.keys()].some((k) => k.includes('data'))).toBe(false);
  });

  it('stores only anonymous copies and answers offline as a guest', async () => {
    const { worker, w, all, reached } = setup();
    await worker.install();
    await worker.activate();
    await worker.handle(req('/api/session'));
    await worker.handle(req('/api/games'));
    await worker.handle(req('/api/games/one'));
    expect((await worker.answer({ type: 'save', slug: 'one' })).ok).toBe(true);
    expect(w.calls.filter((c) => c.credentials !== 'omit')).toHaveLength(3);
    for (const m of all.values())
      for (const res of m.values()) expect(await res.clone().text()).not.toContain('private');

    w.up = false;
    expect(await (await worker.handle(req('/play/one', 'navigate', 'document')))!.text()).toContain(
      'content="a"',
    );
    expect(await (await worker.handle(req('/api/session')))!.json()).toMatchObject({
      actor: { id: null },
      offline: true,
      signIn: false,
    });
    expect(await (await worker.handle(req('/api/games')))!.json()).toHaveLength(1);
    expect((await worker.handle(req('/api/games/two')))!.status).toBe(503);
    expect(await (await worker.handle(req(`/f/${hash(1)}`)))!.text()).toBe(`/f/${hash(1)}`);

    w.up = true;
    expect(await (await worker.handle(req('/api/session')))!.json()).toEqual({
      actor: { id: 'ada' },
    });
    expect(reached).toEqual([true, false]);
  });

  it("answers a phone app offline with only that app's games", async () => {
    const { worker, w, stale } = setup();
    w.games = [game('one', 1, { app: {} }), game('two', 2)];
    for (const slug of ['one', 'two']) await worker.answer({ type: 'save', slug });
    const slugs = async (path: string) =>
      (await (await worker.handle(req(path)))!.json()).map((g: GameDetail) => g.slug).sort();

    // The app's catalog leaving out a game the browser keeps is no news.
    w.games = [w.games[0]];
    await (await worker.handle(req('/api/games?app=android')))!.json();
    await new Promise((r) => setTimeout(r, 5));
    expect(stale.n).toBe(0);

    w.up = false;
    expect(await slugs('/api/games?app=android')).toEqual(['one']);
    expect(await slugs('/api/games')).toEqual(['one', 'two']);
    expect((await worker.handle(req('/api/games/one?app=android')))!.status).toBe(200);
    expect((await worker.handle(req('/api/games/two?app=android')))!.status).toBe(404);

    // A sync follows changes to what the app offers.
    w.up = true;
    w.games = [game('one', 1), game('two', 2, { app: {} })];
    await worker.answer({ type: 'sync' });
    w.up = false;
    expect(await slugs('/api/games?app=android')).toEqual(['two']);
  });

  it('says when a stored game may have been withdrawn', async () => {
    const { worker, w, stale } = setup();
    const told = async (path: string) => {
      const before = stale.n;
      await (await worker.handle(req(path)))!.json();
      await new Promise((r) => setTimeout(r, 5));
      return stale.n > before;
    };
    expect(await told('/api/games/none')).toBe(false);
    await worker.answer({ type: 'save', slug: 'one' });
    for (const p of ['/api/games', '/api/games/one', '/api/games/none'])
      expect(await told(p)).toBe(false);
    w.games = [];
    expect(await told('/api/games')).toBe(true);
    expect(await told('/api/games/one')).toBe(true);
    w.closed = [game('one', 1, { private: true, unlisted: true })];
    expect(await told('/api/games/one')).toBe(true);
    expect(await worker.answer({ type: 'sync' })).toMatchObject({ games: [] });
    expect(await worker.answer({ type: 'save', slug: 'one' })).toMatchObject({ ok: false });
  });

  it("falls back on a proxy's 503 and passes the server's through", async () => {
    const { store, fetch } = setup();
    let reply: Response | undefined;
    const worker = createWorker({
      build: { id: 'a', precache: ['/assets/a.js'], lazy: [] },
      origin: ORIGIN,
      caches: store,
      fetch: async (input, init) => reply?.clone() ?? fetch(input, init),
      reach: () => {},
      activate: async () => {},
    });
    await worker.install();
    reply = Response.json({ error: 'Busy' }, { status: 503 });
    expect((await worker.handle(req('/api/session')))!.status).toBe(503);
    reply = new Response('Service Unavailable', { status: 503 });
    expect(await (await worker.handle(req('/api/session')))!.json()).toMatchObject({
      offline: true,
    });
  });

  it('keeps one earlier build and clears foreign caches', async () => {
    const { make, w, store, all } = setup();
    await store.open('workbox-precache');
    for (const id of ['a', 'b', 'c']) {
      w.build = id;
      await make(id).install();
      await make(id).activate();
    }
    expect([...all.keys()]).toEqual(['zolvery-app-b', 'zolvery-app-c']);
    w.up = false;
    expect(await (await make('c').handle(req('/assets/b.js')))!.text()).toBe('/assets/b.js');
  });

  it('follows a new policy of the same build', async () => {
    const { worker, w } = setup();
    const visit = () => worker.handle(req('/', 'navigate', 'document'));
    const offline = async () => {
      w.up = false;
      const res = (await visit())!;
      w.up = true;
      return res.headers.get('content-security-policy');
    };
    w.policy = "frame-src 'self'";
    await worker.install();
    w.policy = 'frame-src https://f.test';
    await visit();
    expect(await offline()).toBe('frame-src https://f.test');
    w.build = 'b';
    w.policy = 'frame-src https://g.test';
    await visit();
    expect(await offline()).toBe('frame-src https://f.test');
  });

  it('refuses to install against another build', async () => {
    const { make, all } = setup();
    await expect(make('b').install()).rejects.toThrow();
    expect(all.size).toBe(0);
  });
});

describe('library', () => {
  const lib = () => {
    const s = setup();
    let t = 0;
    return { ...s, lib: createLibrary(s.store, s.fetch, () => ++t) };
  };

  it('refuses hidden games, private files, and frames elsewhere', async () => {
    const { lib: l, w, all } = lib();
    w.games = [
      game('hidden', 1, { hidden: true }),
      game('far', 2, { frame: 'https://f.test/f/x' }),
    ];
    await expect(l.save('hidden')).rejects.toThrow();
    await expect(l.save('far')).rejects.toThrow();
    w.games = [game('one', 3)];
    w.control = 'private, no-store';
    await expect(l.save('one')).rejects.toThrow();
    expect([...all.get(LIBRARY)!.keys()]).toEqual(['/__library']);
  });

  it('drops old recent games but holds kept ones', async () => {
    const { lib: l, w, all } = lib();
    w.games = Array.from({ length: 10 }, (_, i) => game(`g${i}`, i));
    await l.save('g0', true);
    for (const g of w.games.slice(1)) await l.save(g.slug);
    const list = await l.list();
    expect(list).toHaveLength(LIMITS.recent + 1);
    expect(list.at(-1)!.game.slug).toBe('g0');
    expect(all.get(LIBRARY)!.has(`/f/${hash(1)}`)).toBe(false);
  });

  const daily = (d: object) => ({
    manifest: { name: 'x', seats: { min: 1, max: 1 }, hasBot: false, daily: d },
  });
  const authored = daily({ attempts: 1, generated: false });

  it('keeps only games that allow local play', async () => {
    const { lib: l, w, all } = lib();
    w.games = [
      game('seeded', 1, daily({ attempts: 1, generated: true, seeded: true })),
      game('optional', 2, daily({ attempts: 1, generated: true, optional: true })),
      game('authored', 3, authored),
      game('withheld', 4, { rules: '' }),
    ];
    await l.save('seeded');
    await l.save('optional');
    for (const slug of ['authored', 'withheld']) {
      await expect(l.save(slug)).rejects.toThrow('online only');
      expect(await l.onlineOnly(slug)).toBe(true);
    }
    expect(w.calls.some((c) => c.path.includes(hash(3)))).toBe(false);

    // A new version that disallows local play takes the old copy with it.
    w.games[0] = game('seeded', 5, authored);
    w.games[2] = game('authored', 6);
    expect((await l.sync()).map((g) => g.game.slug)).toEqual(['optional']);
    expect(all.get(LIBRARY)!.has(`/f/${hash(1)}`)).toBe(false);
    expect(await l.onlineOnly('seeded')).toBe(true);
    expect(await l.onlineOnly('authored')).toBe(false);
  });

  it('never serves a stored game that local play no longer allows', async () => {
    const { worker, w, store } = lib();
    const g = game('old', 7, authored);
    const cache = await store.open(LIBRARY);
    await cache.put('/__library', Response.json([{ game: g, kept: true, at: 1, bytes: 1 }]));
    await cache.put(g.rules, new Response('rules'));
    w.up = false;
    expect(await (await worker.handle(req('/api/games')))!.json()).toEqual([]);
    expect((await worker.handle(req('/api/games/old')))!.status).toBe(ONLINE_ONLY);
    await expect(worker.handle(req(g.rules))).rejects.toThrow();
  });

  it('follows new versions and withdrawals', async () => {
    const { lib: l, w, all } = lib();
    w.games = [game('one', 1), game('two', 2)];
    await l.save('one', true);
    await l.save('two');
    w.games = [game('one', 3)];
    const list = await l.sync();
    expect(list).toMatchObject([{ kept: true, game: { version: hash(3) } }]);
    expect([...all.get(LIBRARY)!.keys()].sort()).toEqual([
      '/__library',
      `/f/${hash(3)}`,
      `/g/${hash(3)}/rules.js`,
    ]);
  });

  it('follows a new icon of the same version', async () => {
    const { lib: l, w, all } = lib();
    const at = `/g/${hash(1)}/icon`;
    const [old, next] = [`${at}/${'a'.repeat(16)}`, `${at}/${'b'.repeat(16)}`];
    w.games = [game('one', 1, { icon: at })];
    await l.save('one', true);
    for (const icon of [old, next]) {
      w.games = [game('one', 1, { icon })];
      expect(await l.sync()).toMatchObject([{ kept: true, game: { icon } }]);
      expect(await (await l.file(icon))!.text()).toBe(icon);
    }
    const kept = [...all.get(LIBRARY)!.keys()];
    expect(kept).not.toContain(at);
    expect(kept).not.toContain(old);

    // An icon replaced during the download waits for the next sync.
    w.games = [game('one', 1, { icon: old })];
    w.control = 'no-cache';
    expect(await l.sync()).toMatchObject([{ kept: true, game: { icon: next } }]);
  });
});

describe('library with a separate frame origin', () => {
  const FAR = 'https://frames.zolvery.test';
  const far = (slug: string, n: number) => game(slug, n, { frame: `${FAR}/f/${hash(n)}` });
  const setupFar = () => {
    const s = setup();
    let t = 0;
    const held = new Set<string>();
    const f = { error: '', calls: 0 };
    const frames = async (src: string): Promise<FrameStored> => {
      f.calls++;
      if (f.error) return { error: f.error };
      held.add(src);
      return { bytes: 100 };
    };
    s.w.frames = FAR;
    s.w.games = [far('one', 1), far('two', 2)];
    return { ...s, held, f, frames, l: createLibrary(s.store, s.fetch, () => ++t) };
  };

  it('keeps frames there and names that origin offline', async () => {
    const { worker, w, all, held, frames } = setupFar();
    const a = await worker.answer({ type: 'save', slug: 'one' }, frames);
    expect(a).toMatchObject({ ok: true, frameOrigin: FAR });
    expect([...held]).toEqual([`${FAR}/f/${hash(1)}`]);
    expect([...all.get(LIBRARY)!.keys()].sort()).toEqual([
      '/__frames',
      '/__library',
      `/g/${hash(1)}/rules.js`,
    ]);
    expect(w.calls.some((c) => c.path.startsWith('/f/'))).toBe(false);
    w.up = false;
    expect(await (await worker.handle(req('/api/session')))!.json()).toMatchObject({
      frameOrigin: FAR,
      offline: true,
    });
  });

  it('keeps games through passing failures and drops refused ones', async () => {
    const { l, f, frames } = setupFar();
    await l.save('one', true, frames);
    for (const error of ['unreachable', 'quota']) {
      f.error = error;
      await expect(l.save('one', true, frames)).rejects.toThrow();
      expect(await l.list()).toHaveLength(1);
    }
    await expect(l.save('one', true)).rejects.toThrow();
    f.error = 'refused';
    await expect(l.save('one', true, frames)).rejects.toThrow("isn't available");
    expect(await l.list()).toEqual([]);
  });

  it('fetches evicted frames again', async () => {
    const { l, f, held, frames } = setupFar();
    await l.save('one', true, frames);
    await l.save('two', true, frames);
    f.calls = 0;
    await l.sync(frames, [...held]);
    expect(f.calls).toBe(0);
    held.clear();
    f.error = 'unreachable';
    expect(await l.sync(frames, [])).toHaveLength(2);
    expect(f.calls).toBe(1);
    f.error = '';
    expect(await l.sync(frames, [])).toHaveLength(2);
    expect(held.size).toBe(2);
  });

  it('moves saved games between origins and back', async () => {
    const { l, w, f, held, frames, all } = setupFar();
    w.frames = null;
    w.games = [game('one', 1)];
    await l.save('one', true, frames);
    w.frames = FAR;
    w.games = [far('one', 1)];
    f.error = 'unreachable';
    expect(await l.sync(frames)).toEqual([]);
    f.error = '';
    expect(await l.sync(frames)).toMatchObject([{ kept: true, game: far('one', 1) }]);
    expect(held.size).toBe(1);
    expect(all.get(LIBRARY)!.has(`/f/${hash(1)}`)).toBe(false);
    w.frames = null;
    w.games = [game('one', 1)];
    expect(await l.sync(frames)).toMatchObject([{ kept: true, game: game('one', 1) }]);
    expect(await l.frameOrigin()).toBeNull();
    expect(all.get(LIBRARY)!.has(`/f/${hash(1)}`)).toBe(true);
  });
});
