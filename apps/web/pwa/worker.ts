// Caching rules of the service worker. See README.md.
import {
  APP_PARAM,
  type GameSummary,
  GUEST,
  gatewayDown,
  inApp,
  isAppPlatform,
  OFFLINE_HEADER,
  type Session,
} from 'zolvery/platform';
import { platformDay } from 'zolvery/runtime';
import { createLibrary, isGameFile, LIBRARY, LibraryError, type StoreFrames } from './library';
import { type Answer, type Ask, type Build, ONLINE_ONLY } from './shared';

const APP = 'zolvery-app-';
const SHELL = '/';
const WAIT_MS = 5000;
/** After a failure, answer from this device at once for this long. */
const DOWN_MS = 10_000;

const SERVER = /^\/(api|g|f|embed|preview|\.well-known)(\/|$)|^\/health$/;
const GAME = /^\/api\/games\/([^/]+)$/;

const isCatalog = (path: string) => path === '/api/games' || GAME.test(path);
/** Whether a query only narrows the catalog to a phone app's. */
const narrows = (url: URL) =>
  isCatalog(url.pathname) &&
  [...url.searchParams.keys()].join() === APP_PARAM &&
  isAppPlatform(url.searchParams.get(APP_PARAM));

export type Kind = 'page' | 'asset' | 'api' | 'file' | null;

/** How a request is handled. Null leaves it to the browser untouched. */
export function kindOf(
  req: { url: string; method: string; mode: string; destination: string },
  origin: string,
  files: ReadonlySet<string>,
): Kind {
  const url = new URL(req.url);
  if (req.method !== 'GET' || url.origin !== origin) return null;
  const path = url.pathname;
  if (req.mode === 'navigate' && req.destination === 'document')
    return SERVER.test(path) || /\.[a-z0-9]+$/i.test(path) ? null : 'page';
  if (url.search) return narrows(url) ? 'api' : null;
  if (path.startsWith('/assets/') || files.has(path)) return 'asset';
  if (path === '/api/session' || isCatalog(path)) return 'api';
  return isGameFile(path) ? 'file' : null;
}

const offlineJson = (value: unknown, status = 200) =>
  Response.json(value, {
    status,
    headers: { [OFFLINE_HEADER]: '1', 'cache-control': 'no-store' },
  });

export const offlineSession = (frameOrigin: string | null = null): Session => ({
  actor: GUEST,
  day: platformDay(),
  frameOrigin,
  signIn: false,
  offline: true,
});

export interface Env {
  build: Build;
  origin: string;
  caches: CacheStorage;
  fetch: (input: Request | string, init?: RequestInit) => Promise<Response>;
  /** Tells open pages that the connection changed. */
  reach: (offline: boolean) => void;
  /** Tells open pages that a stored game may have been withdrawn. */
  stale?: (slug?: string) => void;
  activate: () => Promise<void>;
  waitMs?: number;
}

