import { frameCacheFiles, frameHeaders } from '@aprovan/patchwork/frame';
import { can, FRAME_CACHE, type Session } from 'zolvery/platform';
import { platformDay } from 'zolvery/runtime';
import { blockedBy, defineFeature } from './app';
import { isHash } from './catalog';
import { HttpError, IMMUTABLE, Reply } from './http';

const found = <T>(v: T | null): T => {
  if (v === null) throw new HttpError(404, 'Not found');
  return v;
};

export default defineFeature({
  name: 'core',
  setup(app) {
    const { config } = app;
    const hashed = (h: string) => found(isHash(h) ? h : null);

    app.route(
      'GET /api/session',
      ({ actor }): Session => ({
        actor,
        day: platformDay(),
        frameOrigin: config.frameOrigin,
        signIn: app.issuer !== null,
      }),
    );
    app.route('GET /api/games', async ({ actor }) => {
      const blocked = blockedBy(app, actor.id);
      return (await app.catalog.list()).filter(
        (g) => can(actor, 'game.view', g) && !(g.ownerId && blocked.has(g.ownerId)),
      );
    });
    app.route('GET /api/games/:slug', async ({ params, require }) => {
      const game = found(await app.catalog.get(params.slug));
      require('game.view', game);
      return game;
    });
    app.route(
      'GET /g/:version/rules.js',
      async ({ params }) =>
        new Reply(found(await app.catalog.rules(hashed(params.version))), {
          'content-type': 'text/plain; charset=utf-8',
          'cache-control': IMMUTABLE,
          'x-content-type-options': 'nosniff',
        }),
    );
    app.route('GET /g/:version/icon', async ({ params }) => {
      const icon = found(await app.catalog.icon(hashed(params.version)));
      return new Reply(icon.data, {
        'content-type': icon.type,
        'cache-control': IMMUTABLE,
        'content-security-policy': "default-src 'none'; style-src 'unsafe-inline'; sandbox",
        'x-content-type-options': 'nosniff',
      });
    });
    // The cache page runs outside a sandbox, so only a separate frame origin serves it.
    // Registered ahead of /f/:hash, which would match it too.
    if (config.frameOrigin)
      for (const [path, file] of Object.entries(
        frameCacheFiles({ ancestor: config.origin, path: FRAME_CACHE }),
      ))
        app.route(`GET ${path}`, () => new Reply(file.body, file.headers));
    app.route('GET /f/:hash', async ({ params, url }) => {
      const frame = found(await app.catalog.frame(hashed(params.hash)));
      // Browsers check every ancestor, so a frame inside `/embed/` must admit any site.
      // The document stays sandboxed and inert without a host.
      const embed = url.searchParams.has('embed');
      // Rebuilt from the stored policy, which must be that of a sandboxed frame.
      const headers = frameHeaders(frame.headers, {
        ancestor: embed ? '*' : config.frameOrigin ? config.origin : null,
      });
      return new Reply(frame.html, headers);
    });
  },
});
