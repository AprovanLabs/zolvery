// Games stored on this device for offline play.
// Everything here is fetched without cookies, so it holds only what any guest can see.
import type { GameDetail, GameSummary } from 'zolvery/platform';
import { canPractice, localBlock } from '../src/play/model';
import { LIMITS, type SavedGame } from './shared';

export const LIBRARY = 'zolvery-games-1';
const INDEX = '/__library';
const ONLINE_ONLY = '/__online-only';

const HASH = '[0-9a-f]{32}';
const RULES = new RegExp(`^/g/${HASH}/rules\\.js$`);
const ICON = new RegExp(`^/g/${HASH}/icon$`);
const FRAME = new RegExp(`^/f/${HASH}$`);
export const isGameFile = (path: string) => RULES.test(path) || ICON.test(path) || FRAME.test(path);

/** A failure in words for the player. */
export class LibraryError extends Error {}
class Gone extends LibraryError {}

type Fetch = (url: string, init?: RequestInit) => Promise<Response>;

/** Only the public fields, whatever else the server may add. */
export function publicGame(g: GameDetail): GameDetail {
  const { slug, version, author, ownerId, icon, manifest, frame, rules, guide } = g;
  return { slug, version, author, ownerId, icon, manifest, frame, rules, guide };
}

const summary = ({ frame, rules, guide, ...s }: GameDetail): GameSummary => s;
const filesOf = (g: GameDetail) => [g.rules, g.frame, ...(g.icon ? [g.icon] : [])];
/** Whether a guest may keep this game and play it on a device. */
const storable = (g: GameDetail) =>
  !g.hidden && !localBlock(g) && RULES.test(g.rules) && FRAME.test(g.frame);
const gamePath = (slug: string) => `/api/games/${encodeURIComponent(slug)}`;

/** Newest first, with older unkept games dropped. */
export function trim(games: SavedGame[]): SavedGame[] {
  let recent = 0;
  return [...games].sort((a, b) => b.at - a.at).filter((g) => g.kept || ++recent <= LIMITS.recent);
}