export function createWorker(env: Env) {
  const { build, caches } = env;
  const name = APP + build.id;
  const files = new Set([...build.precache, ...build.lazy]);
  const library = createLibrary(caches, (url, init) => env.fetch(url, init));
  let downUntil = 0;
  let offline = false;

  const setOffline = (next: boolean) => {
    downUntil = next ? Date.now() + DOWN_MS : 0;
    if (next !== offline) env.reach(next);
    offline = next;
  };

  const appCaches = async () => (await caches.keys()).filter((k) => k.startsWith(APP));

  async function asset(path: string, req: Request) {
    const own = await caches.open(name);
    const hit = await own.match(path);
    if (hit) return hit;
    if (path.startsWith('/assets/')) {
      // Hashed files of another build, for tabs still running it.
      for (const k of await appCaches()) {
        const other = k !== name && (await (await caches.open(k)).match(path));
        if (other) return other;
      }
    }
    const res = await env.fetch(req);
    if (files.has(path) && res.status === 200 && res.type === 'basic')
      await own.put(path, res.clone()).catch(() => {});
    return res;
  }

  /** The network's answer, or null when it can't be reached in time. */
  async function network(req: Request): Promise<Response | null> {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const late = new Promise<null>((r) => {
      timer = setTimeout(() => r(null), env.waitMs ?? WAIT_MS);
    });
    try {
      return await Promise.race([env.fetch(req), late]);
    } catch {
      return null;
    } finally {
      clearTimeout(timer);
    }
  }

  const ours = async (res: Response) =>
    (await res.clone().text()).includes(`content="${build.id}"`);
  const policy = (res: Response) => res.headers.get('content-security-policy');

  /** Takes the new policy when the server moves frames without a new build. */
  async function follow(res: Response) {
    const cache = await caches.open(name);
    const held = await cache.match(SHELL);
    if (!held || !policy(res) || policy(res) === policy(held)) return;
    const shell = await env.fetch(SHELL, { credentials: 'omit', cache: 'reload' });
    if (shell.status === 200 && !shell.redirected && (await ours(shell)))
      await cache.put(SHELL, shell);
  }

  async function page(req: Request) {
    const res = await network(req);
    if (res && !gatewayDown(res)) {
      downUntil = 0;
      if (res.status === 200 && res.headers.get('content-type')?.startsWith('text/html'))
        await follow(res).catch(() => {});
      return res;
    }
    const shell = await (await caches.open(name)).match(SHELL);
    if (!shell) return res ?? Response.error();
    setOffline(true);
    return shell;
  }

  const slugOf = (path: string) => {
    try {
      return decodeURIComponent(GAME.exec(path)![1]);
    } catch {
      return '';
    }
  };

  /** Has pages check stored games that an answer suggests are gone. Nothing of it is kept. */
  async function watch(path: string, res: Response, narrow: boolean) {
    // A phone app's catalog leaves out games the browser may keep.
    const saved = (await library.list())
      .filter((g) => !narrow || inApp(g.game))
      .map((g) => g.game.slug);
    if (!saved.length) return;
    if (path === '/api/games') {
      if (!res.ok) return;
      const live = new Set(((await res.json()) as GameSummary[]).map((g) => g.slug));
      if (saved.some((s) => !live.has(s))) env.stale?.();
      return;
    }
    const slug = slugOf(path);
    if (!saved.includes(slug)) return;
    // Only moderators and makers still receive an unlisted game.
    const gone =
      [401, 403, 404].includes(res.status) ||
      (res.ok && !!((await res.json()) as GameSummary).private);
    if (gone) env.stale?.(slug);
  }

  async function fallback(path: string, narrow: boolean): Promise<Response> {
    if (path === '/api/session') return offlineJson(offlineSession(await library.frameOrigin()));
    const shown = (g: GameSummary) => !narrow || inApp(g);
    if (path === '/api/games') return offlineJson((await library.catalog()).filter(shown));
    const slug = slugOf(path);
    const stored = await library.game(slug);
    if (stored && !shown(stored)) return offlineJson({ error: 'Not found' }, 404);
    const game = stored;
    if (!game && (await library.onlineOnly(slug)))
      return offlineJson({ error: 'This game needs a connection.' }, ONLINE_ONLY);
    return game
      ? offlineJson(game)
      : offlineJson({ error: "This game isn't saved on this device." }, 503);
  }

  async function api(path: string, req: Request, narrow: boolean) {
    // The session is what the app polls to notice the connection is back.
    const probe = path === '/api/session';
    if (!probe && Date.now() < downUntil) return fallback(path, narrow);
    const res = await network(req);
    if (res && !gatewayDown(res)) {
      setOffline(false);
      if (!probe && env.stale) watch(path, res.clone(), narrow).catch(() => {});
      return res;
    }
    setOffline(true);
    return fallback(path, narrow);
  }

  async function file(path: string, req: Request) {
    return (await library.file(path)) ?? env.fetch(req);
  }

  return {
    /** Stores this build. Fails if the server has already moved to another one. */
    async install() {
      const cache = await caches.open(name);
      const get = async (path: string) => {
        const res = await env.fetch(path, { credentials: 'omit', cache: 'reload' });
        if (res.status !== 200 || res.redirected) throw new Error(`Can't store ${path}`);
        return res;
      };
      try {
        const shell = await get(SHELL);
        if (!(await ours(shell))) throw new Error('Another build is live');
        await cache.put(SHELL, shell);
        for (const path of build.precache) {
          let res: Response | undefined;
          if (path.startsWith('/assets/'))
            for (const k of await appCaches())
              if (k !== name) res ??= await (await caches.open(k)).match(path);
          await cache.put(path, res ?? (await get(path)));
        }
      } catch (e) {
        await caches.delete(name);
        throw e;
      }
    },

    /** Keeps one earlier build for open tabs and clears everything else. */
    async activate() {
      const earlier = (await appCaches()).filter((k) => k !== name);
      const keep = new Set([name, LIBRARY, ...earlier.slice(-1)]);
      for (const k of await caches.keys()) if (!keep.has(k)) await caches.delete(k);
    },

    handle(req: Request): Promise<Response> | null {
      const { pathname: path, search } = new URL(req.url);
      switch (kindOf(req, env.origin, files)) {
        case 'page':
          return page(req);
        case 'asset':
          return asset(path, req);
        case 'api':
          return api(path, req, !!search);
        case 'file':
          return file(path, req);
        default:
          return null;
      }
    },

    async answer(ask: Ask, frames?: StoreFrames): Promise<Answer> {
      try {
        let games: Awaited<ReturnType<typeof library.list>> = [];
        if (ask.type === 'activate') await env.activate();
        if (ask.type === 'list') games = await library.list();
        if (ask.type === 'save')
          games = await library.save(String(ask.slug), ask.keep, frames, ask.most);
        if (ask.type === 'remove') games = await library.remove(String(ask.slug));
        if (ask.type === 'sync')
          games = await library.sync(frames, Array.isArray(ask.held) ? ask.held : undefined);
        const frameOrigin = await library.frameOrigin();
        if (ask.type === 'build')
          return { ok: true, build: build.id, games, frameOrigin, push: true };
        return { ok: true, build: build.id, games, frameOrigin };
      } catch (e) {
        return {
          ok: false,
          error: e instanceof LibraryError ? e.message : "This game couldn't be saved.",
        };
      }
    },
  };
}
