import { frameCacheFiles, frameHeaders } from '@aprovan/patchwork/frame';
import { APP_PARAM, can, FRAME_CACHE, type Session } from 'zolvery/platform';
import { dayOfKey, isDataKey, platformDay } from 'zolvery/runtime';
import {
  blockedBy,
  defineFeature,
  OFFERED_PROVIDERS,
  seenBy,
  VISIBLE_FLAGS,
  WEB_ANALYTICS,
} from './app';
import { isHash, namesIcon } from './catalog';
import { type Ctx, HttpError, IMMUTABLE, iconReply, Reply } from './http';
import { offered } from './shared';

const found = <T>(v: T | null): T => {
  if (v === null) throw new HttpError(404, 'Not found');
  return v;
};

export default defineFeature({
  name: 'core',
  setup(app) {
    const { config } = app;
    /** The version a file address names. Unlisted versions need an expiring address. */
    const file = async (h: string) => {
      const gate = app.catalog.files;
      if (isHash(h)) return { id: found((await gate?.urls(h)) ? null : h), open: true };
      return { id: found(gate?.open(h) ?? null), open: false };
    };
    const caching = (open: boolean) => (open ? IMMUTABLE : 'private, max-age=3600');

    app.route('GET /api/session', ({ actor, req }): Session => {
      const on = app.services.find(VISIBLE_FLAGS)?.(actor, req) ?? [];
      const providers = app.services.find(OFFERED_PROVIDERS)?.(req) ?? [];
      const offered = app.services.find(WEB_ANALYTICS);
      const analytics = offered?.now?.() ?? offered?.config;
      // What plans give is told by `/api/entitlements`.
      const { plans: _, ...shown } = actor;
      return {
        actor: shown,
        day: platformDay(),
        frameOrigin: config.frameOrigin,
        signIn: app.issuer !== null,
        ...(providers.length ? { providers } : {}),
        ...(on.length ? { flags: on } : {}),
        ...(analytics ? { analytics } : {}),
        ...(config.dev ? { dev: true as const } : {}),
      };
    });
    app.route('GET /api/games', async ({ actor, url }) => {
      const offers = offered(url);
      const blocked = await blockedBy(app, actor.id);
      const games = (await app.catalog.list()).filter(
        (g) => offers(g) && can(actor, 'game.view', g) && !(g.ownerId && blocked.has(g.ownerId)),
      );
      if (!url.searchParams.has(APP_PARAM)) return games;
      const kept = new Set(games.map((g) => g.slug));
      return games.map((g) => (g.also ? { ...g, also: g.also.filter((s) => kept.has(s)) } : g));
    });
    app.route('GET /api/games/:slug', async ({ params, require, actor, url }) => {
      const offers = offered(url);
      const game = await seenBy(app, actor, found(await app.catalog.get(params.slug)));
      if (!offers(game)) throw new HttpError(404, 'Not found');
      if (game.private && !can(actor, 'game.view', game)) throw new HttpError(404, 'Not found');
      require('game.view', game);
      return game;
    });
    app.route('GET /g/:version/rules.js', async ({ params }) => {
      const { id, open } = await file(params.version);
      return new Reply(found(await app.catalog.rules(id)), {
        'content-type': 'text/plain; charset=utf-8',
        'cache-control': caching(open),
        'x-content-type-options': 'nosniff',
      });
    });
    const data = async (version: string, key: string | null) => {
      const { id, open } = await file(version);
      if (key !== null) {
        if (!isDataKey(key)) throw new HttpError(404, 'Not found');
        // A day's file stays back until that day.
        const day = dayOfKey(key);
        if (day !== null && day > platformDay()) throw new HttpError(404, 'Not found');
      }
      return new Reply(found((await app.catalog.data?.(id, key)) ?? null), {
        'content-type': 'application/json; charset=utf-8',
        'cache-control': caching(open),
        'x-content-type-options': 'nosniff',
      });
    };
    app.route('GET /g/:version/data.json', ({ params }) => data(params.version, null));
    app.route('GET /g/:version/data/:key', ({ params }) => data(params.version, params.key));
    app.route('GET /g/:version/data/:folder/:key', ({ params }) =>
      data(params.version, `${params.folder}/${params.key}`),
    );
    // An outdated address still shows the current icon, which no cache keeps there.
    const icon = async ({ params }: Ctx) => {
      const { id, open } = await file(params.version);
      const now = found(await app.catalog.icon(id));
      return iconReply(now, !open || namesIcon(now, params.digest) ? caching(open) : 'no-cache');
    };
    app.route('GET /g/:version/icon', icon);
    app.route('GET /g/:version/icon/:digest', icon);
    // The cache page runs outside a sandbox, so only a separate frame origin serves it.
    // Registered ahead of /f/:hash, which would match it too.
    if (config.frameOrigin)
      for (const [path, file] of Object.entries(
        frameCacheFiles({ ancestor: config.origin, path: FRAME_CACHE }),
      ))
        app.route(`GET ${path}`, () => new Reply(file.body, file.headers));
    app.route('GET /f/:hash', async ({ params, url }) => {
      const { id, open } = await file(params.hash);
      const frame = found(await app.catalog.frame(id));
      // Browsers check every ancestor, so a frame inside `/embed/` must admit any site.
      // The document stays sandboxed and inert without a host.
      const embed = url.searchParams.has('embed');
      if (embed && !open) throw new HttpError(404, 'Not found');
      // Rebuilt from the stored policy, which must be that of a sandboxed frame.
      const headers = frameHeaders(frame.headers, {
        ancestor: embed ? '*' : config.frameOrigin ? config.origin : null,
        ...(open ? {} : { cache: false }),
      });
      return new Reply(
        frame.html,
        open ? headers : { ...headers, 'cache-control': caching(false) },
      );
    });
  },
});
