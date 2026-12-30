// Link previews: the words and picture a messenger shows for a shared address.
import { existsSync } from 'node:fs';
import type { IncomingMessage } from 'node:http';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import {
  can,
  type GameDetail,
  GUEST,
  type LinkPreview,
  PREVIEW_SIZE,
  type Sketcher,
  tablePath,
  turnKey,
} from 'zolvery/platform';
import { defineFeature, serviceKey } from '../core/app';
import { isHash } from '../core/catalog';
import { BUDGET } from '../core/config';
import { type Body, fileBody, HttpError, IMMUTABLE, Reply } from '../core/http';
import { limiter } from '../core/limit';
import { MATCHES, type MatchRecord } from '../matches/service';
import { TABLES } from '../tables/events';
import { details, headline } from '../tables/words';
import { drawable, drawSketch } from './draw';
import { GAME_CARD, SITE_CARD, SKETCHES_FILE } from './files';

export interface Previews {
  /** What an anonymous visitor's messenger shows for a page of the app. */
  of(url: URL): Promise<LinkPreview>;
}
export const PREVIEWS = serviceKey<Previews>('previews');

const SITE = { title: 'Zolvery', description: 'Small games to make and play.' };
const SITE_PATH = '/preview/site.png';

const escapeHtml = (s: string) =>
  s.replace(
    /[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!,
  );
const clip = (s: string, max: number) => {
  const one = s.replace(/\s+/g, ' ').trim();
  return one.length > max ? `${one.slice(0, max - 1).trimEnd()}…` : one;
};

/** Puts a preview's tags at the top of the page's head, where every crawler looks. */
export function withTags(html: string, p: LinkPreview, asked?: URL): string {
  const meta = (attr: 'property' | 'name', key: string, value: string | number) =>
    `<meta ${attr}="${key}" content="${escapeHtml(String(value))}" />`;
  // Some crawlers send readers on to `og:url`, so it appears only when it loses nothing.
  const to = new URL(p.url);
  const same =
    p.kind !== 'site' && (!asked || (to.pathname === asked.pathname && to.search === asked.search));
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
    meta('name', 'twitter:card', 'summary_large_image'),
    meta('name', 'twitter:title', p.title),
    meta('name', 'twitter:description', p.description),
    meta('name', 'twitter:image', p.image.url),
    ...(p.kind === 'table' ? [meta('name', 'robots', 'noindex')] : []),
  ].join('\n    ');
  const title = p.kind === 'site' ? SITE.title : `${p.title} · ${SITE.title}`;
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

/** Builds the feature. Tests pass their own sketches. */
export function previewsFeature(given?: Record<string, Sketcher>) {
  return defineFeature({
    name: 'previews',
    after: ['matches', 'tables'],
    async setup(app) {
      const { origin, distDir } = app.config;
      const L = BUDGET.previews;
      const dir = join(distDir, 'games');
      const bundle = join(distDir, SKETCHES_FILE);
      const sketches: Record<string, Sketcher> =
        given ?? (existsSync(bundle) ? (await import(pathToFileURL(bundle).href)).default : {});
      const matches = app.services.get(MATCHES);
      const tables = app.services.get(TABLES);
      const drawn = limiter(L.perMinute, 60_000);
      const perClient = app.clientLimit(L.perClientMinute, 60_000);

      const cardOf = (version: string) =>
        isHash(version) && !app.catalog.files?.urls(version)
          ? fileBody(join(dir, version, GAME_CARD))
          : Promise.resolve(null);
      const image = (path: string, alt: string) => ({ url: origin + path, ...PREVIEW_SIZE, alt });
      const gameImage = async (g: GameDetail) =>
        image(
          (await cardOf(g.version)) ? `/preview/game/${g.version}.png` : SITE_PATH,
          g.manifest.name,
        );
      // Only built-in games have sketches.
      const sketcher = (g: GameDetail) =>
        g.ownerId === null && Object.hasOwn(sketches, g.slug) ? sketches[g.slug] : null;
      const moment = (r: MatchRecord) =>
        `${turnKey(r.id, r.match?.seq ?? 0)}${r.status === 'open' ? '' : '.end'}`;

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
        const asked = q.get('mode') ?? '';
        const mode = /^[a-z]{1,16}$/.test(asked) && (asked !== 'daily' || daily) ? asked : null;
        const today = !!daily && (mode === 'daily' || !daily.optional);
        return {
          kind: 'game',
          title: clip(today && daily?.optional ? `${name}: today's game` : name, 90),
          description: clip(
            description || (today ? 'A new game every day on Zolvery.' : 'Play on Zolvery.'),
            200,
          ),
          url: `${origin}/play/${encodeURIComponent(g.slug)}${mode ? `?mode=${mode}` : ''}`,
          image: await gameImage(g),
        };
      }

      const tableAt = async (id: string) => {
        const found = id ? await tables.read(GUEST, id) : null;
        return found && isPublic(found.game) ? found : null;
      };

      async function ofTable(id: string, q: URLSearchParams): Promise<LinkPreview> {
        const found = await tableAt(id);
        if (!found) return site();
        const { brief, game, record } = found;
        const turn = q.get('turn');
        // Keeping the turn in the address stops messengers reusing an earlier preview.
        const keep = turn && /^[\w-]{1,8}\.\d{1,6}$/.test(turn) ? `?turn=${turn}` : '';
        const path = tablePath(brief.id);
        const live = brief.match && record?.match && sketcher(game);
        return {
          kind: 'table',
          title: clip(headline(brief), 90),
          description: clip(details(brief), 200),
          url: origin + path + keep,
          image: live
            ? image(`/preview${path}/${moment(record)}.png`, `The ${brief.title} board`)
            : await gameImage(game),
          table: brief,
        };
      }

      async function of(url: URL): Promise<LinkPreview> {
        const [, page, id, ...rest] = url.pathname.split('/');
        if (!id || rest.some(Boolean)) return site();
        if (page === 'play' || page === 'boards') return ofGame(decode(id), url.searchParams);
        if (page === 'table') return ofTable(decode(id), url.searchParams);
        return site();
      }
      app.services.provide(PREVIEWS, { of });

      app.dress((url) => async (html) => {
        if (url.pathname.startsWith('/embed/')) return { html };
        try {
          const p = await of(url);
          return {
            html: withTags(html, p, url),
            headers: url.pathname.startsWith('/table/') ? { 'x-robots-tag': 'noindex' } : undefined,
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
      app.route('GET /preview/game/:file', async ({ params }) =>
        png(await cardOf(version(params.file)), IMMUTABLE),
      );

      // Drawn boards, oldest first.
      const cache = new Map<string, Buffer>();
      const drawing = new Map<string, Promise<Buffer | null>>();
      let held = 0;
      async function draw(key: string, r: MatchRecord, sketch: Sketcher) {
        // Always the spectator's view, so nothing hidden reaches a picture.
        const seen = await matches.observe(r, null);
        const s = sketch(seen.state);
        if (!drawable(s)) return null;
        const body = drawSketch(s);
        cache.set(key, body);
        held += body.length;
        for (const [k, old] of cache) {
          if (held <= L.cacheBytes) break;
          cache.delete(k);
          held -= old.length;
        }
        return body;
      }
      function board(req: IncomingMessage, r: MatchRecord, sketch: Sketcher) {
        const key = `${r.id}:${moment(r)}`;
        const hit = cache.get(key) ?? drawing.get(key);
        if (hit) return hit;
        perClient(req);
        drawn('all');
        const work = draw(key, r, sketch).finally(() => drawing.delete(key));
        drawing.set(key, work);
        return work;
      }

      app.route('GET /preview/table/:id/:file', async ({ params, req }) => {
        const found = await tableAt(params.id);
        if (!found) throw new HttpError(404, 'Not found');
        const { brief, game, record } = found;
        const sketch = sketcher(game);
        let body: Buffer | null = null;
        if (sketch && brief.match && record?.match) {
          try {
            body = await board(req, record, sketch);
          } catch (e) {
            if (!(e instanceof HttpError)) console.error(`No sketch of ${game.slug}: ${e}`);
          }
        }
        if (body) {
          const exact = version(params.file) === moment(record!);
          return png(body, exact ? 'public, max-age=86400' : 'no-cache');
        }
        return png((await cardOf(game.version)) ?? (await siteFile()), 'no-cache');
      });
    },
  });
}

export default previewsFeature();
