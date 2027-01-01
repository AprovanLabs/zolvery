import {
  type Actor,
  can,
  type Dislike,
  type GameDetail,
  type GameRatings,
  type GameSummary,
  hasAccount,
  isDislike,
  likedShare,
  type MyRating,
  type Rating,
  type RatingAsk,
  type RatingTotals,
  USAGE_DAYS,
  type UsageReview,
} from 'zolvery/platform';
import { addDays, platformDay, playsLocally } from 'zolvery/runtime';
import { defineFeature, PLAYERS } from '../core/app';
import { BUDGET } from '../core/config';
import { HttpError } from '../core/http';
import { limiter } from '../core/limit';
import * as sequential from '../core/seq';
import { body, gameFor, namer } from '../core/shared';
import { MATCHES, type MatchRecord } from '../matches/service';
import { PUBLISHING } from '../publish/service';
import { STATS } from '../stats/service';
import { isPrivate, isPublic, listing } from './listing';
import { PRIOR } from './prior';
import {
  arrange,
  type Candidate,
  isSpike,
  type Likes,
  type Played,
  playedTogether,
  SCORE,
  scoreGames,
} from './score';
import { USAGE } from './service';

const SQL = `
CREATE TABLE usage_days (
  game TEXT NOT NULL, player TEXT NOT NULL, day TEXT NOT NULL,
  served INTEGER NOT NULL, testing INTEGER NOT NULL DEFAULT 0, at INTEGER NOT NULL,
  PRIMARY KEY (game, player, day, testing)
);
CREATE INDEX usage_days_player ON usage_days (player, day);
CREATE INDEX usage_days_day ON usage_days (day);
CREATE TABLE usage_ratings (
  game TEXT NOT NULL, player TEXT NOT NULL, testing INTEGER NOT NULL DEFAULT 0,
  up INTEGER NOT NULL, reason TEXT, at INTEGER NOT NULL, muted INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (game, player, testing)
);
CREATE INDEX usage_ratings_player ON usage_ratings (player);
CREATE TABLE usage_asked (
  player TEXT NOT NULL, game TEXT NOT NULL, testing INTEGER NOT NULL DEFAULT 0,
  at INTEGER NOT NULL, dismissed INTEGER,
  PRIMARY KEY (player, game, testing)
);
CREATE TABLE usage_games (
  game TEXT PRIMARY KEY, since INTEGER NOT NULL,
  score REAL NOT NULL DEFAULT 0, held TEXT, surge INTEGER, usual REAL, cleared TEXT
);
CREATE TABLE usage_excluded (player TEXT PRIMARY KEY, at INTEGER NOT NULL);`;

const HOUR = 3600_000;
const DAY = 24 * HOUR;
/** Matches shorter than this don't count. */
export const SHORTEST_MS = 5000;
/** Quiet after a player waves a prompt away. */
export const QUIET_MS = 30 * DAY;
/** How long after finishing a game the prompt may appear. */
const ASK_WITHIN_MS = HOUR;
const SAMPLE = 8;

/** Counted ratings: those of accounts nobody excluded or hid. */
const COUNTED = `FROM usage_ratings
  WHERE muted = 0 AND player NOT IN (SELECT player FROM usage_excluded)`;

interface GameRow {
  game: string;
  since: number;
  score: number;
  held: string | null;
  surge: number | null;
  usual: number | null;
  cleared: string | null;
}

