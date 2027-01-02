// Games stored on this device for offline play.
// Everything here is fetched without cookies, so it holds only what any guest can see.
import type { GameDetail, GameSummary, Session } from 'zolvery/platform';
import { DATA_KEY } from 'zolvery/runtime';
import { canPractice, localBlock } from '../src/play/model';
import { type FrameStored, frameOriginOf, isFrame, LIMITS, type SavedGame } from './shared';

export const LIBRARY = 'zolvery-games-1';
const INDEX = '/__library';
const ONLINE_ONLY = '/__online-only';
const FRAMES = '/__frames';

const HASH = '[0-9a-f]{32}';
const RULES = new RegExp(`^/g/${HASH}/rules\\.js$`);
// Built-in games' icons end in a digest of their contents.
const ICON = new RegExp(`^/g/${HASH}/icon(/[0-9a-f]{16})?$`);
const FRAME = new RegExp(`^/f/${HASH}$`);
const DATA = new RegExp(`^/g/(${HASH})/data/(${DATA_KEY})$`);
/** Stores a frame on its own origin. */
export type StoreFrames = (src: string) => Promise<FrameStored>;

export const isGameFile = (path: string) =>
  RULES.test(path) || ICON.test(path) || FRAME.test(path) || DATA.test(path);

const iconOf = (g: GameSummary) => (g.icon && ICON.test(g.icon) ? g.icon : null);

/** A failure in words for the player. */
export class LibraryError extends Error {}
class Gone extends LibraryError {}

type Fetch = (url: string, init?: RequestInit) => Promise<Response>;

/** Only the public fields, whatever else the server may add. */
export function publicGame(g: GameDetail): GameDetail {
  const { slug, version, author, ownerId, icon, manifest, frame, rules, guide, data, app } = g;
  return {
    slug,
    version,
    author,
    ownerId,
    icon,
    manifest,
    frame,
    rules,
    guide,
    ...(data === true ? { data } : {}),
    ...(app ? { app } : {}),
  };
}

/** A stored game with what the catalog now says about the phone apps. */
function admitted({ app: _, ...g }: GameDetail, { app }: GameSummary): GameDetail {
  return app ? { ...g, app } : g;
}

