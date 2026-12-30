import { can, type Session } from 'zolvery/platform';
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
    app.route('GET /f/:hash', async ({ params, url }) => {
      const frame = found(await app.catalog.frame(hashed(params.hash)));
      // Browsers check every ancestor, so a frame inside `/embed/` must admit any site.
      // The document stays sandboxed and inert without a host.
      const embed = url.searchParams.has('embed');
      if (!config.frameOrigin && !embed) return new Reply(frame.html, frame.headers);
      const csp = frame.headers['content-security-policy'].replace(
        /frame-ancestors [^;]+/,
        `frame-ancestors ${embed ? '*' : config.origin}`,
      );
      return new Reply(frame.html, {
        ...frame.headers,
        'content-security-policy': csp,
        'cross-origin-resource-policy': 'cross-origin',
      });
    });
  },
});
