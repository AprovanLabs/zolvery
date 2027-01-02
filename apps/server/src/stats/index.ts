import {
  type Activity,
  can,
  type GameError,
  type MakerGame,
  type PlayCount,
  type StatsDay,
  type StatsDetail,
  type StatsSummary,
} from 'zolvery/platform';
import { platformDay } from 'zolvery/runtime';
import { defineFeature } from '../core/app';
import { BUDGET } from '../core/config';
import { HttpError } from '../core/http';
import { limiter } from '../core/limit';
import * as sequential from '../core/seq';
import { body, gameFor } from '../core/shared';
import { MATCHES } from '../matches/service';
import { parts } from '../publish/memo';
import { PUBLISHING } from '../publish/service';
import { STATS, type Stats } from './service';

const SQL = `
CREATE TABLE stats_days (
  game TEXT NOT NULL, day TEXT NOT NULL,
  plays INTEGER NOT NULL DEFAULT 0, finished INTEGER NOT NULL DEFAULT 0,
  errors INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (game, day)
);
CREATE TABLE stats_errors (
  game TEXT NOT NULL, source TEXT NOT NULL, message TEXT NOT NULL,
  count INTEGER NOT NULL, last INTEGER NOT NULL, version INTEGER,
  PRIMARY KEY (game, source, message)
);`;

const DAY = 86_400_000;
const DAYS = 14;
const KEPT_ERRORS = 20;
const MESSAGE = 200;
/** Counts and errors one address may send a minute. */
export const CLIENT_LIMIT = 120;
export const CLIENT_FAULTS = 5;

const tidy = (m: string) =>
  m
    .slice(0, 1000)
    .replace(/\p{Cc}+/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, MESSAGE) || 'Unknown error';

