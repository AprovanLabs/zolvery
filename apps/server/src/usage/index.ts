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
  type PopularityDay,
  type PopularityHistory,
  type PopularityReport,
  type Rating,
  type RatingAsk,
  type RatingTotals,
  USAGE_DAYS,
  type UsageReview,
} from 'zolvery/platform';
import { addDays, daysBetween, periodEnd, platformDay, playsLocally } from 'zolvery/runtime';
import { defineFeature, PLAYERS } from '../core/app';
import { BUDGET } from '../core/config';
import { HttpError } from '../core/http';
import { limiter } from '../core/limit';
import * as sequential from '../core/seq';
import { body, gameFor, listeners, namer, serializer } from '../core/shared';
import { inBatches, insertRows, type Param } from '../core/store';
import { offerTotals, type Total } from '../core/totals';
import { FAVORITES } from '../favorites/service';
import { MATCHES, type MatchRecord } from '../matches/service';
import { memo, parts } from '../publish/memo';
import { PUBLISHING } from '../publish/service';
import { STATS } from '../stats/service';
import { isPrivate, isPublic, listing } from './listing';
import { type Asked, type Measured, measure, report } from './popularity';
import { PRIOR } from './prior';
import {
  arrange,
  type Candidate,
  isSpike,
  type Likes,
  makersOf,
  type Played,
  playedTogether,
  type Rated,
  SCORE,
  scoreGames,
  topRated,
  trends,
  usualLike,
  weighRatings,
} from './score';
import { type Raters, type RatingEvent, USAGE } from './service';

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
/** Prompts waved away in a row before asking rests, and for how long. */
export const SKIPS = 3;
export const QUIET_MS = 7 * DAY;
/** How long after finishing a game the prompt may appear. */
const ASK_WITHIN_MS = HOUR;
const SAMPLE = 8;

/** When the last `days` platform days began, today included. */
const startOf = (days: number, now: number) => periodEnd('day', now)! - days * DAY;

/** Tables that grow with play, and their keys. */
const KEYS = {
  usage_days: 'game, player, day, testing',
  usage_ratings: 'game, player, testing',
  usage_asked: 'player, game, testing',
};
type Bulk = keyof typeof KEYS;
const BULK = Object.keys(KEYS) as Bulk[];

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

