// Each account's favorite games. Only that account sees its list; others see totals at most.
import {
  type Actor,
  type AdoptFavorites,
  allowance,
  can,
  currentSlugs,
  FAVORITES_MAX,
  type Favorites,
  formerSlugs,
  isSlug,
  type SetFavorite,
} from 'zolvery/platform';
import { billing, blockedBy, defineFeature, PLAYERS } from '../core/app';
import { BUDGET } from '../core/config';
import { type Ctx, HttpError, noRoom } from '../core/http';
import { limiter } from '../core/limit';
import { body, gameFor, serializer } from '../core/shared';
import { inBatches } from '../core/store';
import { LISTINGS, PUBLISHING } from '../publish/service';
import { FAVORITES } from './service';

// `seq` orders favorites, newest highest.
const SQL = `
CREATE TABLE favorites (
  seq INTEGER PRIMARY KEY,
  player TEXT NOT NULL, game TEXT NOT NULL,
  UNIQUE (player, game)
);
CREATE INDEX favorites_game ON favorites (game);`;

// Deleted games whose remaining favorites are still to be cleared.
const RETIRED_SQL = 'CREATE TABLE favorites_retired (game TEXT PRIMARY KEY);';

export default defineFeature({
  name: 'favorites',
  after: ['auth'],
  migrations: [SQL, RETIRED_SQL],
  setup(app) {
    const { store } = app;
    const L = BUDGET.favorites;
    const people = app.services.get(PLAYERS);
    const pace = limiter(L.perMinute, 60_000);

    people.onDelete(async (id) => {
      await store.run('DELETE FROM favorites WHERE player = ?', id);
    });

    // Earlier slugs of first-party games. Fixed for the life of the server.
    let former = new Map<string, string>();
    const now = (slug: string) => former.get(slug) ?? slug;
    const clear = async (slug: string, limit: number) =>
      (
        await store.run(
          'DELETE FROM favorites WHERE seq IN (SELECT seq FROM favorites WHERE game = ? LIMIT ?)',
          slug,
          limit,
        )
      ).changes;
    const one = serializer();
    const clearRetired = () =>
      one('retired', async () => {
        for (const { game } of await store.all<{ game: string }>(
          'SELECT game FROM favorites_retired',
        )) {
          await inBatches(store, (limit) => clear(game, limit));
          await store.run('DELETE FROM favorites_retired WHERE game = ?', game);
        }
      });
    app.every(10 * 60_000, clearRetired);
    app.onClose(() => one('retired', async () => {}));

    app.onStart(async () => {
      app.services.find(PUBLISHING)?.onRetire((slug) =>
        store.tx(async () => {
          // A popular game has more than one transaction should hold.
          if ((await clear(slug, BUDGET.db.batchRows)) < BUDGET.db.batchRows) return;
          await store.run(
            'INSERT INTO favorites_retired (game) VALUES (?) ON CONFLICT DO NOTHING',
            slug,
          );
          store.afterCommit(clearRetired);
        }),
      );
      await clearRetired();
      const games = [...(await app.catalog.list())];
      for (const slug of (await app.services.find(LISTINGS)?.unlisted()) ?? []) {
        const g = await app.catalog.get(slug);
        if (g) games.push(g);
      }
      former = formerSlugs(games);
      for (const [old, slug] of former)
        await inBatches(store, async (limit) => {
          const part = (
            await store.all<{ seq: number }>(
              'SELECT seq FROM favorites WHERE game = ? LIMIT ?',
              old,
              limit,
            )
          ).map((r) => r.seq);
          if (!part.length) return 0;
          await store.run(
            `UPDATE favorites SET game = ? WHERE seq IN (?) AND NOT EXISTS
               (SELECT 1 FROM favorites AS held WHERE held.player = favorites.player AND held.game = ?)`,
            slug,
            part,
            slug,
          );
          await store.run('DELETE FROM favorites WHERE seq IN (?) AND game = ?', part, old);
          return part.length;
        });
    });

    const stored = async (player: string) =>
      (
        await store.all<{ game: string }>(
          'SELECT game FROM favorites WHERE player = ? ORDER BY seq DESC',
          player,
        )
      ).map((r) => r.game);
    const add = async (player: string, slug: string) =>
      store.run(
        'INSERT INTO favorites (player, game) VALUES (?, ?) ON CONFLICT DO NOTHING',
        player,
        slug,
      );
    const drop = async (player: string, slug: string) =>
      store.run('DELETE FROM favorites WHERE player = ? AND game = ?', player, slug);

    /** The games this player can find in the catalog. */
    async function open(actor: Actor) {
      const blocked = await blockedBy(app, actor.id);
      const games = await app.catalog.list();
      return new Set(
        games
          .filter((g) => can(actor, 'game.favorite', g) && !(g.ownerId && blocked.has(g.ownerId)))
          .map((g) => g.slug),
      );
    }
    const answer = async (account: string, shown: Set<string>): Promise<Favorites> => ({
      account,
      games: (await stored(account)).filter((s) => shown.has(s)),
    });

    /** Adds games given newest first, and says whether all fit. The newest win when not. */
    async function keep(player: string, slugs: string[], shown: Set<string>, most: number) {
      return store.tx(async () => {
        await store.guard(`favorites:${player}`);
        // The account may have gone while the catalog loaded.
        if (!(await people.get(player))) throw new HttpError(401, 'Sign in first');
        const have = new Set(await stored(player));
        const fresh = slugs.filter((s) => !have.has(s));
        let room = most - have.size;
        if (fresh.length > room) {
          // Games out of reach give way to new ones.
          const out = [...have]
            .reverse()
            .filter((s) => !shown.has(s))
            .slice(0, fresh.length - room);
          if (out.length)
            await store.run('DELETE FROM favorites WHERE player = ? AND game IN (?)', player, out);
          room += out.length;
        }
        for (const s of fresh.slice(0, Math.max(0, room)).reverse()) await add(player, s);
        return fresh.length <= room;
      });
    }

    async function change<T extends { account: string }>(ctx: Ctx) {
      const player = ctx.actor.id!;
      pace(player);
      const sent = body<T>(await ctx.body());
      if (sent.account !== player)
        throw new HttpError(409, 'You signed in to another account. Reload the page.');
      return { player, sent };
    }
    const guard = { allow: 'game.favorite', bodyBytes: L.bodyBytes } as const;

    const listOf = async (actor: Actor): Promise<Favorites> => {
      const player = actor.id!;
      if (!(await stored(player)).length) return { account: player, games: [] };
      return answer(player, await open(actor));
    };
    const mostFor = (a: Actor) => allowance(a, 'game.favorites') ?? FAVORITES_MAX;
    app.onStart(() =>
      billing(app).provide('game.favorites', {
        used: async (a) => (await listOf(a)).games.length,
      }),
    );
    app.services.provide(FAVORITES, {
      of: async (actor) => (can(actor, 'game.favorite') ? (await listOf(actor)).games : []),
      async all(most) {
        const out: { seq: number; game: string; player: string }[] = [];
        while (out.length < most) {
          const limit = Math.min(BUDGET.usage.page, most - out.length);
          const last = out.at(-1);
          const got = await store.all<{ seq: number; game: string; player: string }>(
            `SELECT seq, game, player FROM favorites ${last ? 'WHERE seq < ?' : ''}
             ORDER BY seq DESC LIMIT ?`,
            ...(last ? [last.seq] : []),
            limit,
          );
          out.push(...got);
          if (got.length < limit) break;
        }
        return out.map(({ game, player }) => ({ game: now(game), player }));
      },
    });

    app.route('GET /api/favorites', ({ actor }) => listOf(actor), { allow: 'game.favorite' });

    app.route(
      'POST /api/favorites',
      async (ctx) => {
        const { player, sent } = await change<AdoptFavorites>(ctx);
        if (!Array.isArray(sent.games) || sent.games.length > FAVORITES_MAX)
          throw new HttpError(400, `Send a list of up to ${FAVORITES_MAX} games`);
        const shown = await open(ctx.actor);
        const wanted = currentSlugs(sent.games.filter(isSlug), former).filter((s) => shown.has(s));
        await keep(player, wanted, shown, mostFor(ctx.actor));
        return answer(player, shown);
      },
      guard,
    );

    app.route(
      'POST /api/favorites/:slug',
      async (ctx) => {
        const { player, sent } = await change<SetFavorite>(ctx);
        if (typeof sent.on !== 'boolean') throw new HttpError(400, 'Say whether to keep the game');
        const slug = now(ctx.params.slug);
        if (!sent.on) {
          await drop(player, slug);
          return answer(player, await open(ctx.actor));
        }
        await gameFor(app, ctx.actor, slug, 'game.favorite');
        const shown = await open(ctx.actor);
        if (!shown.has(slug)) throw new HttpError(404, 'Not found');
        const most = mostFor(ctx.actor);
        if (!(await keep(player, [slug], shown, most)))
          throw noRoom(ctx.actor, 'game.favorites', most);
        return answer(player, shown);
      },
      guard,
    );
  },
});
