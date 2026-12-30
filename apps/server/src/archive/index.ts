import {
  type Actor,
  ARCHIVE_POLICY,
  type Archive,
  type ArchivedDay,
  type ArchivePolicy,
  archiveReach,
  botName,
  type GameDetail,
  type GameSummary,
  hasArchive,
  inReach,
  type LiveMatch,
  type StartReplay,
} from 'zolvery/platform';
import { addDays, isDay, platformDay } from 'zolvery/runtime';
import { defineFeature, serviceKey } from '../core/app';
import { BUDGET } from '../core/config';
import { HttpError } from '../core/http';
import { limiter } from '../core/limit';
import { MATCHES, type MatchRecord, type Player } from '../matches/service';
import { body, gameFor, intParam, serializer } from '../matches/shared';

export interface Archives {
  /** Replaces the rule for who may play which days. */
  setPolicy(policy: ArchivePolicy): void;
  /** Moves the first day of a game's archive. */
  startOn(game: string, day: string): void;
}

export const ARCHIVE = serviceKey<Archives>('archive');

const L = BUDGET.archive;
const OLDEST = '1970-01-01';

export default defineFeature({
  name: 'archive',
  after: ['auth', 'matches'],
  migrations: ['CREATE TABLE archive_starts (game TEXT PRIMARY KEY, day TEXT NOT NULL);'],
  setup(app) {
    const { store } = app;
    const matches = app.services.get(MATCHES);
    let policy = ARCHIVE_POLICY;
    const starts = limiter(L.startsPerMinute, 60_000);
    const serial = serializer();

    const startOn = (game: string, day: string) =>
      void store.run('INSERT OR REPLACE INTO archive_starts VALUES (?, ?)', game, day);

    /** The oldest day offered. Stored content is offered however old it is. */
    function first(game: GameSummary): string {
      if (!game.manifest.daily?.generated) return OLDEST;
      const known = store.get<{ day: string }>(
        'SELECT day FROM archive_starts WHERE game = ?',
        game.slug,
      );
      if (known) return known.day;
      const today = platformDay();
      const played = matches.firstDaily(game.slug);
      const day = addDays(played && played < today ? played : today, -L.backfillDays);
      startOn(game.slug, day);
      return day;
    }

    app.services.provide(ARCHIVE, {
      setPolicy: (next) => {
        policy = next;
      },
      startOn,
    });
    matches.onGame((game, change) => {
      if (change === 'dropped') store.run('DELETE FROM archive_starts WHERE game = ?', game);
    });
    app.onStart(async () => {
      for (const g of await app.catalog.list()) if (hasArchive(g.manifest)) first(g);
    });

    const reachOf = (actor: Actor, game: GameDetail) => archiveReach(policy, actor, game.slug);

    async function gameWith(actor: Actor, slug: string, play = false) {
      const game = await gameFor(app, actor, slug, play ? 'game.rank' : 'game.view');
      if (!hasArchive(game.manifest)) throw new HttpError(404, 'This game has no past days');
      return game;
    }

    app.route('GET /api/games/:slug/archive', async ({ actor, params, url }) => {
      const game = await gameWith(actor, params.slug);
      const before = url.searchParams.get('before');
      if (before !== null && !isDay(before)) throw new HttpError(400, 'Use a day like 2026-01-31');
      const limit = intParam(url.searchParams.get('limit'), 14, L.page);
      const latest = matches.settled();
      const to = before !== null && before <= latest ? addDays(before, -1) : latest;
      const found = matches.days.list(game, first(game), to, limit + 1);
      const days = found.slice(0, limit);
      const reach = reachOf(actor, game);
      const today = platformDay();
      const out = new Map<string, ArchivedDay>(
        days.map((day) => [day, inReach(reach, day, today) ? { day } : { day, locked: true }]),
      );
      if (actor.id && days.length) {
        for (const r of matches.pastDays(game.slug, actor.id, days[days.length - 1], days[0])) {
          const d = out.get(r.day);
          if (!d) continue;
          if (!r.archived) d.played = { result: r.result };
          else if (r.status !== 'closed') d.replay = { status: r.status, result: r.result };
        }
      }
      const page: Archive = {
        days: [...out.values()],
        before: found.length > limit ? days[limit - 1] : null,
        reach,
      };
      if (actor.id && before === null) {
        const left = matches.archived(game.slug, actor.id);
        if (
          left?.status === 'open' &&
          left.match?.seq &&
          (await usable(left, game)) &&
          inReach(reach, left.day, today)
        )
          page.unfinished = left.day;
      }
      return page;
    });

    // A finished replay reopens too, so going back to it keeps the result.
    const usable = async (r: MatchRecord | null, game: GameDetail) =>
      !!r &&
      !!r.match &&
      (r.status === 'finished' ||
        // A real-time run that began can't be resumed.
        (r.status === 'open' && !(r.mode === 'replay' && r.match.seq))) &&
      (r.version === game.version || (await app.catalog.rules(r.version)) !== null);

    app.route(
      'POST /api/games/:slug/archive/:day',
      async ({ actor, params, body: read }): Promise<LiveMatch> => {
        const game = await gameWith(actor, params.slug, true);
        const { day } = params;
        if (!isDay(day)) throw new HttpError(400, 'Use a day like 2026-01-31');
        const { fresh } = body<StartReplay>(await read());
        if (day > matches.settled() || day < first(game))
          throw new HttpError(404, "There's nothing to play for that day");
        if (!inReach(reachOf(actor, game), day, platformDay()))
          throw new HttpError(403, "That day isn't open to you");
        const player = actor.id!;
        const record = await serial(`${player}\n${game.slug}`, async () => {
          const last = matches.archived(game.slug, player, day);
          if (fresh !== true && (await usable(last, game))) return last!;
          starts(player);
          const n = game.manifest.seats.min;
          const seats = Array.from(
            { length: n },
            (_, i): Player =>
              i === 0
                ? { player, name: actor.name }
                : { player: null, name: botName(i, n - 1), bot: 'medium' },
          );
          return matches.create({ game, seats, archive: day });
        });
        return matches.view(record, player);
      },
    );
  },
});
