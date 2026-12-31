// Each account's favorite games. Only that account sees them.
import {
  type Actor,
  type AdoptFavorites,
  can,
  currentSlugs,
  FAVORITES_FULL,
  FAVORITES_MAX,
  type Favorites,
  formerSlugs,
  isSlug,
  type SetFavorite,
} from 'zolvery/platform';
import { blockedBy, defineFeature, PLAYERS } from '../core/app';
import { BUDGET } from '../core/config';
import { type Ctx, HttpError } from '../core/http';
import { limiter } from '../core/limit';
import { body, gameFor } from '../matches/shared';
import { LISTINGS, PUBLISHING } from '../publish/service';

// `seq` orders favorites, newest highest.
const SQL = `
CREATE TABLE favorites (
  seq INTEGER PRIMARY KEY,
  player TEXT NOT NULL, game TEXT NOT NULL,
  UNIQUE (player, game)
);
CREATE INDEX favorites_game ON favorites (game);`;

export default defineFeature({
  name: 'favorites',
  after: ['auth'],
  migrations: [SQL],
  setup(app) {
    const { store } = app;
    const L = BUDGET.favorites;
    const people = app.services.get(PLAYERS);
    const pace = limiter(L.perMinute, 60_000);

    people.onDelete((id) => {
      store.run('DELETE FROM favorites WHERE player = ?', id);
    });

    // Earlier slugs of first-party games. Fixed for the life of the server.
    let former = new Map<string, string>();
    const now = (slug: string) => former.get(slug) ?? slug;
    app.onStart(async () => {
      app.services.find(PUBLISHING)?.onRetire((slug) => {
        store.run('DELETE FROM favorites WHERE game = ?', slug);
      });
      const games = [...(await app.catalog.list())];
      for (const slug of app.services.find(LISTINGS)?.unlisted() ?? []) {
        const g = await app.catalog.get(slug);
        if (g) games.push(g);
      }
      former = formerSlugs(games);
      store.tx(() => {
        for (const [old, slug] of former) {
          store.run(
            `UPDATE favorites SET game = ? WHERE game = ? AND NOT EXISTS
               (SELECT 1 FROM favorites AS held WHERE held.player = favorites.player AND held.game = ?)`,
            slug,
            old,
            slug,
          );
          store.run('DELETE FROM favorites WHERE game = ?', old);
        }
      });
    });

    const stored = (player: string) =>
      store
        .all<{ game: string }>(
          'SELECT game FROM favorites WHERE player = ? ORDER BY seq DESC',
          player,
        )
        .map((r) => r.game);
    const add = (player: string, slug: string) =>
      store.run(
        'INSERT INTO favorites (player, game) VALUES (?, ?) ON CONFLICT DO NOTHING',
        player,
        slug,
      );
    const drop = (player: string, slug: string) =>
      store.run('DELETE FROM favorites WHERE player = ? AND game = ?', player, slug);

    /** The games this player can find in the catalog. */
    async function open(actor: Actor) {
      const blocked = blockedBy(app, actor.id);
      const games = await app.catalog.list();
      return new Set(
        games
          .filter((g) => can(actor, 'game.favorite', g) && !(g.ownerId && blocked.has(g.ownerId)))
          .map((g) => g.slug),
      );
    }
    const answer = (account: string, shown: Set<string>): Favorites => ({
      account,
      games: stored(account).filter((s) => shown.has(s)),
    });

    /** Adds games given newest first, and says whether all fit. The newest win when not. */
    function keep(player: string, slugs: string[], shown: Set<string>) {
      return store.tx(() => {
        // The account may have gone while the catalog loaded.
        if (!people.get(player)) throw new HttpError(401, 'Sign in first');
        const have = new Set(stored(player));
        const fresh = slugs.filter((s) => !have.has(s));
        let room = FAVORITES_MAX - have.size;
        if (fresh.length > room)
          // Games out of reach give way to new ones.
          for (const s of [...have].reverse()) {
            if (fresh.length <= room) break;
            if (shown.has(s)) continue;
            drop(player, s);
            room++;
          }
        for (const s of fresh.slice(0, Math.max(0, room)).reverse()) add(player, s);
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

    app.route(
      'GET /api/favorites',
      async ({ actor }) => {
        const player = actor.id!;
        if (!stored(player).length) return { account: player, games: [] } satisfies Favorites;
        return answer(player, await open(actor));
      },
      { allow: 'game.favorite' },
    );

    app.route(
      'POST /api/favorites',
      async (ctx) => {
        const { player, sent } = await change<AdoptFavorites>(ctx);
        if (!Array.isArray(sent.games) || sent.games.length > FAVORITES_MAX)
          throw new HttpError(400, `Send a list of up to ${FAVORITES_MAX} games`);
        const shown = await open(ctx.actor);
        const wanted = currentSlugs(sent.games.filter(isSlug), former).filter((s) => shown.has(s));
        keep(player, wanted, shown);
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
          drop(player, slug);
          return answer(player, await open(ctx.actor));
        }
        await gameFor(app, ctx.actor, slug, 'game.favorite');
        const shown = await open(ctx.actor);
        if (!shown.has(slug)) throw new HttpError(404, 'Not found');
        if (!keep(player, [slug], shown)) throw new HttpError(409, FAVORITES_FULL);
        return answer(player, shown);
      },
      guard,
    );
  },
});
