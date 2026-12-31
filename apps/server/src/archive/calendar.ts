// The calendar: each game's past daily matches, keyed by day.
import {
  type Actor,
  ARCHIVE_POLICY,
  type ArchivePolicy,
  type GameSummary,
  hasArchive,
} from 'zolvery/platform';
import { addDays, daysBetween, isDay, platformDay } from 'zolvery/runtime';
import { type App, billing } from '../core/app';
import { BUDGET } from '../core/config';
import type { Filling } from '../matches/fill';
import { calendarRules } from '../matches/series';
import { MATCHES } from '../matches/service';
import type { SeriesKind } from './series';

const OLDEST = '1970-01-01';

/** `origin` is where the archive began before backfill; `built` counts built-in days added since. */
export const BACKFILL_SQL = `
ALTER TABLE archive_starts ADD COLUMN origin TEXT;
ALTER TABLE archive_starts ADD COLUMN built INTEGER NOT NULL DEFAULT 0;
`;

interface Start {
  day: string;
  origin: string;
  built: number;
}

export function createCalendar(app: App) {
  const { store } = app;
  const matches = app.services.get(MATCHES);
  let policy = ARCHIVE_POLICY;

  const known = (game: string) =>
    store.get<Start>(
      'SELECT day, coalesce(origin, day) AS origin, built FROM archive_starts WHERE game = ?',
      game,
    );
  const startOn = (game: string, day: string) =>
    void store.run(
      'INSERT OR REPLACE INTO archive_starts (game, day, origin) VALUES (?, ?, ?)',
      game,
      day,
      day,
    );
  const earlier = (game: string, day: string, built = 0) =>
    void store.run(
      'UPDATE archive_starts SET origin = coalesce(origin, day), day = ?, built = built + ? WHERE game = ? AND day > ?',
      day,
      built,
      game,
      day,
    );
  /** Where the archive would begin without stored content. */
  const base = (s: Start) => addDays(s.origin, -s.built);

  /** The oldest day offered. Stored content is offered however old it is. */
  function first(game: GameSummary): string {
    if (!game.manifest.daily?.generated) return OLDEST;
    const s = known(game.slug);
    if (s) return s.day;
    const today = platformDay();
    const played = matches.firstDaily(game.slug);
    const day = addDays(played && played < today ? played : today, -BUDGET.archive.backfillDays);
    startOn(game.slug, day);
    return day;
  }

  /** Whether offered built-in days nobody played may still be replaced. */
  const replaceable = () => !billing(app).enabled;

  matches.fill.setPast({
    accepts(game, day, how) {
      const s = known(game);
      if (!s) return true;
      if (how.fresh) return day < base(s);
      if (day < s.day) return true;
      // Set aside before an older day opened and brought this one with it.
      if (how.held && day < base(s)) return true;
      return !!how.replace && replaceable();
    },
    filled: (game, day) => earlier(game, day),
    cleared(game) {
      const s = known(game);
      if (s) store.run('UPDATE archive_starts SET day = ? WHERE game = ?', base(s), game);
    },
    describe(game, day) {
      const s = known(game);
      return s && day < s.origin ? { backfill: true } : {};
    },
  });

  /** The `n` newest days backfill may take, newest first. */
  function open(game: GameSummary, n: number, how: Filling = {}): string[] {
    const latest = matches.settled();
    let from = latest;
    if (game.manifest.daily?.generated) {
      const start = first(game);
      if (!how.replace && start <= latest) from = addDays(start, -1);
    } else store.run('DELETE FROM archive_starts WHERE game = ?', game.slug);
    const out: string[] = [];
    for (let i = 0; i < BUDGET.backfill.scan && out.length < n; i++) {
      const day = addDays(from, -i);
      if (day < OLDEST) break;
      if (matches.fill.fillable(game.slug, day, { ...how, backfill: true })) out.push(day);
    }
    return out;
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
    open,
    replaceable,
    /** The oldest day offered, or null. */
    oldest: (game: GameSummary, series: string) =>
      game.manifest.daily?.generated
        ? first(game)
        : (matches.series.list(game, series, OLDEST, matches.settled(), 1, 'asc')[0]?.key ?? null),
    /** Built-in days added so far. */
    built: (game: string) => known(game)?.built ?? 0,
    /** The `n` days before the start, newest first. */
    before(game: GameSummary, n: number) {
      const start = first(game);
      return Array.from({ length: n }, (_, i) => addDays(start, -1 - i));
    },
    filled: (game: string, day: string) => earlier(game, day),
    extend: (game: string, days: string[]) => earlier(game, days[days.length - 1], days.length),
    setPolicy(next: ArchivePolicy) {
      policy = next;
    },
  };
}