export default defineFeature({
  name: 'stats',
  after: ['auth', 'matches', 'publish'],
  migrations: [SQL],
  setup(app) {
    const { store } = app;
    const matches = app.services.get(MATCHES);
    const publishing = app.services.get(PUBLISHING);
    // Addresses stay in memory only.
    const perClient = app.clientLimit(CLIENT_LIMIT, 60_000);
    const perClientFault = app.clientLimit(CLIENT_FAULTS, 60_000);
    const overall = limiter(1200, 60_000);
    const perGame = limiter(300, 60_000);
    const perFault = limiter(20, 60_000);

    const bump = async (game: string, col: 'plays' | 'finished' | 'errors') =>
      store.run(
        `INSERT INTO stats_days (game, day, ${col}) VALUES (?, ?, 1)
         ON CONFLICT (game, day) DO UPDATE SET ${col} = stats_days.${col} + 1`,
        game,
        platformDay(),
      );

    const fault = async (
      game: string,
      version: string,
      source: GameError['source'],
      raw: string,
    ) => {
      const release = await publishing.release(version);
      if (release?.slug !== game) return;
      await store.tx(async () => {
        await bump(game, 'errors');
        await store.run(
          `INSERT INTO stats_errors (game, source, message, count, last, version) VALUES (?, ?, ?, 1, ?, ?)
           ON CONFLICT (game, source, message) DO UPDATE SET count = stats_errors.count + 1,
           last = excluded.last, version = excluded.version`,
          game,
          source,
          tidy(raw),
          Date.now(),
          release.number,
        );
        await store.run(
          `DELETE FROM stats_errors WHERE game = ? AND NOT EXISTS (
           SELECT 1 FROM (SELECT source, message FROM stats_errors WHERE game = ?
           ORDER BY last DESC, source, message LIMIT ?) kept
           WHERE kept.source = stats_errors.source AND kept.message = stats_errors.message)`,
          game,
          game,
          KEPT_ERRORS,
        );
      });
    };

    const heard: Parameters<Stats['onActivity']>[0][] = [];
    const tally = () => {
      const out = new Map<string, PlayCount>();
      const add = (k: string, plays: number, finished: number) => {
        const c = out.get(k) ?? { plays: 0, finished: 0 };
        out.set(k, { plays: c.plays + plays, finished: c.finished + Math.min(finished, plays) });
      };
      return { out, add };
    };
    app.services.provide(STATS, {
      onActivity: (fn) => void heard.push(fn),
      async counts(slugs, since) {
        const { out, add } = tally();
        for (const part of parts(slugs, BUDGET.db.batchRows)) {
          for (const m of await matches.counts(part, since)) add(m.game, m.started, m.finished);
          for (const d of await store.all<PlayCount & { game: string }>(
            `SELECT game, sum(plays) AS plays, sum(finished) AS finished
             FROM stats_days WHERE game IN (?) AND day >= ? GROUP BY game`,
            part,
            platformDay(since),
          ))
            add(d.game, d.plays, d.finished);
        }
        return out;
      },
      async daily(slug, day) {
        const { out, add } = tally();
        for (const m of await matches.daily(slug, day)) add(m.day, m.started, m.finished);
        for (const d of await store.all<PlayCount & { day: string }>(
          'SELECT day, plays, finished FROM stats_days WHERE game = ? AND day >= ?',
          slug,
          day,
        ))
          add(d.day, d.plays, d.finished);
        return out;
      },
    });

    matches.onError(async (e) => fault(e.game, e.version, 'rules', e.message));
    publishing.onRetire(async (slug) => {
      await store.run('DELETE FROM stats_days WHERE game = ?', slug);
      await store.run('DELETE FROM stats_errors WHERE game = ?', slug);
    });

    const localOf = async (slugs: string[]) =>
      new Map(
        (
          await store.all<StatsSummary & { game: string }>(
            `SELECT game, sum(plays) AS plays, sum(finished) AS finished, sum(errors) AS errors
             FROM stats_days WHERE game IN (?) GROUP BY game`,
            slugs,
          )
        ).map(({ game, plays, finished, errors }) => [game, { plays, finished, errors }]),
      );
    const none: StatsSummary = { plays: 0, finished: 0, errors: 0 };
    const totals = async (slug: string, local?: Map<string, StatsSummary>) => ({
      ranked: await matches.stats(slug),
      local: (local ?? (await localOf([slug]))).get(slug) ?? none,
    });
    const sum = ({ ranked, local }: Awaited<ReturnType<typeof totals>>): StatsSummary => ({
      plays: ranked.started + local.plays,
      finished: ranked.finished + Math.min(local.finished, local.plays),
      errors: local.errors,
    });

    const maker = { allow: 'game.create' as const };
    app.route(
      'GET /api/stats',
      async ({ actor }) => {
        const games: MakerGame[] = await publishing.games(actor.id!);
        const local = await localOf(games.flatMap((g) => g.slug ?? []));
        return Object.fromEntries(
          await sequential.flatMap(games, async (g) =>
            g.slug ? [[g.id, sum(await totals(g.slug, local))]] : [],
          ),
        ) as Record<string, StatsSummary>;
      },
      maker,
    );
    app.route(
      'GET /api/stats/:id',
      async ({ actor, params }): Promise<StatsDetail> => {
        const g = await publishing.game(params.id);
        if (!g?.slug || !can(actor, 'game.edit', g))
          throw new HttpError(404, 'That game has no stats yet');
        const t = await totals(g.slug);
        const now = Date.now();
        const days = new Map<string, StatsDay>();
        for (let i = DAYS - 1; i >= 0; i--) {
          const day = platformDay(now - i * DAY);
          days.set(day, { day, plays: 0, finished: 0, errors: 0 });
        }
        const from = [...days.keys()][0];
        for (const d of await matches.daily(g.slug, from)) {
          const x = days.get(d.day);
          if (x) Object.assign(x, { plays: d.started, finished: d.finished });
        }
        for (const d of await store.all<StatsDay>(
          'SELECT day, plays, finished, errors FROM stats_days WHERE game = ? AND day >= ?',
          g.slug,
          from,
        )) {
          const x = days.get(d.day);
          if (!x) continue;
          x.plays += d.plays;
          x.finished += Math.min(d.finished, d.plays);
          x.errors = d.errors;
        }
        return {
          ...sum(t),
          ranked: {
            plays: t.ranked.started,
            finished: t.ranked.finished,
            players: t.ranked.players,
          },
          practice: { plays: t.local.plays, finished: Math.min(t.local.finished, t.local.plays) },
          days: [...days.values()],
          recent: (
            await store.all<Omit<GameError, 'lastAt'> & { last: number }>(
              `SELECT message, source, count, last, version FROM stats_errors
               WHERE game = ? ORDER BY last DESC`,
              g.slug,
            )
          ).map(({ message, source, count, last, version }) => ({
            message,
            source,
            count,
            lastAt: last,
            version,
          })),
        };
      },
      maker,
    );

    // Guests play too, so this is open. The counts kept here identify no one.
    app.route(
      'POST /api/games/:slug/activity',
      async ({ req, actor, params, body: read }) => {
        perClient(req);
        overall('');
        const a = body<Extract<Activity, { kind: 'error' }>>(await read());
        const kind: string | undefined = a.kind;
        if (kind !== 'start' && kind !== 'resume' && kind !== 'finish' && kind !== 'error')
          throw new HttpError(400, 'Unknown activity');
        const game = await gameFor(app, actor, params.slug, 'game.play');
        if (kind !== 'error') for (const fn of heard) await fn(actor, game, kind);
        if (!game.ownerId || kind === 'resume') return { ok: true };
        perGame(game.slug);
        if (kind === 'error') {
          if (
            typeof a.message !== 'string' ||
            typeof a.version !== 'string' ||
            (a.source !== 'rules' && a.source !== 'view')
          )
            throw new HttpError(400, 'Describe the error');
          perClientFault(req);
          perFault(game.slug);
          await fault(game.slug, a.version, a.source, a.message);
        } else await bump(game.slug, kind === 'start' ? 'plays' : 'finished');
        return { ok: true };
      },
      { bodyBytes: 4096 },
    );
  },
});