/** `shortest` is the least time a match must last to count, `page` the rows read at once. */
export const usageFeature = ({
  shortest,
  page = BUDGET.usage.page,
}: {
  shortest?: number;
  page?: number;
} = {}) =>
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
      const recounts = limiter(L.recountsPerMinute, 60_000);

      let order = new Map<string, number>();
      let measured = { scores: new Map<string, number>(), players: 0 };
      let liked = new Map<string, number>();
      let marks = new Map<string, Pick<GameSummary, 'trending' | 'topRated'>>();
      let snapshot = { at: 0, players: 0, sparse: true, games: [] as Measured[] };
      const stats = app.services.get(STATS);
      const reports = listeners<[PopularityReport]>();
      const rated = listeners<[RatingEvent]>();

      // ---- Counting

      /** Counts a day of play. Call inside a transaction. */
      const record = async (game: string, player: string, served: boolean, testing: boolean) => {
        await store.guard(`usage:${player}`);
        const now = Date.now();
        const day = platformDay(now);
        // One statement updates the day's row or adds it while the player is under the cap.
        await store.run(
          `INSERT INTO usage_days (game, player, day, served, testing, at)
           SELECT CAST(? AS TEXT), CAST(? AS TEXT), CAST(? AS TEXT), CAST(? AS INTEGER),
             CAST(? AS INTEGER), CAST(? AS BIGINT)
           FROM (SELECT count(*) AS n,
               count(CASE WHEN game = ? AND testing = ? THEN 1 END) AS mine
             FROM usage_days WHERE player = ? AND day = ?) d
           WHERE d.mine > 0 OR d.n < ?
           ON CONFLICT (game, player, day, testing) DO UPDATE SET
             served = CASE WHEN excluded.served > usage_days.served
               THEN excluded.served ELSE usage_days.served END,
             at = excluded.at`,
          game,
          player,
          day,
          +served,
          +testing,
          now,
          game,
          +testing,
          player,
          day,
          L.gamesPerDay,
        );
      };

      /** Deletes at most `limit` matching rows. */
      const dropSome = async (t: Bulk, where: string, params: Param[], limit: number) =>
        (
          await store.run(
            `DELETE FROM ${t} WHERE (${KEYS[t]}) IN (SELECT ${KEYS[t]} FROM ${t} WHERE ${where} LIMIT ?)`,
            ...params,
            limit,
          )
        ).changes;
      /** Deletes every matching row, a batch at a time. Call outside a transaction. */
      const dropAll = (t: Bulk, where: string, ...params: Param[]) =>
        inBatches(store, (limit) => dropSome(t, where, params, limit));
      /**
       * Deletes matching rows from inside a transaction. What doesn't fit one
       * batch goes after the commit, narrowed to `rest`.
       */
      const drop = async (
        t: Bulk,
        where: string,
        params: Param[],
        rest: [string, Param[]] = [where, params],
      ) => {
        const most = BUDGET.db.batchRows;
        if ((await dropSome(t, where, params, most)) === most)
          store.afterCommit(() => dropAll(t, rest[0], ...rest[1]));
      };

      /** Drops public play and ratings from before a game was last listed. */
      const settle = async (slug: string, from: number | null | undefined) => {
        if (from === null || from === undefined) return;
        for (const t of BULK) {
          const where = 'game = ? AND testing = 0 AND at < ?';
          // Nearly always there is nothing, which a read finds without a transaction.
          if (await store.get(`SELECT 1 FROM ${t} WHERE ${where} LIMIT 1`, slug, from))
            await dropAll(t, where, slug, from);
        }
      };

      const pending = new Set<Promise<void>>();
      const finished = async (r: MatchRecord) => {
        if (!r.result || r.result.forfeit !== undefined || r.status !== 'finished') return;
        if ((r.endedAt ?? r.touchedAt) - r.startedAt < least) return;
        const game = await base.get(r.game);
        if (!game || game.hidden) return;
        const testing = isPrivate(game);
        if (!testing) {
          const from = await listed.since(game);
          await settle(game.slug, from);
          if (r.startedAt < (from ?? 0)) return;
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
      stats.onActivity(async (actor, game, kind) => {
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
        if (!isPrivate(game)) await settle(game.slug, await listed.since(game));
        await store.tx(async () => {
          if (await people.get(actor.id!))
            await record(game.slug, actor.id!, false, isPrivate(game));
        });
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

      const rowsOf = async (slugs: readonly string[]) => {
        const out = new Map<string, GameRow>();
        for (const part of parts(slugs, BUDGET.db.batchRows))
          for (const r of await store.all<GameRow>(
            'SELECT * FROM usage_games WHERE game IN (?)',
            part,
          ))
            out.set(r.game, r);
        return out;
      };
      const firstSeen = memo<number | null>(
        store,
        BUDGET.review.remembered,
        async (slugs) => new Map([...(await rowsOf(slugs))].map(([k, r]) => [k, r.since])),
        null,
      );
      const sinceAll = async (slugs: readonly string[]) => {
        const out = await listed.sinceAll(slugs.map((slug) => ({ slug, ownerId: '' })));
        for (const [slug, at] of await firstSeen.many(slugs.filter((s) => !out.has(s))))
          if (at !== null) out.set(slug, at);
        return out;
      };

      const joinedOf = async (rows: readonly { player: string }[]) => {
        const out = new Map<string, number>();
        for (const part of parts([...new Set(rows.map((r) => r.player))], page))
          for (const [id, at] of await people.joined(part)) out.set(id, at);
        return out;
      };

      /** Reads up to `L.rows` rows a page at a time, each page after the last row before it. */
      const pages = async <R>(
        read: (after: R | undefined, limit: number) => Promise<R[]>,
        most: number = L.rows,
      ): Promise<R[]> => {
        const out: R[] = [];
        while (out.length < most) {
          const limit = Math.min(page, most - out.length);
          const got = await read(out.at(-1), limit);
          out.push(...got);
          if (got.length < limit) break;
        }
        return out;
      };

      /** Days of public play from `from` through `to`, newest first. */
      const daysOfPlay = (from: string, to: string) =>
        pages<Played>((after, limit) =>
          store.all<Played>(
            `SELECT game, player, day, served FROM usage_days
             WHERE testing = 0 AND day >= ? AND day <= ?
             AND player NOT IN (SELECT player FROM usage_excluded)
             ${after ? 'AND (day, game, player) < (?, ?, ?)' : ''}
             ORDER BY day DESC, game DESC, player DESC LIMIT ?`,
            from,
            to,
            ...(after ? [after.day, after.game, after.player] : []),
            limit,
          ),
        );

      async function recount() {
        const games = (await base.list()).filter(isPublic);
        const slugs = games.map((g) => g.slug);
        const now = Date.now();
        const today = platformDay(now);
        await dropAll('usage_days', 'day <= ?', addDays(today, -USAGE_DAYS));
        const known = await rowsOf(slugs);
        const fresh = games.filter((g) => !known.has(g.slug));
        if (fresh.length) {
          // Games already here when counting began aren't new.
          const first = !(await store.get('SELECT 1 FROM usage_games LIMIT 1'));
          await insertRows(
            store,
            'usage_games',
            fresh.map((g) => ({ game: g.slug, since: first && g.ownerId === null ? 0 : now })),
            { ignore: true },
          );
          firstSeen.forget();
          for (const [k, r] of await rowsOf(fresh.map((g) => g.slug))) known.set(k, r);
        }
        const listedAt = await listed.sinceAll(games);
        for (const [slug, from] of listedAt) await settle(slug, from);
        const candidates: Candidate[] = games.map((g) => ({
          slug: g.slug,
          ownerId: g.ownerId,
          since: listedAt.get(g.slug) ?? known.get(g.slug)?.since ?? Date.now(),
        }));
        const rows = await daysOfPlay(addDays(today, 1 - SCORE.window), today);
        const likes = new Map<string, RatingTotals>();
        for (const r of await store.all<{
          game: string;
          up: number;
          reason: Dislike | null;
          n: number;
        }>(`SELECT game, up, reason, count(*) AS n ${COUNTED} AND testing = 0
             GROUP BY game, up, reason`)) {
          const t = likes.get(r.game) ?? { up: 0, down: 0, reasons: {} };
          if (r.up) t.up += r.n;
          else {
            t.down += r.n;
            if (r.reason) t.reasons[r.reason] = r.n;
          }
          likes.set(r.game, t);
        }
        liked = new Map();
        for (const [game, l] of likes) showLikes(game, l);

        const votes = await pages<Rated>(
          (after, limit) =>
            store.all<Rated>(
              `SELECT game, player, up, at ${COUNTED} AND testing = 0
               ${after ? 'AND (at, game, player) < (?, ?, ?)' : ''}
               ORDER BY at DESC, game DESC, player DESC LIMIT ?`,
              ...(after ? [after.at, after.game, after.player] : []),
              limit,
            ),
          L.weighed,
        );
        const off = new Set(
          (await store.all<{ player: string }>('SELECT player FROM usage_excluded')).map(
            (r) => r.player,
          ),
        );
        const owners = new Map(games.map((g) => [g.slug, g.ownerId]));
        const fans = ((await app.services.find(FAVORITES)?.all(L.weighed)) ?? []).filter(
          (f) => owners.has(f.game) && owners.get(f.game) !== f.player && !off.has(f.player),
        );
        const joined = await joinedOf([...rows, ...votes, ...fans]);
        const players = new Set(rows.filter((r) => joined.has(r.player)).map((r) => r.player)).size;
        const kept = new Map<string, Set<string>>();
        for (const f of fans) {
          if (!joined.has(f.player)) continue;
          const set = kept.get(f.game) ?? new Set<string>();
          set.add(f.player);
          kept.set(f.game, set);
        }
        const weighed = weighRatings(candidates, votes, joined, makersOf(candidates, rows), now);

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
        const scored = scoreGames(candidates, rows, joined, weighed, today, now, kept);
        const scores = new Map<string, number>();
        const frozen = new Set<string>();
        for (const part of parts(slugs, BUDGET.db.batchRows))
          await store.tx(async () => {
            for (const slug of part) frozen.delete(slug);
            const held = await rowsOf(part);
            for (const slug of part) {
              const row = held.get(slug);
              // Retired meanwhile.
              if (!row) continue;
              let score = scored.get(slug)!.score;
              if (row.held) {
                score = row.score;
                frozen.add(slug);
              } else {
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
                  frozen.add(slug);
                } else if (score !== row.score)
                  await store.run('UPDATE usage_games SET score = ? WHERE game = ?', score, slug);
              }
              scores.set(slug, score);
            }
          });
        const arranged = arrange(candidates, scores, PRIOR, players, now);
        order = new Map(arranged.map((s, i) => [s, i]));
        measured = { scores, players };

        // A cut-off record misses the earlier days trends compare with.
        const cut =
          rows.length >= L.rows && daysBetween(rows.at(-1)!.day, today) < 2 * SCORE.trendDays - 1;
        const trend = trends(
          candidates,
          scored,
          frozen,
          cut ? 0 : players,
          usualLike(weighed.values()),
        );
        const best = new Set(topRated(candidates, likes, weighed));
        const next = new Map<string, Pick<GameSummary, 'trending' | 'topRated'>>();
        for (const [i, slug] of trend.top.entries()) next.set(slug, { trending: i + 1 });
        for (const [i, slug] of [...best].entries())
          next.set(slug, { ...next.get(slug), topRated: i + 1 });
        marks = next;

        const asked = new Map(
          (
            await store.all<Asked & { game: string }>(
              `SELECT a.game, count(*) AS asked, count(a.dismissed) AS dismissed,
                 count(r.player) AS answered
               FROM usage_asked a LEFT JOIN usage_ratings r
                 ON r.game = a.game AND r.player = a.player AND r.testing = 0
               WHERE a.testing = 0 GROUP BY a.game`,
            )
          ).map((r) => [r.game, r]),
        );
        const played = await stats.counts(slugs, startOf(SCORE.window, now));
        const bySlug = new Map(games.map((g) => [g.slug, g]));
        snapshot = {
          at: now,
          players,
          sparse: trend.sparse,
          games: arranged.flatMap((slug, i) => {
            const score = scores.get(slug);
            if (score === undefined) return [];
            return measure(bySlug.get(slug)!, {
              rank: i + 1,
              score,
              held: frozen.has(slug),
              s: scored.get(slug)!,
              ratings: likes.get(slug),
              favorites: kept.get(slug)?.size ?? 0,
              asked: asked.get(slug),
              played: played.get(slug),
              trend: trend.of.get(slug) ?? 0,
              place: next.get(slug)?.trending,
              topRated: best.has(slug),
            });
          }),
        };
      }

      // One run at a time, so an older one can't replace a newer one's order.
      const turn = serializer();
      const recompute = async () => {
        await turn('', recount);
        if (reports.size) await reports.tell(await popularity());
      };
      const popularity = async (): Promise<PopularityReport> => {
        if (!snapshot.at) await turn('', recount);
        const { at, players, sparse, games } = snapshot;
        return report(at, players, sparse, games, (await app.catalog.list()).filter(isPublic));
      };
      const popularityOf = async (slug: string) =>
        (await popularity()).games.find((g) => g.slug === slug) ?? null;

      const history = async (slug: string, days: number = SCORE.window) => {
        const n = Math.max(1, Math.min(USAGE_DAYS, Math.floor(days) || SCORE.window));
        const now = Date.now();
        const from = startOf(n, now);
        const first = platformDay(from);
        const out = new Map<string, PopularityDay>();
        for (let i = 0; i < n; i++) {
          const day = addDays(first, i);
          out.set(day, {
            day,
            players: 0,
            likes: 0,
            dislikes: 0,
            asked: 0,
            dismissed: 0,
            plays: 0,
            finished: 0,
          });
        }
        const on = (at: number) => out.get(platformDay(at));
        for (const r of await store.all<{ day: string; n: number }>(
          `SELECT day, count(*) AS n FROM usage_days WHERE game = ? AND testing = 0 AND day >= ?
           AND player NOT IN (SELECT player FROM usage_excluded) GROUP BY day`,
          slug,
          first,
        )) {
          const d = out.get(r.day);
          if (d) d.players = r.n;
        }
        for (const r of await store.all<{ up: number; at: number }>(
          `SELECT up, at ${COUNTED} AND game = ? AND testing = 0 AND at >= ?
           ORDER BY at DESC LIMIT ?`,
          slug,
          from,
          L.rows,
        )) {
          const d = on(r.at);
          if (d && r.up) d.likes++;
          else if (d) d.dislikes++;
        }
        for (const r of await store.all<{ at: number; dismissed: number | null }>(
          `SELECT at, dismissed FROM usage_asked WHERE game = ? AND testing = 0 AND at >= ?
           ORDER BY at DESC LIMIT ?`,
          slug,
          from,
          L.rows,
        )) {
          const d = on(r.at);
          if (!d) continue;
          d.asked++;
          if (r.dismissed !== null) d.dismissed++;
        }
        for (const [day, c] of await stats.daily(slug, first)) Object.assign(out.get(day) ?? {}, c);
        return [...out.values()];
      };
      app.onClose(() => turn('', async () => {}));

      let catching: Promise<void> | null = null;
      const dress = <T extends GameSummary>(g: T): T => {
        if (!isPublic(g)) return g;
        const share = liked.get(g.slug);
        const mark = marks.get(g.slug);
        if (share === undefined && !mark) return g;
        return { ...g, ...(share === undefined ? {} : { liked: share }), ...mark };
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

      offerTotals(app, async ({ from, to }) => {
        const given = await store.all<{ game: string; player: string; up: number }>(
          `SELECT game, player, up ${COUNTED} AND testing = 0 AND at >= ? AND at < ?
           ORDER BY at DESC LIMIT ?`,
          from,
          to,
          L.rows,
        );
        const asked = await store.all<{ game: string; player: string; dismissed: number | null }>(
          `SELECT game, player, dismissed FROM usage_asked
           WHERE testing = 0 AND at >= ? AND at < ?
           AND player NOT IN (SELECT player FROM usage_excluded) ORDER BY at DESC LIMIT ?`,
          from,
          to,
          L.rows,
        );
        const offered = <R extends { game: string; player: string }>(
          rows: R[],
          plain: string,
          of: (r: R) => Record<string, number>,
        ): Total[] => {
          const out = new Map<string, { players: string[]; figures: Record<string, number> }>();
          for (const r of rows) {
            let t = out.get(r.game);
            if (!t) {
              if (out.size >= BUDGET.insights.totals) continue;
              t = { players: [], figures: {} };
              out.set(r.game, t);
            }
            t.players.push(r.player);
            for (const [k, n] of Object.entries(of(r))) t.figures[k] = (t.figures[k] ?? 0) + n;
          }
          return [...out].map(([game, t]) => ({ what: 'ratings', game, plain: [plain], ...t }));
        };
        return [
          ...offered(given, 'ratings', (r) => ({
            ratings: 1,
            likes: r.up ? 1 : 0,
            dislikes: r.up ? 0 : 1,
          })),
          ...offered(asked, 'asked', (r) => ({
            asked: 1,
            dismissed: r.dismissed === null ? 0 : 1,
          })),
        ];
      });

      app.services.provide(USAGE, {
        ratings,
        recompute,
        rank: (slugs, prior) =>
          arrange(
            slugs.map((slug) => ({ slug, ownerId: null, since: 0 })),
            measured.scores,
            prior,
            measured.players,
            Date.now(),
          ),
        async together(least, each) {
          const rows = await pages<{ game: string; player: string; last: string }>((after, limit) =>
            store.all(
              `SELECT game, player, max(day) AS last FROM usage_days
                 WHERE testing = 0 AND player NOT IN (SELECT player FROM usage_excluded)
                 GROUP BY game, player
                 ${after ? 'HAVING (max(day), game, player) < (?, ?, ?)' : ''}
                 ORDER BY max(day) DESC, game DESC, player DESC LIMIT ?`,
              ...(after ? [after.last, after.game, after.player] : []),
              limit,
            ),
          );
          const joined = await joinedOf(rows);
          return playedTogether(
            rows.filter((r) => joined.has(r.player)),
            least,
            each,
          );
        },
        since: async (slug) => (await sinceAll([slug])).get(slug) ?? null,
        sinceAll,
        async played(from, to) {
          const rows = await daysOfPlay(from, to);
          const joined = await joinedOf(rows);
          return rows.filter((r) => joined.has(r.player));
        },
        popularity,
        async raters(each) {
          const out = new Map<string, Raters>();
          const read = async (which: keyof Raters, from: string) => {
            const rows = await store.all<{ game: string; player: string }>(
              `SELECT game, player FROM (
                 SELECT game, player, row_number() OVER (PARTITION BY game ORDER BY at DESC, player) AS place
                 ${from}) ranked WHERE place <= ? LIMIT ?`,
              each,
              L.rows,
            );
            for (const r of rows) {
              let g = out.get(r.game);
              if (!g) {
                g = { rated: [], asked: [] };
                out.set(r.game, g);
              }
              g[which].push(r.player);
            }
          };
          await read('rated', `${COUNTED} AND testing = 0`);
          await read('asked', 'FROM usage_asked WHERE testing = 0');
          return out;
        },
        popularityOf,
        history,
        onPopularity: reports.add,
        onRating: rated.add,
      });

      const later = () => void recompute().catch((e) => console.error(e));
      app.onStart(async () => {
        listed.onChange(async (slug, on) => {
          if (!on) return;
          const now = Date.now();
          for (const t of BULK)
            await drop(
              t,
              'game = ? AND testing = 0',
              [slug],
              [
                'game = ? AND testing = 0 AND at < ?',
                [slug, (await listed.since({ slug, ownerId: '' })) ?? now],
              ],
            );
          await store.run(
            `INSERT INTO usage_games (game, since) VALUES (?, ?)
             ON CONFLICT (game) DO UPDATE SET since = excluded.since, score = 0, held = NULL,
             surge = NULL, usual = NULL, cleared = NULL`,
            slug,
            now,
          );
          firstSeen.forget();
        });
        await recompute();
      });
      app.every(HOUR, recompute);

      people.onDelete(
        async (id) => {
          for (const t of [...BULK, 'usage_excluded'])
            await store.run(`DELETE FROM ${t} WHERE player = ?`, id);
          return later;
        },
        {
          async drain(id) {
            for (const t of BULK) await dropAll(t, 'player = ?', id);
          },
        },
      );
      people.onHide(async (id, hidden) => {
        await store.run('UPDATE usage_ratings SET muted = ? WHERE player = ?', +hidden, id);
        store.afterCommit(later);
      });
      publishing.onRetire(async (slug) => {
        // A retired slug is never used again.
        for (const t of BULK) await drop(t, 'game = ?', [slug]);
        await store.run('DELETE FROM usage_games WHERE game = ?', slug);
        firstSeen.forget();
        store.afterCommit(() => {
          order.delete(slug);
          measured.scores.delete(slug);
          liked.delete(slug);
          marks.delete(slug);
        });
      });

      // ---- Routes for players

      const current = async (game: GameDetail) => {
        if (!isPrivate(game)) await settle(game.slug, await listed.since(game));
      };
      const mine = async (game: GameDetail, player: string) => {
        const testing = +isPrivate(game);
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
      /** Whether to ask about a game the player hasn't rated: once, and not after several skips. */
      const due = async (game: string, player: string, testing: number) => {
        const same = await store.get(
          'SELECT 1 FROM usage_asked WHERE player = ? AND game = ? AND testing = ?',
          player,
          game,
          testing,
        );
        if (same) return false;
        const lately = await store.all<{ dismissed: number | null }>(
          'SELECT dismissed FROM usage_asked WHERE player = ? ORDER BY at DESC LIMIT ?',
          player,
          SKIPS,
        );
        return !(
          lately.length === SKIPS &&
          lately.every((a) => a.dismissed !== null) &&
          Date.now() - lately[0].dismissed! < QUIET_MS
        );
      };
      const view = async (game: GameDetail, player: string): Promise<MyRating> => {
        await current(game);
        const { testing, rating, last } = await mine(game, player);
        const out: MyRating = { can: !!rating || last !== null, rating };
        if (rating || !(await due(game.slug, player, testing))) return out;
        const today = await store.get<{ n: number }>(
          'SELECT count(*) AS n FROM usage_days WHERE player = ? AND day = ?',
          player,
          platformDay(),
        );
        return today!.n < L.gamesPerDay ? { ...out, ask: least } : out;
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
          await current(game);
          return store.tx(async () => {
            await store.guard(`usage:${me}`);
            const { testing, rating, last } = await mine(game, me);
            const now = Date.now();
            if (rating || last === null || now - last > ASK_WITHIN_MS) return { ask: false };
            if (!(await due(game.slug, me, testing))) return { ask: false };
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
          await current(game);
          const at = Date.now();
          const { testing, changed } = await store.tx(async () => {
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
              at,
            );
            return { testing, changed: !!rating };
          });
          if (!testing) {
            showLikes(game.slug, await totals(game.slug, false));
            await rated.tell({
              slug: game.slug,
              up,
              ...(reason ? { reason } : {}),
              changed,
              at,
            });
          }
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
      app.route('GET /api/usage/popularity', popularity, mod);
      app.route(
        'POST /api/usage/popularity',
        async ({ actor }) => {
          recounts(actor.id!);
          await recompute();
          return popularity();
        },
        mod,
      );
      app.route(
        'GET /api/usage/popularity/:slug',
        async ({ params, url }): Promise<PopularityHistory> => {
          const game = await popularityOf(params.slug);
          if (!game) throw new HttpError(404, "That game isn't in the catalog");
          const days = Number(url.searchParams.get('days')) || SCORE.window;
          return { game, days: await history(game.slug, days) };
        },
        mod,
      );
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
