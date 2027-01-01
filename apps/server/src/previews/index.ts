// Link previews: the words and picture a messenger shows for a shared address.
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import type { IncomingMessage } from 'node:http';
import { join } from 'node:path';
import {
  CATEGORIES,
  CATEGORY_INFO,
  can,
  type GameDetail,
  GUEST,
  isCategory,
  isTag,
  isTopPlace,
  type LinkPreview,
  type PlaceLink,
  PREVIEW_SIZE,
  placePath,
  readPlaceLink,
  readTableLink,
  type Summary,
  tablePath,
  tagInfo,
} from 'zolvery/platform';
import { ExecError, isDay, platformDay } from 'zolvery/runtime';
import { BOARDS } from '../boards/service';
import { defineFeature, serviceKey } from '../core/app';
import { isHash, namesIcon } from '../core/catalog';
import { BUDGET } from '../core/config';
import { type Body, fileBody, HttpError, IMMUTABLE, Reply } from '../core/http';
import { limiter } from '../core/limit';
import { unpackPixels } from '../core/png';
import { cache as remember } from '../core/shared';
import { isStoreError } from '../core/store';
import { MATCHES, type MatchRecord } from '../matches/service';
import { TABLES, type Tables } from '../tables/events';
import { clip } from '../tables/words';
import { drawPlace, drawSummary } from './draw';
import { GAME_CARD, GAME_ICON, ICON_SIDE, SITE_CARD } from './files';
import { placeWording, summarizePlace } from './place';
import { summarize, wording } from './summary';

export interface Previews {
  /** What an anonymous visitor's messenger shows for a page of the app. */
  of(url: URL): Promise<LinkPreview>;
}
export const PREVIEWS = serviceKey<Previews>('previews');

const SITE = { title: 'Zolvery', description: 'Small games to make and play.' };
const SITE_PATH = '/preview/site.png';
/** Raised when pictures are redrawn in a new style, so cached ones give way. */
const STYLE = 2;

