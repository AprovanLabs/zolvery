// The calendar: each game's past daily matches, keyed by day.
import {
  type Actor,
  ARCHIVE_POLICY,
  type ArchivePolicy,
  type GameSummary,
  hasArchive,
} from 'zolvery/platform';
import { addDays, daysBetween, isDay, platformDay } from 'zolvery/runtime';
import type { App } from '../core/app';
import { BUDGET } from '../core/config';
import { calendarRules } from '../matches/series';
import { MATCHES } from '../matches/service';
import type { SeriesKind } from './series';

const OLDEST = '1970-01-01';

export function createCalendar(app: App) {
  const { store } = app;
  const matches = app.services.get(MATCHES);
  let policy = ARCHIVE_POLICY;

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
    const day = addDays(played && played < today ? played : today, -BUDGET.archive.backfillDays);
    startOn(game.slug, day);
    return day;
  }

  matches.onGame((game, change) => {
    if (change === 'dropped') store.run('DELETE FROM archive_starts WHERE game = ?', game);
  });
  app.onStart(async () => {
    for (const g of await app.catalog.list()) if (hasArchive(g.manifest)) first(g);
  });

  /** The latest days open to this player, or null when all are. */
  const reachOf = (actor: Actor, game: string) =>
    policy.freeDays === null || policy.full?.(actor, game) ? null : Math.max(0, policy.freeDays);

  const kind: SeriesKind = {
    ...calendarRules(),
    words: {
      none: 'This game has no past days',
      invalid: 'Use a day like 2026-01-31',
      missing: "There's nothing to play for that day",
      locked: "That day isn't open to you",
    },
    offers: (game) => hasArchive(game.manifest),
    valid: isDay,
    open: (game, _, day) => day <= matches.settled() && day >= first(game),
    list(game, series, before, limit) {
      const latest = matches.settled();
      const to = before !== null && before <= latest ? addDays(before, -1) : latest;
      return matches.series.list(game, series, first(game), to, limit, 'desc');
    },
    allows(actor, game, _, { key }) {
      const reach = reachOf(actor, game.slug);
      // Yesterday is one day back.
      return reach === null || daysBetween(key, platformDay()) <= reach;
    },
    note(actor, game) {
      const reach = reachOf(actor, game.slug);
      if (reach === null) return null;
      if (!reach) return 'Past days are locked for now.';
      return reach === 1
        ? 'The last 1 day is open to you.'
        : `The last ${reach.toLocaleString('en')} days are open to you.`;
    },
  };

  return {
    kind,
    startOn,
    setPolicy(next: ArchivePolicy) {
      policy = next;
    },
  };
}
