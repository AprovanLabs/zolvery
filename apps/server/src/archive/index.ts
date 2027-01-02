import {
  type Actor,
  type Archive,
  CALENDAR,
  type GameDetail,
  type LiveMatch,
  type SeriesPage,
  type StartReplay,
} from 'zolvery/platform';
import { defineFeature, serviceKey } from '../core/app';
import { BUDGET } from '../core/config';
import { requireCan } from '../core/http';
import { gameFor, intParam } from '../core/shared';
import { type Backfill, createBackfill } from './backfill';
import { BACKFILL_SQL, createCalendar } from './calendar';
import { createSeries, type SeriesKind } from './series';

export type { Backfill, BatchMaker } from './backfill';
export { daysGuard } from './calendar';
export type { SeriesKind };

export interface Archives extends Backfill {
  /** Moves the first day of a game's archive. */
  startOn(game: string, day: string): Promise<void>;
  /** Adds another kind of series. `find` answers for the series that kind owns. */
  addKind(find: (game: string, series: string) => SeriesKind | null): void;
  /** One page of any series, as `actor` sees it. */
  page(
    actor: Actor,
    game: GameDetail,
    series: string,
    cursor: string | null,
    limit: number,
  ): Promise<SeriesPage>;
  /** Reopens or starts `actor`'s replay of an entry of any series. */
  play(
    actor: Actor,
    game: GameDetail,
    series: string,
    key: string,
    o?: StartReplay,
  ): Promise<LiveMatch>;
}

export const ARCHIVE = serviceKey<Archives>('archive');

const limitOf = (url: URL) => intParam(url.searchParams.get('limit'), 14, BUDGET.archive.page);

export default defineFeature({
  name: 'archive',
  after: ['auth', 'matches'],
  migrations: [
    'CREATE TABLE archive_starts (game TEXT PRIMARY KEY, day TEXT NOT NULL);',
    BACKFILL_SQL,
  ],
  setup(app) {
    const series = createSeries(app);
    const calendar = createCalendar(app);
    series.add((_, id) => (id === CALENDAR ? calendar.kind : null));

    const backfill = createBackfill(app, calendar);

    app.services.provide(ARCHIVE, {
      ...backfill,
      startOn: calendar.startOn,
      addKind: series.add,
      page: series.page,
      play(actor, game, id, key, o = {}) {
        requireCan(actor, 'game.rank', game);
        return series.play(actor, game, id, key, async () => o);
      },
    });

    const at = '/api/games/:slug/backfill';
    app.route(`GET ${at}`, async ({ actor, params }) =>
      backfill.status(actor, await gameFor(app, actor, params.slug, 'game.author')),
    );
    app.route(
      `POST ${at}`,
      async ({ actor, params, body }) => {
        const game = await gameFor(app, actor, params.slug, 'game.author');
        return backfill.backfill(actor, game, await body());
      },
      { bodyBytes: BUDGET.backfill.bodyBytes },
    );
    app.route(`DELETE ${at}/:key`, async ({ actor, params }) => {
      await backfill.withdraw(
        actor,
        await gameFor(app, actor, params.slug, 'game.author'),
        params.key,
      );
      return { ok: true };
    });

    // The calendar keeps its own addresses and names its keys days.
    app.route('GET /api/games/:slug/archive', async ({ actor, params, url }) => {
      const game = await gameFor(app, actor, params.slug);
      const before = url.searchParams.get('before');
      const { entries, next, ...rest } = await series.page(
        actor,
        game,
        CALENDAR,
        before,
        limitOf(url),
      );
      const page: Archive = {
        days: entries.map(({ key, ...e }) => ({ day: key, ...e })),
        before: next,
        ...rest,
      };
      return page;
    });
    app.route('POST /api/games/:slug/archive/:day', async ({ actor, params, body }) =>
      series.play(
        actor,
        await gameFor(app, actor, params.slug, 'game.rank'),
        CALENDAR,
        params.day,
        body,
      ),
    );
    app.route('DELETE /api/games/:slug/archive/:day', async ({ actor, params }) => {
      await series.discard(
        actor,
        await gameFor(app, actor, params.slug, 'game.play'),
        CALENDAR,
        params.day,
      );
      return { ok: true };
    });
  },
});