const escapeHtml = (s: string) =>
  s.replace(
    /[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!,
  );

/** Puts a preview's tags at the top of the page's head, where every crawler looks. */
export function withTags(html: string, p: LinkPreview, asked?: URL): string {
  const meta = (attr: 'property' | 'name', key: string, value: string | number) =>
    `<meta ${attr}="${key}" content="${escapeHtml(String(value))}" />`;
  // Some crawlers send readers on to `og:url`, so it appears only when it loses nothing.
  const to = new URL(p.url);
  const same =
    p.kind !== 'site' && (!asked || (to.pathname === asked.pathname && to.search === asked.search));
  // Previews that name players stay out of search results.
  const personal = p.kind === 'table' || p.kind === 'place';
  const tags = [
    meta('name', 'description', p.description),
    meta('property', 'og:site_name', SITE.title),
    meta('property', 'og:type', 'website'),
    meta('property', 'og:title', p.title),
    meta('property', 'og:description', p.description),
    ...(same ? [meta('property', 'og:url', p.url)] : []),
    meta('property', 'og:image', p.image.url),
    meta('property', 'og:image:type', 'image/png'),
    meta('property', 'og:image:width', p.image.width),
    meta('property', 'og:image:height', p.image.height),
    meta('property', 'og:image:alt', p.image.alt),
    // Twitter reads the rest from the `og:` tags.
    meta('name', 'twitter:card', 'summary_large_image'),
    ...(personal ? [meta('name', 'robots', 'noindex')] : []),
  ].join('\n    ');
  const title = p.kind === 'site' ? SITE.title : personal ? p.title : `${p.title} · ${SITE.title}`;
  return html.replace(
    /<title>[^<]*<\/title>/,
    () => `<title>${escapeHtml(title)}</title>\n    ${tags}`,
  );
}

const isPublic = (g: GameDetail | null): g is GameDetail =>
  !!g && !g.private && !g.hidden && can(GUEST, 'game.view', g);

const decode = (s: string) => {
  try {
    return decodeURIComponent(s);
  } catch {
    return '';
  }
};

type Found = NonNullable<Awaited<ReturnType<Tables['read']>>>;

/** `value`, or `late` once `ms` have passed. */
function within<T>(value: Promise<T>, ms: number, late: T): Promise<T> {
  let timer: NodeJS.Timeout | undefined;
  const over = new Promise<T>((done) => {
    timer = setTimeout(done, ms, late);
    timer.unref();
  });
  return Promise.race([value, over]).finally(() => clearTimeout(timer));
}

const allows = (limit: (id: string) => void) => {
  try {
    limit('all');
    return true;
  } catch {
    return false;
  }
};

/** A failure that may pass, so the next request tries again. */
const passing = (e: unknown) =>
  (e instanceof ExecError && (e.kind === 'busy' || e.kind === 'engine')) ||
  isStoreError(e, 'conflict', 'unavailable', 'unknown');

export default defineFeature({
  name: 'previews',
  after: ['matches', 'tables'],
  setup(app) {
    const { origin, distDir } = app.config;
    const L = BUDGET.previews;
    const dir = join(distDir, 'games');
    const matches = app.services.get(MATCHES);
    const tables = app.services.get(TABLES);
    const boards = app.services.find(BOARDS);
    const drawn = limiter(L.perMinute, 60_000);
    const perClient = app.clientLimit(L.perClientMinute, 60_000);
    const asked = limiter(L.summariesPerMinute, 60_000);

    const builtIn = async (version: string) =>
      isHash(version) && !(await app.catalog.files?.urls(version));
    const cardOf = async (version: string) =>
      (await builtIn(version)) ? fileBody(join(dir, version, GAME_CARD)) : Promise.resolve(null);
    async function iconOf(version: string): Promise<Uint8Array | null> {
      if (!(await builtIn(version))) return null;
      const file = await readFile(join(dir, version, GAME_ICON)).catch(() => null);
      return file && unpackPixels(file, ICON_SIDE);
    }
    const image = (path: string, alt: string) => ({ url: origin + path, ...PREVIEW_SIZE, alt });
    const digestOf = async (version: string) =>
      (await builtIn(version)) ? (await app.catalog.icon(version))?.digest : undefined;
    const gameImage = async (g: GameDetail) => {
      if (!(await cardOf(g.version))) return image(SITE_PATH, g.manifest.name);
      const digest = await digestOf(g.version);
      const name = digest ? `${g.version}-${digest}` : g.version;
      return image(`/preview/game/${name}.png`, g.manifest.name);
    };

    const site = (): LinkPreview => ({
      kind: 'site',
      ...SITE,
      url: `${origin}/`,
      image: image(SITE_PATH, SITE.title),
    });

    async function ofGame(slug: string, q: URLSearchParams): Promise<LinkPreview> {
      const g = await app.catalog.get(slug);
      if (!isPublic(g)) return site();
      const { name, description, daily } = g.manifest;
      const want = q.get('mode') ?? '';
      const mode = /^[a-z]{1,16}$/.test(want) && (want !== 'daily' || daily) ? want : null;
      const today = !!daily && (mode === 'daily' || !daily.optional);
      return {
        kind: 'game',
        title: clip(today && daily?.optional ? `${name}: today's game` : name, 60),
        description: clip(
          description || (today ? 'A new game every day.' : 'Play on Zolvery.'),
          120,
        ),
        url: `${origin}/play/${encodeURIComponent(g.slug)}${mode ? `?mode=${mode}` : ''}`,
        image: await gameImage(g),
      };
    }

    const tableAt = async (id: string) => {
      const found = id ? await tables.read(GUEST, id) : null;
      return found && isPublic(found.game) ? found : null;
    };

    // Games' own summaries of one moment each. Undefined while unknown.
    const known = remember<string, Summary | null>(L.summaries);
    const asking = new Map<string, Promise<Summary | null | undefined>>();
    async function ownSummary(r: MatchRecord): Promise<Summary | null | undefined> {
      if (!r.match) return null;
      const key = `${r.id}:${r.version}:${r.match.seq}:${r.status}`;
      if (known.has(key)) return known.get(key);
      let work = asking.get(key);
      if (!work) {
        if (asking.size >= L.summarizing || !allows(asked)) return undefined;
        work = matches
          .summarize(r)
          .catch((e) => {
            if (passing(e)) return undefined;
            if (!(e instanceof HttpError))
              console.error(`No summary of ${r.game}: ${JSON.stringify(String(e))}`);
            return null;
          })
          .then((v) => {
            asking.delete(key);
            if (v !== undefined) known.set(key, v);
            return v;
          });
        asking.set(key, work);
      }
      return within(work, L.summaryMs, undefined);
    }

    // Everything a picture shows names it, so a new player or score gets a new address.
    const keyOf = (...shown: unknown[]) =>
      createHash('sha256')
        .update(JSON.stringify([STYLE, ...shown]))
        .digest('base64url')
        .slice(0, 16);

    async function stateOf({ brief, game, record }: Found) {
      const own = brief.match && record ? await ownSummary(record) : null;
      // Devices that run a match alone can write any label.
      const summary = summarize(brief, own, record?.match ? record.result?.label : undefined);
      const board = own?.board ?? null;
      const icon = board ? undefined : await digestOf(game.version);
      const key = keyOf(brief.id, game.version, summary, board, icon);
      return { summary, board, key, whole: own !== undefined };
    }

    async function ofTable(id: string, path: string): Promise<LinkPreview> {
      const found = await tableAt(id);
      if (!found) return site();
      const { brief } = found;
      const { summary, key } = await stateOf(found);
      const words = wording(summary);
      return {
        kind: 'table',
        ...words,
        // Keeping the turn in the address stops messengers reusing an earlier preview.
        url: origin + path,
        image: image(
          `/preview${tablePath(brief.id)}/${key}.png`,
          `${words.title}. ${words.description}`,
        ),
        table: brief,
        summary,
      };
    }

    function ofTopic(id: string): LinkPreview {
      const words = isCategory(id)
        ? { title: CATEGORIES[id], description: CATEGORY_INFO[id].about }
        : isTag(id)
          ? { title: tagInfo(id).name, description: tagInfo(id).about }
          : null;
      if (!words) return site();
      return { ...site(), kind: 'browse', ...words, url: `${origin}/browse/${id}` };
    }

    /** A place near the top of a public leaderboard as it stands now. */
    async function placeAt(link: PlaceLink) {
      const g = boards ? await app.catalog.get(link.game) : null;
      if (!boards || !isPublic(g)) return null;
      const board = g.manifest.boards.find((b) => b.id === link.board);
      if (!board) return null;
      const today = platformDay();
      const day = link.day && link.day < today ? link.day : today;
      const { me, total } = await boards.list(g.slug, board, {
        day,
        limit: 1,
        viewer: link.player,
      });
      if (!me || !isTopPlace(me)) return null;
      const place = summarizePlace(g.manifest.name, board, me, total, day);
      return { game: g, place, day, key: keyOf('place', g.version, place) };
    }

    async function ofPlace(link: PlaceLink): Promise<LinkPreview | null> {
      const found = await placeAt(link);
      if (!found) return null;
      const { game, place, day, key } = found;
      const words = placeWording(place);
      const at = [game.slug, link.board, link.player, day].map(encodeURIComponent).join('/');
      return {
        kind: 'place',
        ...words,
        url: origin + placePath({ ...link, game: game.slug }),
        image: image(`/preview/place/${at}/${key}.png`, `${words.title}. ${words.description}`),
      };
    }

    async function of(url: URL): Promise<LinkPreview> {
      const link = readTableLink(url.pathname, url.search);
      if (link) return ofTable(link.id, link.path);
      const place = readPlaceLink(url.pathname, url.search);
      const placed = place && (await ofPlace(place));
      if (placed) return placed;
      const [, page, id, ...rest] = url.pathname.split('/');
      if (!id || rest.some(Boolean)) return site();
      if (page === 'browse') return ofTopic(id);
      if (page === 'play' || page === 'boards') return ofGame(decode(id), url.searchParams);
      return site();
    }
    app.services.provide(PREVIEWS, { of });

    app.dress((url) => async (html) => {
      if (url.pathname.startsWith('/embed/')) return { html };
      try {
        const p = await of(url);
        const place = !!readPlaceLink(url.pathname, url.search);
        return {
          html: withTags(html, p, url),
          headers:
            /^\/(table|t)\//.test(url.pathname) || place
              ? { 'x-robots-tag': 'noindex' }
              : undefined,
        };
      } catch (e) {
        // The page matters more than its preview.
        console.error(e);
        return { html };
      }
    });

    app.route('GET /api/preview', ({ url }) => {
      const path = url.searchParams.get('path') ?? '/';
      const at = path.startsWith('/') && !path.startsWith('//') ? URL.parse(path, origin) : null;
      if (!at || at.origin !== new URL(origin).origin)
        throw new HttpError(400, 'Give a path on this site');
      return of(at);
    });

    const png = (body: Body | null, cache: string) => {
      if (!body) throw new HttpError(404, 'Not found');
      return new Reply(body, {
        'content-type': 'image/png',
        'cache-control': cache,
        'x-content-type-options': 'nosniff',
      });
    };
    const siteFile = () => fileBody(join(dir, SITE_CARD), false);
    const version = (file: string) => (file.endsWith('.png') ? file.slice(0, -4) : '');
    app.route(`GET ${SITE_PATH}`, async () => png(await siteFile(), 'public, max-age=86400'));
    app.route('GET /preview/game/:file', async ({ params }) => {
      const [v, asked, ...rest] = version(params.file).split('-');
      const card = rest.length ? null : await cardOf(v);
      const exact = namesIcon({ digest: card ? await digestOf(v) : undefined }, asked);
      return png(card, exact ? IMMUTABLE : 'no-cache');
    });

    // Drawn pictures, oldest first.
    const cache = new Map<string, Buffer>();
    const drawing = new Map<string, Promise<Buffer>>();
    let held = 0;
    interface Picture {
      key: string;
      draw(): Promise<Buffer>;
    }
    const iconFor = (v: string) => iconOf(v).catch(() => null);
    async function draw({ key, draw: paint }: Picture) {
      const body = await paint();
      cache.set(key, body);
      held += body.length;
      for (const [k, old] of cache) {
        if (held <= L.cacheBytes) break;
        cache.delete(k);
        held -= old.length;
      }
      return body;
    }
    function picture(req: IncomingMessage, state: Picture) {
      const hit = cache.get(state.key) ?? drawing.get(state.key);
      if (hit) return hit;
      perClient(req);
      drawn('all');
      const work = draw(state).finally(() => drawing.delete(state.key));
      drawing.set(state.key, work);
      return work;
    }

    /** Sends a drawn picture, or the game's usual one when it can't be drawn now. */
    async function send(
      req: IncomingMessage,
      game: GameDetail,
      file: string,
      what: Picture,
      whole = true,
    ) {
      try {
        const body = await picture(req, what);
        const exact = whole && version(file) === what.key;
        return png(body, exact ? 'public, max-age=86400' : 'no-cache');
      } catch (e) {
        if (!(e instanceof HttpError)) console.error(`No preview of ${game.slug}: ${e}`);
      }
      return png((await cardOf(game.version)) ?? (await siteFile()), 'no-cache');
    }

    app.route('GET /preview/table/:id/:file', async ({ params, req }) => {
      const found = await tableAt(params.id);
      if (!found) throw new HttpError(404, 'Not found');
      const { game } = found;
      const { summary, board, key, whole } = await stateOf(found);
      const paint = async () =>
        drawSummary(summary, board, board ? null : await iconFor(game.version));
      return send(req, game, params.file, { key, draw: paint }, whole);
    });

    app.route('GET /preview/place/:game/:board/:player/:day/:file', async ({ params, req }) => {
      const { game: slug, board, player, day } = params;
      const found = isDay(day) ? await placeAt({ game: slug, board, player, day }) : null;
      if (!found) throw new HttpError(404, 'Not found');
      const { game, place, key } = found;
      const paint = async () => drawPlace(place, await iconFor(game.version));
      return send(req, game, params.file, { key, draw: paint });
    });
  },
});