/** `shortest` is the least time a match must last to count. */
export const usageFeature = ({ shortest }: { shortest?: number } = {}) =>
  defineFeature({
    name: 'usage',
    after: ['auth', 'matches', 'publish', 'stats'],
    migrations: [SQL],
    setup(app) {
      const { store } = app;
      const L = BUDGET.usage;
      // Development and browser tests finish games at once.
      const least = shortest ?? (app.config.dev ? 0 : SHORTEST_MS);
      const people = app.services.get(PLAYERS);
      const matches = app.services.get(MATCHES);
      const publishing = app.services.get(PUBLISHING);
      const listed = listing(app);
      const base = app.catalog;
      const pace = limiter(L.ratingsPerMinute, 60_000);

      let order = new Map<string, number>();
      let liked = new Map<string, number>();

      // ---- Counting

      const record = async (game: string, player: string, served: boolean, testing: boolean) => {
        const now = Date.now();
        const day = platformDay(now);
        const key = [game, player, day, +testing];
        const had = await store.get<{ served: number }>(
          'SELECT served FROM usage_days WHERE game = ? AND player = ? AND day = ? AND testing = ?',
          ...key,
        );
        if (had) {
          await store.run(
            `UPDATE usage_days SET served = CASE WHEN served > ? THEN served ELSE ? END, at = ?
             WHERE game = ? AND player = ? AND day = ? AND testing = ?`,
            +served,
            +served,
            now,
            ...key,
          );
          return;
        }
        const { n } = (await store.get<{ n: number }>(
          'SELECT count(*) AS n FROM usage_days WHERE player = ? AND day = ?',
          player,
          day,
        ))!;
        if (n >= L.gamesPerDay) return;
        await store.run(
          'INSERT INTO usage_days (game, player, day, served, testing, at) VALUES (?, ?, ?, ?, ?, ?)',
          game,
          player,
          day,
          +served,
          +testing,
          now,
        );
      };

      /** Drops public play and ratings from before a game was last listed. */
      const settle = async (game: GameSummary) => {
        const from = await listed.since(game);
        if (from === null) return;
        await store.run(
          'DELETE FROM usage_days WHERE game = ? AND testing = 0 AND at < ?',
          game.slug,
          from,
        );
        await store.run(
          'DELETE FROM usage_ratings WHERE game = ? AND testing = 0 AND at < ?',
          game.slug,
          from,
        );
        await store.run(
          'DELETE FROM usage_asked WHERE game = ? AND testing = 0 AND at < ?',
          game.slug,
          from,
        );
      };

      const pending = new Set<Promise<void>>();
      const finished = async (r: MatchRecord) => {
        if (!r.result || r.result.forfeit !== undefined || r.status !== 'finished') return;
        if ((r.endedAt ?? r.touchedAt) - r.startedAt < least) return;
        const game = await base.get(r.game);
        if (!game || game.hidden) return;
        const testing = isPrivate(game);
        if (!testing) {
          await settle(game);
          if (r.startedAt < ((await listed.since(game)) ?? 0)) return;
        }
        await store.tx(async () => {
          for (const { player } of r.seats) {
            const actor = player && (await people.get(player));
            // A device may have run a casual match, so it counts like local play.
            // Holding a seat shows the player was let in.
            if (actor && can(actor, 'game.count', { ownerId: game.ownerId }))
              await record(game.slug, player!, !r.direct, testing);
          }
        });
      };
      matches.onFinish(async (r) => {
        const p: Promise<void> = finished(r)
          .catch((e) => console.error(e))
          .finally(() => pending.delete(p));
        pending.add(p);
      });

      // When each account began its latest match of a game on its device.
      const timing = new Map<string, number>();
      app.services.get(STATS).onActivity(async (actor, game, kind) => {
        if (!can(actor, 'game.count', game)) return;
        if (game.manifest.onlineOnly || !playsLocally(game.manifest)) return;
        const key = `${actor.id} ${game.slug}`;
        const began = timing.get(key);
        const now = Date.now();
        if (kind !== 'finish') {
          // A restart keeps the first start of the past hour.
          if (began !== undefined && now - began < HOUR) return;
          timing.delete(key);
          timing.set(key, now);
          if (timing.size > L.timing) timing.delete(timing.keys().next().value!);
          return;
        }
        if (began === undefined || now - began < least) return;
        timing.delete(key);
        if (!isPrivate(game)) await settle(game);
        await record(game.slug, actor.id!, false, isPrivate(game));
      });

      // ---- Ratings

      const totals = async (game: string, testing: boolean): Promise<RatingTotals> => {
        const t: RatingTotals = { up: 0, down: 0, reasons: {} };
        for (const r of await store.all<{ up: number; reason: Dislike | null; n: number }>(
          `SELECT up, reason, count(*) AS n ${COUNTED} AND game = ? AND testing = ? GROUP BY up, reason`,
          game,
          +testing,
        )) {
          if (r.up) t.up += r.n;
          else {
            t.down += r.n;
            if (r.reason) t.reasons[r.reason] = r.n;
          }
        }
        return t;
      };
      const ratings = async (game: string): Promise<GameRatings> => ({
        ...(await totals(game, false)),
        testing: await totals(game, true),
      });
      const showLikes = (game: string, l: Likes) => {
        const share = likedShare(l);
        if (share === null) liked.delete(game);
        else liked.set(game, share);
      };

      // ---- Order

      const rowOf = async (game: string) =>
        store.get<GameRow>('SELECT * FROM usage_games WHERE game = ?', game);
      const sinceOf = async (g: GameSummary, row: GameRow | undefined) =>
        (await listed.since(g)) ?? row?.since ?? Date.now();

      async function recompute() {
        const games = (await base.list()).filter(isPublic);
        const now = Date.now();
        const today = platformDay(now);
        await store.tx(async () => {
          await store.run('DELETE FROM usage_days WHERE day <= ?', addDays(today, -USAGE_DAYS));
          // Games already here when counting began aren't new.
          const first = !(await store.get('SELECT 1 FROM usage_games LIMIT 1'));
          for (const g of games) {
            await store.run(
              'INSERT INTO usage_games (game, since) VALUES (?, ?) ON CONFLICT DO NOTHING',
              g.slug,
              first && g.ownerId === null ? 0 : now,
            );
            await settle(g);
          }
        });
        const candidates: Candidate[] = await sequential.map(games, async (g) => ({
          slug: g.slug,
          ownerId: g.ownerId,
          since: await sinceOf(g, await rowOf(g.slug)),
        }));
        const rows = await store.all<Played>(
          `SELECT game, player, day, served FROM usage_days
           WHERE testing = 0 AND day > ? AND player NOT IN (SELECT player FROM usage_excluded)
           ORDER BY day DESC LIMIT ?`,
          addDays(today, -SCORE.window),
          L.rows,
        );
        const joined = await people.joined([...new Set(rows.map((r) => r.player))]);
        const likes = new Map(
          (
            await store.all<Likes & { game: string }>(
              `SELECT game, sum(up) AS up, count(*) - sum(up) AS down ${COUNTED}
               AND testing = 0 GROUP BY game`,
            )
          ).map((r) => [r.game, r]),
        );
        liked = new Map();
        for (const [game, l] of likes) showLikes(game, l);

        const perDay = new Map<string, Map<string, number>>();
        for (const r of rows) {
          if (!joined.has(r.player)) continue;
          let d = perDay.get(r.game);
          if (!d) {
            d = new Map();
            perDay.set(r.game, d);
          }
          d.set(r.day, (d.get(r.day) ?? 0) + 1);
        }
        const scored = scoreGames(candidates, rows, joined, likes, today, now);
        const scores = new Map<string, number>();
        await store.tx(async () => {
          for (const { slug } of candidates) {
            const row = (await rowOf(slug))!;
            let score = scored.get(slug)!.score;
            if (row.held) score = row.score;
            else {
              const d = perDay.get(slug);
              const spike = [today, addDays(today, -1)].flatMap((day) => {
                if (!d || (row.cleared && day <= row.cleared)) return [];
                const count = d.get(day) ?? 0;
                const before = Array.from(
                  { length: 7 },
                  (_, i) => d.get(addDays(day, -i - 1)) ?? 0,
                );
                return isSpike(count, before)
                  ? [{ day, count, usual: before.reduce((a, b) => a + b, 0) / 7 }]
                  : [];
              })[0];
              if (spike) {
                await store.run(
                  'UPDATE usage_games SET held = ?, surge = ?, usual = ? WHERE game = ?',
                  spike.day,
                  spike.count,
                  spike.usual,
                  slug,
                );
                score = row.score;
              } else if (score !== row.score)
                await store.run('UPDATE usage_games SET score = ? WHERE game = ?', score, slug);
            }
            scores.set(slug, score);
          }
        });
        order = new Map(arrange(candidates, scores, PRIOR, joined.size, now).map((s, i) => [s, i]));
      }

      let catching: Promise<void> | null = null;
      const dress = <T extends GameSummary>(g: T): T => {
        const share = isPublic(g) ? liked.get(g.slug) : undefined;
        return share === undefined ? g : { ...g, liked: share };
      };
      app.catalog = {
        ...base,
        async list() {
          const games = await base.list();
          // A game listed since the last run gets its place now.
          if (games.some((g) => isPublic(g) && !order.has(g.slug))) {
            catching ??= recompute().finally(() => {
              catching = null;
            });
            await catching;
          }
          const at = (g: GameSummary) => order.get(g.slug) ?? order.size;
          return games.map(dress).sort((a, b) => at(a) - at(b));
        },
        async get(slug) {
          const g = await base.get(slug);
          return g && dress(g);
        },
      };

      app.services.provide(USAGE, {
        ratings,
        recompute,
        async together(least, each) {
          const rows = await store.all<{ game: string; player: string }>(
            `SELECT game, player FROM usage_days
             WHERE testing = 0 AND player NOT IN (SELECT player FROM usage_excluded)
             GROUP BY game, player ORDER BY max(day) DESC LIMIT ?`,
            L.rows,
          );
          const joined = await people.joined([...new Set(rows.map((r) => r.player))]);
          return playedTogether(
            rows.filter((r) => joined.has(r.player)),
            least,
            each,
          );
        },
        async since(slug) {
          return (await listed.since({ slug, ownerId: '' })) ?? (await rowOf(slug))?.since ?? null;
        },
      });

      const later = async () => void recompute().catch((e) => console.error(e));
      app.onStart(async () => {
        listed.onChange(async (slug, on) => {
          if (!on) return;
          await store.run('DELETE FROM usage_days WHERE game = ? AND testing = 0', slug);
          await store.run('DELETE FROM usage_ratings WHERE game = ? AND testing = 0', slug);
          await store.run('DELETE FROM usage_asked WHERE game = ? AND testing = 0', slug);
          await store.run(
            `INSERT INTO usage_games (game, since) VALUES (?, ?)
             ON CONFLICT (game) DO UPDATE SET since = excluded.since, score = 0, held = NULL,
             surge = NULL, usual = NULL, cleared = NULL`,
            slug,
            Date.now(),
          );
        });
        await recompute();
      });
      app.every(HOUR, recompute);

      people.onDelete(async (id) => {
        for (const t of ['usage_days', 'usage_ratings', 'usage_asked', 'usage_excluded'])
          await store.run(`DELETE FROM ${t} WHERE player = ?`, id);
        return later;
      });
      people.onHide(async (id, hidden) => {
        await store.run('UPDATE usage_ratings SET muted = ? WHERE player = ?', +hidden, id);
        store.afterCommit(later);
      });
      publishing.onRetire(async (slug) => {
        for (const t of ['usage_days', 'usage_ratings', 'usage_asked', 'usage_games'])
          await store.run(`DELETE FROM ${t} WHERE game = ?`, slug);
        order.delete(slug);
        liked.delete(slug);
      });

      // ---- Routes for players

      const mine = async (game: GameDetail, player: string) => {
        const testing = +isPrivate(game);
        if (!testing) await settle(game);
        const r = await store.get<{ up: number; reason: Dislike | null }>(
          'SELECT up, reason FROM usage_ratings WHERE game = ? AND player = ? AND testing = ?',
          game.slug,
          player,
          testing,
        );
        const last =
          (
            await store.get<{ at: number | null }>(
              'SELECT max(at) AS at FROM usage_days WHERE game = ? AND player = ? AND testing = ?',
              game.slug,
              player,
              testing,
            )
          )?.at ?? null;
        const rating: Rating | null = r
          ? { up: !!r.up, ...(r.reason ? { reason: r.reason } : {}) }
          : null;
        return { testing, rating, last };
      };
      const view = async (game: GameDetail, player: string): Promise<MyRating> => {
        const { rating, last } = await mine(game, player);
        return { can: !!rating || last !== null, rating };
      };
      const rateable = async (actor: Actor, slug: string) => {
        await Promise.all(pending);
        return gameFor(app, actor, slug, 'game.rate');
      };
      const small = { bodyBytes: 1024 };

      app.route('GET /api/games/:slug/rating', async ({ actor, params }) =>
        view(await rateable(actor, params.slug), actor.id!),
      );

      app.route(
        'POST /api/games/:slug/rating/ask',
        async ({ actor, params }): Promise<RatingAsk> => {
          const game = await rateable(actor, params.slug);
          const me = actor.id!;
          pace(me);
          return store.tx(async () => {
            const { testing, rating, last } = await mine(game, me);
            const now = Date.now();
            if (rating || last === null || now - last > ASK_WITHIN_MS) return { ask: false };
            const asked = (await store.get<{ same: number; at: number | null; off: number | null }>(
              `SELECT coalesce(sum(CASE WHEN game = ? AND testing = ? THEN 1 ELSE 0 END), 0) AS same, max(at) AS at,
                 max(dismissed) AS off FROM usage_asked WHERE player = ?`,
              game.slug,
              testing,
              me,
            ))!;
            if (
              asked.same ||
              (asked.at !== null && now - asked.at < DAY) ||
              (asked.off !== null && now - asked.off < QUIET_MS)
            )
              return { ask: false };
            await store.run(
              'INSERT INTO usage_asked (player, game, testing, at) VALUES (?, ?, ?, ?)',
              me,
              game.slug,
              testing,
              now,
            );
            return { ask: true };
          });
        },
        small,
      );

      app.route(
        'POST /api/games/:slug/rating/dismiss',
        async ({ actor, params }) => {
          const game = await rateable(actor, params.slug);
          pace(actor.id!);
          await store.run(
            'UPDATE usage_asked SET dismissed = ? WHERE player = ? AND game = ? AND testing = ?',
            Date.now(),
            actor.id,
            game.slug,
            +isPrivate(game),
          );
          return { ok: true };
        },
        small,
      );

      app.route(
        'POST /api/games/:slug/rating',
        async ({ actor, params, body: read }): Promise<MyRating> => {
          const game = await rateable(actor, params.slug);
          const me = actor.id!;
          pace(me);
          const { up, reason } = body<Rating>(await read());
          if (typeof up !== 'boolean') throw new HttpError(400, 'Choose thumbs up or down');
          if (reason != null && (up || !isDislike(reason)))
            throw new HttpError(400, 'Choose one of the reasons');
          const { testing, rating, last } = await mine(game, me);
          if (!rating && last === null) throw new HttpError(403, 'Finish a game to rate it');
          // The account may have gone while the body arrived.
          if (!(await people.get(me))) throw new HttpError(401, 'Sign in first');
          await store.run(
            `INSERT INTO usage_ratings (game, player, testing, up, reason, at) VALUES (?, ?, ?, ?, ?, ?)
             ON CONFLICT (game, player, testing) DO UPDATE SET up = excluded.up,
             reason = excluded.reason, at = excluded.at, muted = 0`,
            game.slug,
            me,
            testing,
            +up,
            reason ?? null,
            Date.now(),
          );
          if (!testing) showLikes(game.slug, await totals(game.slug, false));
          return view(game, me);
        },
        small,
      );

      // ---- Routes for makers and moderators

      app.route('GET /api/usage/ratings/:id', async ({ actor, params }): Promise<GameRatings> => {
        const mod = can(actor, 'moderate');
        const made = await publishing.game(params.id);
        const slug = made ? made.slug : mod ? (await base.get(params.id))?.slug : null;
        if (!slug || !(mod || (made && can(actor, 'game.edit', made))))
          throw new HttpError(404, 'That game has no ratings');
        return ratings(slug);
      });

      const mod = { allow: 'moderate' as const, bodyBytes: 1024 };
      const review = async (): Promise<UsageReview> => {
        const held = await store.all<GameRow>(
          'SELECT * FROM usage_games WHERE held IS NOT NULL ORDER BY held DESC LIMIT 50',
        );
        const out: UsageReview['held'] = [];
        for (const h of held) {
          const game = await base.get(h.game);
          if (!game) continue;
          const ids = (
            await store.all<{ player: string }>(
              `SELECT player FROM usage_days WHERE game = ? AND day = ? AND testing = 0
               AND player NOT IN (SELECT player FROM usage_excluded) LIMIT 500`,
              h.game,
              h.held,
            )
          ).map((r) => r.player);
          const joined = await people.joined(ids);
          const newest = [...joined].sort((a, b) => b[1] - a[1]).slice(0, SAMPLE);
          const name = await namer(
            app,
            newest.map(([id]) => id),
          );
          out.push({
            slug: h.game,
            name: game.manifest.name,
            day: h.held!,
            players: h.surge ?? 0,
            usual: Math.round(h.usual ?? 0),
            sample: newest.map(([id]) => ({ id, name: name(id) })),
          });
        }
        const off = (
          await store.all<{ player: string }>(
            'SELECT player FROM usage_excluded ORDER BY at DESC LIMIT 200',
          )
        ).map((r) => r.player);
        return {
          held: out,
          excluded: await sequential.map(off, async (id) => ({
            id,
            name: (await people.get(id))?.name ?? 'Former player',
          })),
        };
      };
      app.route('GET /api/usage/review', review, mod);
      app.route(
        'POST /api/usage/release/:slug',
        async ({ params }) => {
          await store.run(
            'UPDATE usage_games SET held = NULL, surge = NULL, usual = NULL, cleared = ? WHERE game = ?',
            platformDay(),
            params.slug,
          );
          await recompute();
          return review();
        },
        mod,
      );
      app.route(
        'GET /api/usage/exclude/:id',
        async ({ params }) => ({
          excluded: !!(await store.get('SELECT 1 FROM usage_excluded WHERE player = ?', params.id)),
        }),
        mod,
      );
      app.route(
        'POST /api/usage/exclude/:id',
        async ({ params, body: read }) => {
          const { excluded } = body<{ excluded: boolean }>(await read());
          if (typeof excluded !== 'boolean') throw new HttpError(400, 'Say whether to exclude');
          const who = await people.get(params.id);
          if (!who || !hasAccount(who)) throw new HttpError(404, 'That player no longer exists');
          if (excluded)
            await store.run(
              'INSERT INTO usage_excluded (player, at) VALUES (?, ?) ON CONFLICT DO NOTHING',
              params.id,
              Date.now(),
            );
          else await store.run('DELETE FROM usage_excluded WHERE player = ?', params.id);
          await recompute();
          return { excluded };
        },
        mod,
      );
    },
  });

export default usageFeature();
