import { readdir, readFile, stat } from 'node:fs/promises';
import { join } from 'node:path';
import { SUPPLY, type SupplyBatch, type SupplyDecision } from 'zolvery/platform';
import { isDay } from 'zolvery/runtime';
import { defineFeature } from '../core/app';
import { BUDGET } from '../core/config';
import { type Ctx, HttpError } from '../core/http';
import { body } from '../core/shared';
import { droppedSql } from '../generate/dropped';
import { BAND_SQL, createSupply, LOADING_SQL, SUPPLIES, SUPPLY_SQL } from './service';

/** The folder in the build output that holds batches shipped with the server. */
export const BATCHES_DIR = 'supply';

/** Reads one batch file. */
export async function readBatch(file: string): Promise<SupplyBatch> {
  if ((await stat(file)).size > BUDGET.supply.fileBytes) throw new Error(`${file} is too large`);
  return JSON.parse(await readFile(file, 'utf8'));
}

export const batchFiles = async (dir: string) =>
  (await readdir(dir).catch(() => [] as string[])).filter((f) => f.endsWith('.json')).sort();

export function supplyFeature({ manual = false } = {}) {
  return defineFeature({
    name: 'supply',
    after: ['matches', 'generate'],
    migrations: [SUPPLY_SQL, BAND_SQL, LOADING_SQL + droppedSql('supply')],
    setup(app) {
      const supply = createSupply(app, { manual });
      app.services.provide(SUPPLIES, supply);
      app.onClose(supply.close);

      /** Batches shipped with the server wait for review like any other. */
      const shipped = async () => {
        const dir = join(app.config.distDir, BATCHES_DIR);
        for (const f of await batchFiles(dir)) {
          const id = f.slice(0, -5);
          if (await supply.has(id)) continue;
          try {
            const b = await readBatch(join(dir, f));
            const { added } = await supply.load(b);
            console.log(`Loaded ${added} puzzles for ${b.game} to review`);
          } catch (e) {
            console.error(`Couldn't load batch ${id}: ${(e as Error).message}`);
          }
        }
      };
      if (!manual) {
        app.onStart(() => {
          void shipped()
            .then(supply.run)
            .then(supply.warn)
            .catch((e) => console.error(e));
        });
        app.every(BUDGET.supply.everyMs, async () => {
          await shipped();
          await supply.run();
          await supply.warn();
        });
      }

      const mod = { allow: 'moderate' as const, bodyBytes: 8 * 1024 };
      const gameOf = async ({ params, require }: Ctx) => {
        const game = await supply.official(params.slug);
        require('game.author', game);
        return game;
      };
      app.route('GET /api/supply', () => supply.status(), mod);
      app.route(
        'POST /api/supply/import',
        async (ctx) => {
          const b = (await ctx.body()) as SupplyBatch;
          if (typeof b?.game === 'string')
            ctx.require('game.author', await supply.official(b.game));
          return supply.import(b);
        },
        { ...mod, bodyBytes: SUPPLY.bodyBytes },
      );
      app.route(
        'GET /api/supply/:slug',
        async (ctx) => {
          const q = ctx.url.searchParams;
          const after = Number(q.get('after') ?? 0);
          return supply.page(
            await gameOf(ctx),
            q.get('state') ?? 'waiting',
            Number.isSafeInteger(after) ? after : 0,
            Number(q.get('limit') ?? BUDGET.supply.page),
          );
        },
        mod,
      );
      app.route(
        'POST /api/supply/:slug/decide',
        async (ctx) => {
          const game = await gameOf(ctx);
          const { ids, state } = body<SupplyDecision>(await ctx.body());
          return supply.decide(game, ids, state);
        },
        mod,
      );
      app.route(
        'GET /api/supply/:slug/days',
        async (ctx) => {
          const [day, after] = ['day', 'after'].map((k) => {
            const v = ctx.url.searchParams.get(k);
            if (v !== null && !isDay(v)) throw new HttpError(400, 'Use a day like 2026-01-31');
            return v;
          });
          return supply.days(await gameOf(ctx), day, after);
        },
        mod,
      );
      app.route(
        'POST /api/supply/:slug/days/:day/drop',
        async (ctx) => {
          const game = await gameOf(ctx);
          await supply.drop(game, ctx.params.day);
          return supply.days(game);
        },
        mod,
      );
    },
  });
}

export default supplyFeature();
