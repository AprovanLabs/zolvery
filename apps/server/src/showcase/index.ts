// Shared entries of judged boards and showcases of the best past ones.
// `BOARDS.sharing` decides what each viewer sees. Challenges start through
// `POST /api/matches`.
import {
  type Actor,
  type Arrival,
  type ArrivalTotals,
  CHALLENGES,
  isJudged,
  isShareKind,
  type SharedEntry,
  type ShareKind,
  type Showcase,
} from 'zolvery/platform';
import { addDays, platformDay } from 'zolvery/runtime';
import { BOARDS } from '../boards/service';
import type { Opened, Viewer } from '../boards/sharing';
import { defineFeature, GUEST_PLAYERS } from '../core/app';
import { BUDGET } from '../core/config';
import { type Ctx, HttpError, requireCan } from '../core/http';
import { limiter } from '../core/limit';
import { body, gameFor } from '../core/shared';
import { inBatches } from '../core/store';
import { caller } from '../matches/caller';
import { MATCHES } from '../matches/service';

// Visits through shared links, with nothing about who came or whose entry it was.
const SQL = `
CREATE TABLE showcase_arrivals (
  day TEXT NOT NULL, game TEXT NOT NULL, kind TEXT NOT NULL,
  visits INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (day, game, kind)
);`;

const DAYS = 30;

export default defineFeature({
  name: 'showcase',
  after: ['auth', 'boards', 'matches'],
  migrations: [SQL],
  setup(app) {
    const { store } = app;
    const L = BUDGET.sharing;
    const boards = app.services.get(BOARDS);
    const { sharing } = boards;
    const matches = app.services.get(MATCHES);
    const guests = app.services.find(GUEST_PLAYERS);
    const pace = limiter(L.perMinute, 60_000);
    const crowd = app.clientLimit(L.perClientMinute, 60_000);
    const arrives = app.clientLimit(L.arrivalsPerClient, 60_000);
    const arrivals = limiter(L.arrivalsPerMinute, 60_000);

    app.every(6 * 3600_000, async () => {
      await inBatches(
        store,
        async (n) =>
          (
            await store.run(
              `DELETE FROM showcase_arrivals WHERE (day, game, kind) IN
               (SELECT day, game, kind FROM showcase_arrivals WHERE day < ? LIMIT ?)`,
              addDays(platformDay(), -L.arrivalDays),
              n,
            )
          ).changes,
      );
    });

    // Nobody goes on playing an entry that was hidden.
    boards.onHide(async ({ game, board, player, day, hidden }) => {
      if (!hidden || !isJudged(board) || !board.deal) return;
      const id = await sharing.idOf(game, board, player, day);
      if (id) await matches.discardArchived({ game, series: CHALLENGES, key: id });
    });

    const viewer = ({ id }: Actor): Viewer => ({
      id,
      played: async (game, ids) =>
        new Set(
          (await matches.progress(game, CHALLENGES, id!, ids))
            .filter((m) => m.status === 'finished')
            .map((m) => m.key),
        ),
    });
    const find = async (ctx: Ctx) => {
      const actor = await caller(app, ctx);
      const found = await sharing.open(ctx.params.link, actor.id);
      if (!found) throw new HttpError(404, 'That entry is gone');
      const game = await gameFor(app, ctx.actor, found.game);
      return { actor, found, game };
    };
    const show = (found: Opened, actor: Actor) => sharing.show(found, viewer(actor));

    /** Runs a reaction, making a visitor of a caller without one. */
    const react = async (
      ctx: Ctx,
      fn: (found: Opened, who: string) => Promise<void>,
    ): Promise<SharedEntry> => {
      const { actor, found, game } = await find(ctx);
      requireCan(actor, 'entry.react', { ownerId: found.author, hidden: game.hidden });
      if (!ctx.actor.id) crowd(ctx.req);
      const run = async (who: Actor) => {
        pace(who.id!);
        await fn(found, who.id!);
        return show(found, who);
      };
      if (actor.id) return run(actor);
      if (!guests) throw new HttpError(401, 'Sign in first');
      return guests.visit(ctx, run);
    };
    const small = { bodyBytes: 1024 };

    app.route('GET /api/entries/:link', async (ctx) => {
      const { actor, found } = await find(ctx);
      return show(found, actor);
    });
    app.route(
      'POST /api/entries/:link/like',
      async (ctx) => {
        const { on } = body<{ on: boolean }>(await ctx.body());
        if (typeof on !== 'boolean') throw new HttpError(400, 'on is true or false');
        return react(ctx, (found, who) => sharing.like(found, who, on));
      },
      small,
    );
    app.route(
      'POST /api/entries/:link/answer',
      async (ctx) => {
        const { value } = body<{ value: number }>(await ctx.body());
        return react(ctx, (found, who) => sharing.answer(found, who, value));
      },
      small,
    );
    app.route(
      'POST /api/entries/:link/arrive',
      async (ctx) => {
        const { ref } = body<Arrival>(await ctx.body());
        arrives(ctx.req);
        const { actor, found } = await find(ctx);
        if (actor.id === found.author) return { ok: true };
        if (actor.id && found.keyed) await sharing.arrived(found.game, actor.id, [ctx.params.link]);
        if (isShareKind(ref)) {
          // Only an author's own link counts as theirs.
          const kind: ShareKind = found.keyed ? ref : 'fan';
          arrivals('all');
          await store.run(
            `INSERT INTO showcase_arrivals (day, game, kind, visits) VALUES (?, ?, ?, 1)
             ON CONFLICT (day, game, kind) DO UPDATE SET visits = showcase_arrivals.visits + 1`,
            platformDay(),
            found.game,
            kind,
          );
        }
        return { ok: true };
      },
      small,
    );

    app.route('GET /api/games/:slug/boards/:board/showcase', async (ctx): Promise<Showcase> => {
      const game = await gameFor(app, ctx.actor, ctx.params.slug);
      const board = game.manifest.boards.find((b) => b.id === ctx.params.board);
      if (!isJudged(board)) throw new HttpError(404, "We couldn't find that leaderboard");
      const actor = await caller(app, ctx);
      return { entries: await sharing.showcase(game.slug, game.manifest, board, viewer(actor)) };
    });

    app.route(
      'GET /api/arrivals',
      async (): Promise<ArrivalTotals> => {
        const rows = await store.all<{ game: string; kind: ShareKind; visits: number }>(
          `SELECT game, kind, sum(visits) AS visits FROM showcase_arrivals WHERE day > ?
           GROUP BY game, kind ORDER BY visits DESC, game, kind LIMIT 300`,
          addDays(platformDay(), -DAYS),
        );
        const names = new Map((await app.catalog.list()).map((g) => [g.slug, g.manifest.name]));
        return {
          days: DAYS,
          rows: rows.flatMap((r) => {
            const name = names.get(r.game);
            return name ? [{ ...r, name }] : [];
          }),
        };
      },
      { allow: 'moderate' },
    );
  },
});