const summary = ({ frame, rules, guide, data, ...s }: GameDetail): GameSummary => s;
/** All of a game's undated data in one file. */
const packOf = (g: GameDetail) => g.rules.replace(/rules\.js$/, 'data.json');
/** Files kept on the app's origin. A separate frame origin keeps its own frames. */
const filesOf = (g: GameDetail) => [
  g.rules,
  ...(frameOriginOf(g.frame) ? [] : [g.frame]),
  ...(g.icon ? [g.icon] : []),
  ...(g.data ? [packOf(g)] : []),
];
/** Whether a guest may keep this game and play it on a device. */
const storable = (g: GameDetail) =>
  !g.hidden && !g.private && !localBlock(g) && RULES.test(g.rules) && isFrame(g.frame);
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

  /** Where the server last served frames from. */
  async function frameOrigin(): Promise<string | null> {
    const res = await (await open()).match(FRAMES);
    return res ? res.json() : null;
  }
  async function moved(origin: string | null) {
    if (origin === (await frameOrigin())) return;
    const cache = await open();
    if (origin) await cache.put(FRAMES, Response.json(origin));
    else await cache.delete(FRAMES);
  }
  /** Games that can be shown. One left on an earlier frame origin waits for a sync. */
  async function playable() {
    const origin = await frameOrigin();
    return (await read()).filter((g) => frameOriginOf(g.game.frame) === origin);
  }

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
    const used = new Set([INDEX, ONLINE_ONLY, FRAMES, ...next.flatMap((g) => filesOf(g.game))]);
    for (const req of await cache.keys())
      if (!used.has(new URL(req.url).pathname)) await cache.delete(req);
    return next;
  }

  async function storeFrame(src: string, frames?: StoreFrames) {
    const out: FrameStored = frames ? await frames(src) : { error: 'unreachable' };
    if ('bytes' in out) return out.bytes;
    if (out.error === 'too-large') throw new Gone('This game is too large to save.');
    if (out.error === 'missing' || out.error === 'refused')
      throw new Gone("This game isn't available offline.");
    if (out.error === 'quota') throw new LibraryError('This device has no room for more games.');
    throw new LibraryError("This game couldn't be saved. Try again.");
  }

  async function download(game: GameDetail, frames?: StoreFrames) {
    const cache = await open();
    let bytes = frameOriginOf(game.frame) ? await storeFrame(game.frame, frames) : 0;
    for (const path of filesOf(game)) {
      let res = await cache.match(path);
      if (!res) {
        res = await anonymous(path);
        const control = res.headers.get('cache-control') ?? '';
        if (res.status === 404 || res.status === 403)
          throw new Gone("This game isn't available offline.");
        if (res.status !== 200) throw new LibraryError("This game couldn't be saved. Try again.");
        const policy = res.headers.get('content-security-policy') ?? '';
        // The server moved on to another icon since it named this one.
        if (ICON.exec(path)?.[1] && control === 'no-cache')
          throw new LibraryError("This game couldn't be saved. Try again.");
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
    await moved(frameOriginOf(game.frame));
    game.icon = iconOf(game);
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

  async function put(
    slug: string,
    change: (old?: SavedGame) => Partial<SavedGame>,
    frames?: StoreFrames,
    most = LIMITS.kept,
  ) {
    const games = await read();
    const old = games.find((g) => g.game.slug === slug);
    const rest = without(games, slug);
    const next = { kept: old?.kept ?? false, at: now(), ...change(old) };
    if (next.kept && !old?.kept && rest.filter((g) => g.kept).length >= most)
      throw new LibraryError(`You can keep ${most} games. Remove one first.`);
    try {
      const game = await fetchGame(slug);
      const bytes = await download(game, frames);
      await write([{ game, bytes, ...next }, ...rest]);
    } catch (e) {
      await write(e instanceof Gone ? rest : games);
      throw e;
    }
    return playable();
  }

  return {
    list: playable,
    frameOrigin,

    save: (slug: string, keep?: boolean, frames?: StoreFrames, most = LIMITS.kept) =>
      serial(async () => {
        if (keep === false) {
          const games = await read();
          await write(games.map((g) => (g.game.slug === slug ? { ...g, kept: false } : g)));
          return playable();
        }
        const cap =
          Number.isInteger(most) && most > 0 ? Math.min(most, LIMITS.mostKept) : undefined;
        return put(slug, (old) => ({ kept: keep ?? old?.kept ?? false }), frames, cap);
      }),

    remove: (slug: string) =>
      serial(async () => {
        await write(without(await read(), slug));
        return playable();
      }),

    /**
     * Drops withdrawn games, fetches new versions and icons and frames the
     * browser evicted, and notes games played only online.
     */
    sync: (frames?: StoreFrames, held?: string[]) =>
      serial(async () => {
        const games = await read();
        const all = await api<GameSummary[]>('/api/games');
        if (games.length) {
          const { frameOrigin: now } = await api<Session>('/api/session');
          await moved(now ?? null);
        }
        const origin = await frameOrigin();
        const stored = held && new Set(held);
        const whole = (src: string) =>
          frameOriginOf(src) === origin && (!origin || !stored || stored.has(src));
        await markOnlineOnly(all.filter((g) => !g.hidden && !canPractice(g)).map((g) => g.slug));
        const live = new Map(all.map((g) => [g.slug, g]));
        const next: SavedGame[] = [];
        // After one failure to reach the frame origin, the rest wait for the next sync.
        let away = false;
        const reach: StoreFrames | undefined =
          frames &&
          (async (src) => {
            const out: FrameStored = away ? { error: 'unreachable' } : await frames(src);
            away ||= 'error' in out && out.error === 'unreachable';
            return out;
          });
        for (const saved of games) {
          const current = live.get(saved.game.slug);
          if (current?.hidden || (current && !canPractice(current))) continue;
          // The catalog lists only some games, so one missing from it is looked up.
          if (
            current?.version === saved.game.version &&
            iconOf(current) === saved.game.icon &&
            current.author === saved.game.author &&
            whole(saved.game.frame)
          ) {
            next.push({ ...saved, game: admitted(saved.game, current) });
            continue;
          }
          try {
            const game = await fetchGame(saved.game.slug);
            next.push({ ...saved, game, bytes: await download(game, reach) });
          } catch (e) {
            if (!(e instanceof Gone)) next.push(saved);
          }
        }
        await write(next);
        return playable();
      }),

    catalog: async () => (await playable()).map((g) => summary(g.game)),
    game: async (slug: string) =>
      (await playable()).find((g) => g.game.slug === slug)?.game ?? null,
    onlineOnly: async (slug: string) =>
      (await load<string>(ONLINE_ONLY)).includes(slug) ||
      (await load<SavedGame>(INDEX)).some((g) => g.game.slug === slug && !!localBlock(g.game)),
    async file(path: string) {
      const one = DATA.exec(path);
      if (one) {
        const pack = `/g/${one[1]}/data.json`;
        if (!(await read()).some((g) => filesOf(g.game).includes(pack))) return undefined;
        const all = await (await (await open()).match(pack))?.json();
        return all && Object.hasOwn(all, one[2]) ? Response.json(all[one[2]]) : undefined;
      }
      if (!(await read()).some((g) => filesOf(g.game).includes(path))) return undefined;
      return (await open()).match(path);
    },
  };
}
