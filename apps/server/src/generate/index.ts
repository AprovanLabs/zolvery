import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import type {
  GenerateRequests,
  GenerateStatus,
  Generator,
  NewGenerateRequest,
  NewMakerGeneration,
} from 'zolvery/platform';
import { defineFeature, PLAYERS } from '../core/app';
import { BUDGET } from '../core/config';
import { type Ctx, HttpError } from '../core/http';
import { body, gameFor } from '../core/shared';
import { BATCHES_SQL, MAKERS_SQL, REQUESTS_SQL } from './batches';
import { generateConfig } from './config';
import { droppedSql } from './dropped';
import { loadMakers, type Makers } from './makers';
import {
  createGenerate,
  GENERATE,
  GENERATE_SERIES_SQL,
  GENERATE_SQL,
  SUPPLIED_SQL,
} from './service';

/** The bundle the build writes from every `games/<slug>.ts`. */
export const GENERATORS_FILE = 'generators.mjs';

async function load(dist: string): Promise<Record<string, Generator>> {
  const url = pathToFileURL(join(dist, GENERATORS_FILE)).href;
  return (await import(url)).default;
}

/** Builds the feature. Tests pass their own generators and run the work themselves. */
export function generateFeature(
  given?: Record<string, Generator>,
  { manual = false, makers }: { manual?: boolean; makers?: Makers } = {},
) {
  return defineFeature({
    name: 'generate',
    after: ['matches'],
    migrations: [
      GENERATE_SQL,
      GENERATE_SERIES_SQL,
      BATCHES_SQL,
      SUPPLIED_SQL,
      droppedSql('generate'),
      REQUESTS_SQL,
      MAKERS_SQL,
    ],
    async setup(app) {
      const { config } = app;
      const settings = generateConfig(config.env, config.dev);
      const generators = settings ? (given ?? (await load(config.distDir))) : {};
      const coded = makers ?? (given ? {} : await loadMakers(config.distDir));
      const gen = await createGenerate(app, settings, generators, coded, { manual });
      app.services.provide(GENERATE, gen);
      app.services.find(PLAYERS)?.onDelete((id) => gen.forget(id));
      app.onClose(gen.close);
      if (!manual) {
        app.onStart(gen.kickRequests);
        // In the background, so model calls never hold up the server.
        if (settings?.backfill || (await gen.pending())) app.onStart(gen.kick);
        if (settings?.backfill) app.every(BUDGET.generate.everyMs, gen.kick);
      }

      const mod = { allow: 'moderate' as const, bodyBytes: 1024 };
      app.route('GET /api/generate', () => gen.status(), mod);
      app.route(
        'POST /api/generate/budget',
        async (ctx): Promise<GenerateStatus> => {
          await gen.setCap(body<{ cap: number }>(await ctx.body()).cap);
          return gen.status();
        },
        mod,
      );
      const act = (name: string, fn: (ctx: Ctx) => unknown) =>
        app.route(
          `POST /api/generate/games/:slug/:day/${name}`,
          async (ctx) => {
            await fn(ctx);
            return gen.status();
          },
          mod,
        );
      act('approve', async ({ params, require }) => {
        const game = await app.catalog.get(params.slug);
        if (!game || game.ownerId !== null) throw new HttpError(404, 'No such game');
        require('game.author', game);
        await gen.approve(params.slug, params.day);
      });
      app.route('GET /api/generate/requests', () => gen.requests(), mod);
      app.route(
        'POST /api/generate/requests',
        async (ctx): Promise<GenerateRequests> => {
          const { game, count } = body<NewGenerateRequest>(await ctx.body());
          await gen.request(ctx.actor.id, game!, count!);
          return gen.requests();
        },
        mod,
      );
      const batch = '/api/generate/batches/:id';
      app.route(
        `GET ${batch}`,
        ({ params, url }) => gen.batch(params.id, url.searchParams.get('before')),
        mod,
      );
      app.route(
        `POST ${batch}/approve`,
        async ({ params, require }) => {
          const { game: slug } = await gen.batch(params.id, null);
          const game = await app.catalog.get(slug);
          if (!game || game.ownerId !== null) throw new HttpError(404, 'No such game');
          require('game.author', game);
          await gen.approveBatch(params.id);
          return gen.batch(params.id, null);
        },
        mod,
      );
      app.route(
        `POST ${batch}/stop`,
        async ({ params }) => {
          await gen.stopBatch(params.id);
          return gen.batch(params.id, null);
        },
        mod,
      );
      act('drop', async ({ params }) => gen.drop(params.slug, params.day));
      act('retry', async ({ actor, params }) => gen.retry(actor.id, params.slug, params.day));

      // Makers pay for puzzles for their own games with AI credits.
      const own = '/api/games/:slug/generate';
      const mine = async ({ actor, params }: Ctx) => {
        const game = await gameFor(app, actor, params.slug, 'game.edit');
        if (game.ownerId === null) throw new HttpError(404, 'No such game');
        return game;
      };
      app.route(`GET ${own}`, async (ctx) => gen.makerStatus(ctx.actor, await mine(ctx)));
      app.route(
        `POST ${own}`,
        async (ctx) => {
          const game = await mine(ctx);
          return gen.askFor(ctx.actor, game, body<NewMakerGeneration>(await ctx.body()));
        },
        { bodyBytes: 48 * 1024 },
      );
      app.route(
        `POST ${own}/:id/stop`,
        async (ctx) => gen.stopFor(ctx.actor, await mine(ctx), ctx.params.id),
        { bodyBytes: 1024 },
      );
    },
  });
}

export default generateFeature();