export function createLibrary(store: CacheStorage, get: Fetch, now = Date.now) {
  const open = () => store.open(LIBRARY);

  const anonymous = (url: string, cache: RequestCache = 'default') =>
    get(url, { credentials: 'omit', redirect: 'error', cache }).catch(() => {
      throw new LibraryError("Can't reach Zolvery. Check your connection.");
    });

  async function api<T>(path: string): Promise<T> {
    const res = await anonymous(path, 'no-store');
    if ([401, 403, 404].includes(res.status)) throw new Gone("This game isn't available offline.");
    if (!res.ok) throw new LibraryError('Zolvery is busy. Try again in a moment.');
    if (/private/i.test(res.headers.get('cache-control') ?? ''))
      throw new Gone("This game isn't available offline.");
    return res.json();
  }

  async function load<T>(key: string): Promise<T[]> {
    const res = await (await open()).match(key);
    return res ? res.json() : [];
  }
  // Checked again on the way out, in case the rules for local play changed.
  const read = async () => (await load<SavedGame>(INDEX)).filter((g) => storable(g.game));

  async function markOnlineOnly(slugs: string[]) {
    const cache = await open();
    if (slugs.length)
      await cache.put(ONLINE_ONLY, Response.json(slugs.slice(0, LIMITS.onlineOnly)));
    else await cache.delete(ONLINE_ONLY);
  }
  async function mark(slug: string, only: boolean) {
    const list = await load<string>(ONLINE_ONLY);
    if (list.includes(slug) === only) return;
    await markOnlineOnly(only ? [slug, ...list] : list.filter((s) => s !== slug));
  }

  async function write(games: SavedGame[]) {
    const cache = await open();
    const next = trim(games);
    await cache.put(INDEX, Response.json(next));
    const used = new Set([INDEX, ONLINE_ONLY, ...next.flatMap((g) => filesOf(g.game))]);
    for (const req of await cache.keys())
      if (!used.has(new URL(req.url).pathname)) await cache.delete(req);
    return next;
  }

  async function download(game: GameDetail) {
    const cache = await open();
    let bytes = 0;
    for (const path of filesOf(game)) {
      let res = await cache.match(path);
      if (!res) {
        res = await anonymous(path);
        const control = res.headers.get('cache-control') ?? '';
        if (res.status === 404 || res.status === 403)
          throw new Gone("This game isn't available offline.");
        if (res.status !== 200) throw new LibraryError("This game couldn't be saved. Try again.");
        const policy = res.headers.get('content-security-policy') ?? '';
        if (
          !/\bpublic\b/.test(control) ||
          !/\bimmutable\b/.test(control) ||
          (FRAME.test(path) && !policy.startsWith('sandbox allow-scripts;'))
        )
          throw new Gone("This game isn't available offline.");
      }
      const body = await res.blob();
      bytes += body.size;
      if (bytes > LIMITS.gameBytes) throw new Gone('This game is too large to save.');
      await cache.put(path, new Response(body, { headers: res.headers }));
    }
    return bytes;
  }

  async function fetchGame(slug: string) {
    const raw = await api<GameDetail>(gamePath(slug));
    const blocked = !raw.hidden && raw.slug === slug && !!localBlock(raw);
    await mark(slug, blocked);
    if (blocked) throw new Gone('This game is played online only.');
    if (raw.slug !== slug || !storable(raw)) throw new Gone("This game isn't available offline.");
    const game = publicGame(raw);
    if (game.icon && !ICON.test(game.icon)) game.icon = null;
    return game;
  }

  // One change at a time, so the index and the files agree.
  let queue: Promise<unknown> = Promise.resolve();
  const serial = <T>(fn: () => Promise<T>): Promise<T> => {
    const run = queue.then(fn);
    queue = run.catch(() => {});
    return run;
  };

  const without = (games: SavedGame[], slug: string) => games.filter((g) => g.game.slug !== slug);

  async function put(slug: string, change: (old?: SavedGame) => Partial<SavedGame>) {
    const games = await read();
    const old = games.find((g) => g.game.slug === slug);
    const rest = without(games, slug);
    const next = { kept: old?.kept ?? false, at: now(), ...change(old) };
    if (next.kept && !old?.kept && rest.filter((g) => g.kept).length >= LIMITS.kept)
      throw new LibraryError(`You can keep ${LIMITS.kept} games. Remove one first.`);
    try {
      const game = await fetchGame(slug);
      const bytes = await download(game);
      return await write([{ game, bytes, ...next }, ...rest]);
    } catch (e) {
      await write(e instanceof Gone ? rest : games);
      throw e;
    }
  }

  return {
    list: read,

    save: (slug: string, keep?: boolean) =>
      serial(async () => {
        if (keep === false) {
          const games = await read();
          return write(games.map((g) => (g.game.slug === slug ? { ...g, kept: false } : g)));
        }
        return put(slug, (old) => ({ kept: keep ?? old?.kept ?? false }));
      }),

    remove: (slug: string) => serial(async () => write(without(await read(), slug))),

    /** Drops withdrawn games, fetches new versions, and notes games played only online. */
    sync: () =>
      serial(async () => {
        const games = await read();
        const all = await api<GameSummary[]>('/api/games');
        await markOnlineOnly(all.filter((g) => !g.hidden && !canPractice(g)).map((g) => g.slug));
        const live = new Map(all.map((g) => [g.slug, g]));
        const next: SavedGame[] = [];
        for (const saved of games) {
          const current = live.get(saved.game.slug);
          if (current?.hidden || (current && !canPractice(current))) continue;
          // The catalog lists only some games, so one missing from it is looked up.
          if (current?.version === saved.game.version && current.author === saved.game.author) {
            next.push(saved);
            continue;
          }
          try {
            const game = await fetchGame(saved.game.slug);
            next.push({ ...saved, game, bytes: await download(game) });
          } catch (e) {
            if (!(e instanceof Gone)) next.push(saved);
          }
        }
        return write(next);
      }),

    catalog: async () => (await read()).map((g) => summary(g.game)),
    game: async (slug: string) => (await read()).find((g) => g.game.slug === slug)?.game ?? null,
    onlineOnly: async (slug: string) =>
      (await load<string>(ONLINE_ONLY)).includes(slug) ||
      (await load<SavedGame>(INDEX)).some((g) => g.game.slug === slug && !!localBlock(g.game)),
    async file(path: string) {
      if (!(await read()).some((g) => filesOf(g.game).includes(path))) return undefined;
      return (await open()).match(path);
    },
  };
}
